// Sloth — stage 0 server.
// One Node process: tiny HTTP API + serves the phone UI. No framework, no WebSocket
// (the client polls; a local .jsonl tail is cheap). Run: npm start
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { readFileSync, statSync, createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newSession, getSession, allSessions, dropSession } from './src/sessions.mjs';
import { newGenericSession, startGenericSession, isGenericCwd, safeAttachmentName } from './src/generic-session.mjs';
import { findNewTranscript, readRecentTurns, listKnownProjects } from './src/transcript.mjs';
import { detectArtifacts, isPreviewable } from './src/artifacts.mjs';
import { readWaitState, claudeIdFromTranscript } from './src/waiting.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 7878;
const INDEX_HTML = join(__dirname, 'public', 'index.html');
const DEFAULT_CWD = process.env.LIEDOWN_DEFAULT_CWD || process.cwd();

function getLanIPv4() {
  for (const addrs of Object.values(networkInterfaces())) {
    for (const addr of addrs || []) {
      if (addr.family === 'IPv4' && !addr.internal && addr.address) return addr.address;
    }
  }
  return null;
}
const LAN_IP = getLanIPv4();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.pdf': 'application/pdf',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/x-m4v',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg',
};

// Decorate url artifacts with an `open` field whose host the phone can actually
// reach on the same Wi-Fi (localhost -> our LAN IP). File artifacts get a `/file` link.
function decorateArtifacts(list) {
  return list.map((a) => {
    if (a.kind === 'url') {
      let open = a.value;
      if (LAN_IP) open = a.value.replace(/^(https?:\/\/)(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?=[:/]|$)/i, `$1${LAN_IP}`);
      return { ...a, open };
    }
    return { ...a, open: '/file?path=' + encodeURIComponent(a.value) };
  });
}

// /file is read-only and only serves a path that is *currently* a detected file
// artifact of some live session — not an arbitrary-file endpoint.
function isWhitelistedFile(absPath) {
  for (const s of allSessions()) {
    const tp = s.transcriptPath || (s.transcriptPath = findNewTranscript(s.cwd, s.startedAt));
    if (!tp) continue;
    if (detectArtifacts(tp, s.cwd).some(a => a.kind === 'file' && a.value === absPath)) return true;
  }
  return false;
}

// A session summary with its status refined by the Notification-hook state file: a session
// sitting at a permission/input prompt reads as 'waiting' (with the prompt text), not just 'idle'.
// Falls back to the PTY heuristic when there's no hook state (e.g. sessions older than the hook).
function sessSummary(s) {
  if (!s.transcriptPath) s.transcriptPath = findNewTranscript(s.cwd, s.startedAt);
  const summ = s.summary();
  if (summ.status !== 'exited') {
    const w = readWaitState(claudeIdFromTranscript(s.transcriptPath));
    if (w) { summ.status = w.state === 'waiting' ? 'waiting' : (w.state === 'running' ? 'running' : 'idle'); if (w.state === 'waiting' && w.message) summ.waitMessage = w.message; }
  }
  return summ;
}

function send(res, code, type, payload) {
  res.writeHead(code, { 'content-type': type });
  res.end(payload);
}
function sendJson(res, code, obj) { send(res, code, 'application/json', JSON.stringify(obj)); }
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
}

// Image upload: the phone POSTs raw image bytes (Content-Type = the image mime,
// ?name=<original filename>). We write it under <cwd>/.liedown-uploads/ and hand back a
// path *relative to cwd* — no spaces, and `claude` resolves it from the session's cwd.
const MAX_UPLOAD = 25 * 1024 * 1024;
const GENERIC_MAX_UPLOAD = 500 * 1024 * 1024;   // generic sessions accept video / large attachments
const UPLOAD_DIR = '.liedown-uploads';
const EXT_FROM_MIME = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg', 'image/bmp': '.bmp', 'image/heic': '.heic' };
async function readRawBody(req, limit) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new Error('too large'); chunks.push(c); }
  return Buffer.concat(chunks);
}
function safeUploadName(rawName, mime) {
  let base = basename(String(rawName || '').replace(/\\/g, '/')).replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '').slice(-64);
  let ext = extname(base).toLowerCase();
  if (!ext) { ext = EXT_FROM_MIME[(mime || '').toLowerCase()] || '.png'; base += ext; }
  const stem = base.slice(0, base.length - ext.length) || 'image';
  return Date.now().toString(36) + '-' + stem + ext;
}

const SESSION_ROUTE = /^\/api\/sessions\/([a-z0-9]+)(?:\/(input|key|kill|upload|start))?$/i;

const server = createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && pathname === '/') {
      // no-store: iOS home-screen PWAs cache HTML hard; we want every launch to pull fresh.
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(readFileSync(INDEX_HTML));
    }
    if (req.method === 'GET' && pathname === '/file') {
      const raw = new URL(req.url, 'http://localhost').searchParams.get('path') || '';
      let abs; try { abs = resolve(raw); } catch { return sendJson(res, 400, { error: 'bad path' }); }
      if (!isPreviewable(abs)) return sendJson(res, 415, { error: 'not previewable' });
      if (!isWhitelistedFile(abs)) return sendJson(res, 403, { error: 'not a known artifact' });
      let st; try { st = statSync(abs); } catch { return sendJson(res, 404, { error: 'gone' }); }
      if (!st.isFile()) return sendJson(res, 404, { error: 'gone' });
      const type = MIME[extname(abs).toLowerCase()] || 'application/octet-stream';
      // iOS Safari refuses to play <video>/<audio> over a plain 200 — it requires
      // 206 Partial Content with a Range echo. Always advertise Accept-Ranges so
      // the browser knows to seek; honor any Range header it sends back.
      const range = req.headers.range;
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(String(range));
        if (m) {
          const total = st.size;
          let start = m[1] === '' ? NaN : Number(m[1]);
          let end   = m[2] === '' ? NaN : Number(m[2]);
          if (Number.isNaN(start) && !Number.isNaN(end)) { start = total - end; end = total - 1; }
          else if (!Number.isNaN(start) && Number.isNaN(end)) { end = total - 1; }
          if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end < total && start <= end) {
            res.writeHead(206, {
              'content-type': type,
              'content-length': end - start + 1,
              'content-range': `bytes ${start}-${end}/${total}`,
              'accept-ranges': 'bytes',
              'cache-control': 'no-store',
            });
            return createReadStream(abs, { start, end }).pipe(res);
          }
          res.writeHead(416, { 'content-range': `bytes */${total}` });
          return res.end();
        }
      }
      res.writeHead(200, { 'content-type': type, 'content-length': st.size, 'accept-ranges': 'bytes', 'cache-control': 'no-store' });
      return createReadStream(abs).pipe(res);
    }
    if (req.method === 'GET' && pathname === '/api/projects') {
      return sendJson(res, 200, { projects: listKnownProjects() });
    }
    if (pathname === '/api/sessions') {
      if (req.method === 'GET') return sendJson(res, 200, { sessions: allSessions().map(sessSummary) });
      if (req.method === 'POST') {
        const body = await readBody(req);
        const cwd = typeof body.cwd === 'string' ? body.cwd.trim() : '';
        // Don't silently fall back to the server's own dir — a missing cwd means the client
        // sent something wrong; surface it instead of spawning claude in the server's own directory.
        if (!cwd) return sendJson(res, 400, { error: 'A working directory (cwd) is required — got an empty one' });
        if (!existsSync(cwd)) return sendJson(res, 400, { error: 'Directory does not exist: ' + cwd });
        const s = newSession(cwd);
        return sendJson(res, 200, { id: s.id });
      }
    }
    // Generic session: spawn claude in a per-task workspace under .liedown-work/<id>/.
    // Client flow: POST here with { intent } → upload any attachments to /upload → POST /start.
    // The two-step (create then start) is so attachments are in place before claude reads INTENT.md.
    if (req.method === 'POST' && pathname === '/api/sessions/generic') {
      const body = await readBody(req);
      const intent = (typeof body.intent === 'string' ? body.intent : '').trim();
      if (!intent) return sendJson(res, 400, { error: 'An intent (task description) is required — got an empty one' });
      const s = newGenericSession(intent);
      return sendJson(res, 200, { id: s.id, cwd: s.cwd });
    }
    const m = pathname.match(SESSION_ROUTE);
    if (m) {
      const s = getSession(m[1]);
      if (!s) return sendJson(res, 404, { error: 'no such session' });
      const action = m[2];

      if (req.method === 'GET' && !action) {
        const summ = sessSummary(s);          // resolves s.transcriptPath as a side effect
        const turns = s.transcriptPath ? readRecentTurns(s.transcriptPath, 25) : [];
        const artifacts = s.transcriptPath ? decorateArtifacts(detectArtifacts(s.transcriptPath, s.cwd)) : [];
        return sendJson(res, 200, { ...summ, turns, artifacts, transcriptPath: s.transcriptPath });
      }
      if (req.method === 'POST' && action === 'input') {
        const body = await readBody(req);
        s.send(body.text ?? '');
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'POST' && action === 'upload') {
        // Two flavors share this endpoint, branched on whether the session lives in a generic
        // workspace: project sessions accept image/* up to 25MB into .liedown-uploads/ (the
        // pre-existing "snap a photo, send it to claude" flow); generic sessions accept any
        // mime up to 500MB into in/ (where AGENT.md tells claude attachments live).
        const generic = isGenericCwd(s.cwd);
        const limit = generic ? GENERIC_MAX_UPLOAD : MAX_UPLOAD;
        const mime = String(req.headers['content-type'] || '');
        if (!generic && !/^image\//i.test(mime)) return sendJson(res, 415, { error: 'Images only (content-type must be image/*)' });
        let buf;
        try { buf = await readRawBody(req, limit); }
        catch { return sendJson(res, 413, { error: `File too large (limit ${Math.round(limit / 1024 / 1024)}MB)` }); }
        if (!buf.length) return sendJson(res, 400, { error: 'Empty file' });
        const rawName = new URL(req.url, 'http://localhost').searchParams.get('name') || '';
        const subdir = generic ? 'in' : UPLOAD_DIR;
        const dir = join(s.cwd, subdir);
        try { mkdirSync(dir, { recursive: true }); } catch (e) { return sendJson(res, 500, { error: 'Failed to create directory: ' + ((e && e.message) || e) }); }
        const fname = generic ? safeAttachmentName(rawName, mime, dir) : safeUploadName(rawName, mime);
        try { writeFileSync(join(dir, fname), buf); }
        catch (e) { return sendJson(res, 500, { error: 'Failed to write file: ' + ((e && e.message) || e) }); }
        // posix-style relative path so it survives the TUI verbatim and `claude` resolves it from cwd
        const rel = subdir + '/' + fname;
        return sendJson(res, 200, { path: rel, bytes: buf.length });
      }
      // Kicks off a generic session by sending the bootstrap one-liner that points claude
      // at AGENT.md + INTENT.md. Client calls this AFTER all attachments are uploaded so
      // claude sees a complete in/ on first read.
      if (req.method === 'POST' && action === 'start') {
        if (!isGenericCwd(s.cwd)) return sendJson(res, 400, { error: 'start is only valid for generic sessions' });
        startGenericSession(s);
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'POST' && action === 'key') {
        const body = await readBody(req);
        s.sendKey(String(body.key || ''));
        return sendJson(res, 200, { ok: true });
      }
      if ((req.method === 'POST' && action === 'kill') || req.method === 'DELETE') {
        dropSession(s.id);
        return sendJson(res, 200, { ok: true });
      }
    }
    sendJson(res, 404, { error: 'not found' });
  } catch (e) {
    sendJson(res, 500, { error: String((e && e.message) || e) });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const lanIp = getLanIPv4();
  console.log(`Sloth server up: http://localhost:${PORT}`);
  if (lanIp) console.log(`On your phone (same Wi-Fi): http://${lanIp}:${PORT}`);
  else console.log(`On your phone (same Wi-Fi): http://<this-pc-LAN-ip>:${PORT}`);
});
