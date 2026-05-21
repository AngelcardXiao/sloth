// Sloth Mode (internal codename: Lie-Down Work Mode) — stage 0 server.
// One Node process: tiny HTTP API + serves the phone UI. No framework, no WebSocket
// (the client polls; a local .jsonl tail is cheap). Run: npm start
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { readFileSync, statSync, createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newSession, getSession, allSessions, dropSession } from './src/sessions.mjs';
import { newGenericSession, startGenericSession, isGenericCwd, safeAttachmentName } from './src/generic-session.mjs';
import { safeUserName, ensureSoulHome, listSoulHomes } from './src/souls.mjs';
import { findNewTranscript, readRecentTurns, listKnownProjects, transcriptTail } from './src/transcript.mjs';
import { detectArtifacts, isPreviewable } from './src/artifacts.mjs';
import { readWaitState, claudeIdFromTranscript } from './src/waiting.mjs';
import { writeSessionState } from './src/state-snapshot.mjs';
import { planAutoWake, AUTOWAKE_MAX } from './src/autowake.mjs';
import { vapidPublicKeyB64u, addSubscription, removeSubscription, sendNotification } from './src/push.mjs';
import { planAnomalyPush } from './src/notify.mjs';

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
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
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
function isWhitelistedFile(absPath, user) {
  for (const s of allSessions()) {
    if (s.owner !== user) continue;          // only the requesting user's own artifacts
    const tp = s.transcriptPath || (s.transcriptPath = findNewTranscript(s.cwd, s.startedAt));
    if (!tp) continue;
    if (detectArtifacts(tp, s.cwd).some(a => a.kind === 'file' && a.value === absPath)) return true;
  }
  return false;
}

// How long claude may owe the user a turn, in silence, before the phone surfaces the
// "gone quiet" banner. WHICH silence counts depends on what claude is doing:
//  - claude owes an *assistant* turn (transcript tail is a fresh prompt or a returned
//    tool_result): transcript silence alone. A healthy claude emits the next turn within
//    a normal inference; 8min of nothing past a returned tool_result is a hang. The PTY
//    here carries only idle TUI repaint (cursor, spinner, elapsed timer) — using it as a
//    veto is exactly what kept a hung-but-still-painting claude misreading as 'idle'.
//  - a *tool* is mid-run (transcript tail is an assistant tool_use, no result yet):
//    dual-signal — npm install / ffmpeg / a subagent legitimately run for minutes and
//    stream real output through the PTY, so PTY liveness is genuine progress; require
//    BOTH channels dark before calling it stuck.
// 8min is well past a normal turn: measured transcript gaps for a single healthy
// inference run to ~130s on this setup. The old 90s value sat *below* a normal
// inference and false-fired constantly.
const STUCK_MS = 8 * 60 * 1000;

// How often the server snapshots every tracked session to <cwd>/STATE.md. The heartbeat
// runs in *this* process — independent of the phone polling and of the claude session
// itself — so a session frozen mid-inference (which never cleanly "stops") is still
// captured: the last STATE.md lands within STATE_SNAPSHOT_MS of the hang.
const STATE_SNAPSHOT_MS = 20 * 1000;

// A session summary with its status refined past the raw PTY heuristic:
//  - 'waiting' — blocked on you: a permission/input prompt (Notification hook), or an
//                unanswered AskUserQuestion / ExitPlanMode read straight from the transcript.
//  - 'stuck'   — claude owes a reply (transcript ends mid-cycle) but has gone fully silent
//                for STUCK_MS: a hung inference, a crashed-but-alive process, or a prompt
//                the PTY never picked up. carries `stuckMinutes` for the phone banner.
//  - 'running'/'idle' — the hook's running/idle, else the PTY heuristic already in summ.
function sessSummary(s) {
  if (!s.transcriptPath) s.transcriptPath = findNewTranscript(s.cwd, s.startedAt);
  const summ = s.summary();
  if (summ.status === 'exited') return summ;
  // A permission dialog parsed straight off the live TUI screen — the strongest, richest
  // "blocked on you" signal. It is checked first (ahead of the hook / transcript), and it
  // short-circuits the stuck check below: a session sitting on a permission prompt may be
  // silent indefinitely and must never decay into a false 'stuck'. The phone renders
  // summ.permission as an approve/deny card; answering goes through POST …/permission.
  const perm = s.permissionPrompt();
  if (perm) {
    summ.status = 'waiting';
    summ.permission = perm;
    return summ;
  }
  const w = readWaitState(claudeIdFromTranscript(s.transcriptPath));
  if (w && w.state === 'waiting') {
    summ.status = 'waiting';
    if (w.message) summ.waitMessage = w.message;
    return summ;
  }
  const tail = s.transcriptPath ? transcriptTail(s.transcriptPath) : null;
  // Parked on an AskUserQuestion / ExitPlanMode the user hasn't answered. Read straight from
  // the transcript — no Notification hook involved (it never fired for these anyway). This
  // both surfaces the real "waiting on you" *and* short-circuits the stuck check below: a
  // session legitimately waiting on a question may sit silent indefinitely and must never
  // decay into a false 'stuck' after STUCK_MS.
  if (tail && tail.askMessage != null) {
    summ.status = 'waiting';
    if (tail.askMessage) summ.waitMessage = tail.askMessage;
    return summ;
  }
  if (tail && tail.incomplete) {
    // Transcript silence is the source of truth that claude owes a turn. The PTY byte
    // stream only earns a veto while a *tool* is mid-run (see transcriptTail's toolRunning):
    // its output streams through the PTY, so PTY liveness then means real progress. When
    // claude owes an assistant turn, the PTY shows only idle TUI repaint — letting that
    // veto the verdict is how a hung-but-painting claude stayed invisible as 'idle'.
    const transcriptQuiet = Date.now() - tail.ts;
    const quietFor = tail.toolRunning
      ? Math.min(Date.now() - s.lastOutputAt, transcriptQuiet)
      : transcriptQuiet;
    if (quietFor > STUCK_MS) {
      summ.status = 'stuck';
      summ.stuckMinutes = Math.max(1, Math.round(quietFor / 60000));
      return summ;
    }
  }
  if (w) summ.status = w.state === 'running' ? 'running' : 'idle';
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

// The phone identifies itself with a `liedown_user` cookie (set via POST /api/whoami).
// Family-trust level: the name picks which soul home to use — it is NOT a security
// boundary (the tunnel URL is). Returns a sanitized name, or null if unset/unusable.
function getUser(req) {
  const m = /(?:^|;\s*)liedown_user=([^;]*)/.exec(String(req.headers.cookie || ''));
  if (!m) return null;
  let raw; try { raw = decodeURIComponent(m[1]); } catch { return null; }
  return safeUserName(raw);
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

const SESSION_ROUTE = /^\/api\/sessions\/([a-z0-9]+)(?:\/(input|key|kill|upload|start|pty|permission|mode))?$/i;

// v0.5.0 — lock-screen push. Per-session memory of the last permission prompt we already
// pushed for, so a prompt sitting unanswered doesn't fire one notification per poll. The
// fingerprint is the question text + the joined option labels; if either changes, we
// treat it as a new prompt. Cleared when the prompt is gone, so the next prompt pushes.
const _lastPushFp = new Map();
function permFingerprint(perm) {
  if (!perm) return null;
  const opts = (perm.options || []).map((o) => `${o.n}.${o.label}`).join('|');
  return `${perm.question}::${opts}`;
}
function maybePushPermission(s, summ) {
  if (summ.status !== 'waiting' || !summ.permission || !s.owner) {
    if (summ.status !== 'waiting' || !summ.permission) _lastPushFp.delete(s.id);
    return;
  }
  const fp = permFingerprint(summ.permission);
  if (_lastPushFp.get(s.id) === fp) return;
  _lastPushFp.set(s.id, fp);
  // Fire-and-forget. sendNotification never throws and auto-prunes dead subscriptions;
  // a push failure must not stall the heartbeat or the GET handler that called us.
  const body = (summ.permission.body || []).slice(0, 3).join(' · ');
  const title = 'Claude wants permission';
  const subtitle = summ.permission.question || 'A tool call is waiting on you';
  sendNotification(s.owner, {
    title, body: subtitle + (body ? '\n' + body : ''),
    tag: 'perm-' + s.id,
    url: '/?session=' + s.id,
    sessionId: s.id,
  }).catch(() => {});
}

// v0.6.0 — anomaly push. The highest-value trigger per the user's workflow (she runs N
// sessions in parallel and corrects them in flight; what lets her step away is "the AI
// flags when it goes off the rails", not "it tells me it finished"). This rides the
// stuck/auto-wake signals the heartbeat ALREADY computes — no Claude Code hook, no
// settings.json change. Per-session state machine so each stuck episode pushes at most
// twice: once when it goes quiet, once if auto-wake exhausts its retries. Cleared when the
// session recovers (status leaves 'stuck'), so a later relapse pushes again.
//   'stuck'      — pushed the "gone quiet" card
//   'escalated'  — pushed the "auto-wake gave up" card (a strict escalation of 'stuck')
const _anomalyPush = new Map();
function maybePushAnomaly(s, summ) {
  if (!s.owner) return;
  const escalated = !!(summ.autoWake && summ.autoWake.escalated);
  const plan = planAnomalyPush(_anomalyPush.get(s.id), { status: summ.status, escalated });
  if (plan.next === null) _anomalyPush.delete(s.id);
  else _anomalyPush.set(s.id, plan.next);
  if (!plan.push) return;
  const name = basename(s.cwd) || s.cwd || 'session';
  const payload = plan.kind === 'escalated'
    ? { title: '⚠ ' + name + ' — auto-wake gave up',
        body: 'Auto-retry hit its limit and the session is still stuck. It needs you to step in.' }
    : { title: '⚠ ' + name + ' — gone quiet',
        body: 'No movement for ' + (summ.stuckMinutes || 8) + ' min — it may have hung. Auto-wake is trying to revive it.' };
  sendNotification(s.owner, {
    ...payload, tag: 'anomaly-' + s.id, url: '/?session=' + s.id, sessionId: s.id,
  }).catch(() => {});
}

// Vendored static assets (xterm.js + css for the live-screen mirror). Read-only, served
// only from public/vendor/ — the path is sanitized so it can't escape that directory.
const VENDOR_DIR = join(__dirname, 'public', 'vendor');

const server = createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    const user = getUser(req);

    if (req.method === 'GET' && pathname === '/') {
      // no-store: iOS home-screen PWAs cache HTML hard; we want every launch to pull fresh.
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(readFileSync(INDEX_HTML));
    }
    // Vendored xterm.js / xterm.css for the live-screen mirror. basename() strips any
    // path components, so a request can only ever name a file directly inside vendor/.
    if (req.method === 'GET' && pathname.startsWith('/vendor/')) {
      const abs = join(VENDOR_DIR, basename(pathname));
      let st; try { st = statSync(abs); } catch { return sendJson(res, 404, { error: 'not found' }); }
      if (!st.isFile()) return sendJson(res, 404, { error: 'not found' });
      res.writeHead(200, {
        'content-type': MIME[extname(abs).toLowerCase()] || 'application/octet-stream',
        'content-length': st.size, 'cache-control': 'max-age=86400',
      });
      return createReadStream(abs).pipe(res);
    }
    // Who is on this phone? GET reports the current user (from the cookie) + the existing
    // soul homes for the quick-pick. POST claims a name: ensures that user's soul home
    // exists and sets the `liedown_user` cookie. Family-trust: a name, not a password.
    if (pathname === '/api/whoami') {
      if (req.method === 'GET') return sendJson(res, 200, { user, users: listSoulHomes() });
      if (req.method === 'POST') {
        const body = await readBody(req);
        const name = safeUserName(body.name);
        if (!name) return sendJson(res, 400, { error: 'A name is required (letters, digits, or Chinese characters)' });
        ensureSoulHome(name);
        res.writeHead(200, {
          'content-type': 'application/json',
          // 1-year cookie; SameSite=Lax survives the tunnel; no Secure flag so it also
          // works over plain-http on the LAN.
          'set-cookie': `liedown_user=${encodeURIComponent(name)}; Path=/; Max-Age=31536000; SameSite=Lax`,
        });
        return res.end(JSON.stringify({ user: name }));
      }
    }
    if (req.method === 'GET' && pathname === '/file') {
      const raw = new URL(req.url, 'http://localhost').searchParams.get('path') || '';
      let abs; try { abs = resolve(raw); } catch { return sendJson(res, 400, { error: 'bad path' }); }
      if (!isPreviewable(abs)) return sendJson(res, 415, { error: 'not previewable' });
      if (!isWhitelistedFile(abs, user)) return sendJson(res, 403, { error: 'not a known artifact' });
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
      if (!user) return sendJson(res, 401, { error: 'no user' });
      return sendJson(res, 200, { projects: listKnownProjects() });
    }
    // Web Push (v0.5.0): the phone calls these to learn the server's VAPID public key
    // and to register / drop a PushSubscription. The subscription store is keyed by user,
    // so a future multi-soul setup pushes only to the right person's devices.
    if (req.method === 'GET' && pathname === '/api/push/vapid-public-key') {
      return sendJson(res, 200, { key: vapidPublicKeyB64u() });
    }
    if (req.method === 'POST' && pathname === '/api/push/subscribe') {
      if (!user) return sendJson(res, 401, { error: 'no user' });
      const body = await readBody(req);
      const r = addSubscription(user, body && body.subscription);
      return sendJson(res, r.ok ? 200 : 400, r);
    }
    if (req.method === 'POST' && pathname === '/api/push/unsubscribe') {
      if (!user) return sendJson(res, 401, { error: 'no user' });
      const body = await readBody(req);
      const ep = body && typeof body.endpoint === 'string' ? body.endpoint : '';
      if (!ep) return sendJson(res, 400, { error: 'endpoint is required' });
      const r = removeSubscription(user, ep);
      return sendJson(res, 200, r);
    }
    // PWA manifest — Safari on iOS needs this (plus an apple-touch-icon and the page added
    // to the Home Screen) before pushManager.subscribe() will work.
    if (req.method === 'GET' && pathname === '/manifest.webmanifest') {
      const m = {
        name: 'Lie-Down Work Mode',
        short_name: 'Sloth',
        start_url: '/',
        display: 'standalone',
        background_color: '#0f1115',
        theme_color: '#0f1115',
        icons: [
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
        ],
      };
      res.writeHead(200, { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'max-age=3600' });
      return res.end(JSON.stringify(m));
    }
    // Service worker root: must be served from the same origin, with a no-cache header so
    // updates land on the next page load. The /sw.js path is the scope ceiling (root).
    if (req.method === 'GET' && pathname === '/sw.js') {
      const abs = join(__dirname, 'public', 'sw.js');
      let buf; try { buf = readFileSync(abs); } catch { return sendJson(res, 404, { error: 'not found' }); }
      res.writeHead(200, {
        'content-type': 'text/javascript; charset=utf-8',
        'cache-control': 'no-store',
        'service-worker-allowed': '/',
      });
      return res.end(buf);
    }
    if (req.method === 'GET' && pathname === '/icon.svg') {
      const abs = join(__dirname, 'public', 'icon.svg');
      let buf; try { buf = readFileSync(abs); } catch { return sendJson(res, 404, { error: 'not found' }); }
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=86400' });
      return res.end(buf);
    }
    if (pathname === '/api/sessions') {
      if (!user) return sendJson(res, 401, { error: 'no user' });
      if (req.method === 'GET') {
        const list = allSessions().filter(s => s.owner === user).map((s) => {
          const summ = sessSummary(s); maybePushPermission(s, summ); return summ;
        });
        return sendJson(res, 200, { sessions: list });
      }
      if (req.method === 'POST') {
        const body = await readBody(req);
        const cwd = typeof body.cwd === 'string' ? body.cwd.trim() : '';
        // Don't silently fall back to the server's own dir — a missing cwd means the client
        // sent something wrong; surface it instead of spawning claude in H:\Lie-Down Work Mode.
        if (!cwd) return sendJson(res, 400, { error: 'A working directory (cwd) is required — got an empty one' });
        if (!existsSync(cwd)) return sendJson(res, 400, { error: 'Directory does not exist: ' + cwd });
        const s = newSession(cwd, user);
        return sendJson(res, 200, { id: s.id });
      }
    }
    // Generic session: spawn claude in a per-task workspace under .liedown-work/<id>/.
    // Client flow: POST here with { intent } → upload any attachments to /upload → POST /start.
    // The two-step (create then start) is so attachments are in place before claude reads INTENT.md.
    if (req.method === 'POST' && pathname === '/api/sessions/generic') {
      if (!user) return sendJson(res, 401, { error: 'no user' });
      const body = await readBody(req);
      const intent = (typeof body.intent === 'string' ? body.intent : '').trim();
      if (!intent) return sendJson(res, 400, { error: 'An intent (task description) is required — got an empty one' });
      const s = newGenericSession(intent, user);
      return sendJson(res, 200, { id: s.id, cwd: s.cwd });
    }
    const m = pathname.match(SESSION_ROUTE);
    if (m) {
      if (!user) return sendJson(res, 401, { error: 'no user' });
      const s = getSession(m[1]);
      // 404 (not 403) when the session belongs to someone else — don't reveal it exists.
      if (!s || s.owner !== user) return sendJson(res, 404, { error: 'no such session' });
      const action = m[2];

      if (req.method === 'GET' && !action) {
        const summ = sessSummary(s);          // resolves s.transcriptPath as a side effect
        maybePushPermission(s, summ);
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
      // Live-screen mirror: the current TUI viewport as an ANSI string the phone writes
      // straight into its own xterm.js. `rev` lets the phone skip a repaint when nothing
      // changed since its last poll.
      if (req.method === 'GET' && action === 'pty') {
        return sendJson(res, 200, { rev: s.screenRev, screen: s.screenSerialized() });
      }
      // Answer a permission prompt: { option: <number> } → arrow the live menu to that
      // option and confirm. 400 (not silent) when there is no prompt or no such option,
      // so the phone can tell the operator the dialog moved on under them.
      if (req.method === 'POST' && action === 'permission') {
        const body = await readBody(req);
        const r = s.answerPermission(body.option);
        return sendJson(res, r.ok ? 200 : 409, r.ok ? { ok: true } : { error: r.error });
      }
      // Switch this session's approval mode (手动/半自动/全自动) live: { mode: <name> }.
      // setMode respawns `claude --resume` under the new --permission-mode — the
      // conversation continues. 409 when the mode is unknown or the session has exited.
      if (req.method === 'POST' && action === 'mode') {
        const body = await readBody(req);
        const r = s.setMode(String(body.mode || ''));
        return sendJson(res, r.ok ? 200 : 409, r.ok ? { ok: true, mode: r.mode } : { error: r.error });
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
  console.log(`Sloth Mode server up: http://localhost:${PORT}`);
  if (lanIp) console.log(`On your phone (same Wi-Fi): http://${lanIp}:${PORT}`);
  else console.log(`On your phone (same Wi-Fi): http://<this-pc-LAN-ip>:${PORT}`);
});

// Auto-wake a stuck session: Esc cancels the stalled inference request, then "继续"
// re-triggers it. The 4s gap lets the TUI settle back to its prompt before the resend.
// The counter/escalation decision is planAutoWake() in src/autowake.mjs — this only
// performs the side effect the plan asked for.
function autoWake(s) {
  console.log(`[autowake] ${s.id} (${s.cwd}) — nudging stuck session (Esc + 继续)`);
  s.sendKey('escape');
  setTimeout(() => { try { s.send('继续'); } catch { /* session may have gone away */ } }, 4000);
}

// Server-side watchdog: every heartbeat, snapshot each session to its .liedown-state
// file AND auto-recover any that have gone stuck. This loop lives in the server
// process, so a claude frozen mid-inference — which never cleanly "stops" and so
// could never trigger a Stop / SessionEnd hook — is still caught and nudged.
// One bad session must not stall the heartbeat.
setInterval(() => {
  for (const s of allSessions()) {
    try {
      const summ = sessSummary(s);                                         // resolves s.transcriptPath
      maybePushPermission(s, summ);
      const turns = s.transcriptPath ? readRecentTurns(s.transcriptPath, 12) : [];

      // Most recent assistant turn = the session's last real progress. A nudge only
      // "worked" once claude produces output dated after it (not the echoed keystrokes).
      let progressTs = 0;
      for (const t of turns) {
        if (t.role === 'assistant') { const p = Date.parse(t.ts) || 0; if (p > progressTs) progressTs = p; }
      }
      const plan = planAutoWake(
        { count: s.autoWakeCount, at: s.autoWakeAt },
        { status: summ.status, progressTs, now: Date.now() },
      );
      s.autoWakeCount = plan.count;
      s.autoWakeAt = plan.at;
      if (plan.nudge) autoWake(s);
      if (summ.status === 'stuck') {
        summ.autoWake = { count: plan.count, max: AUTOWAKE_MAX, escalated: plan.escalated };
      }
      maybePushAnomaly(s, summ);   // after summ.autoWake is populated — escalation depends on it

      writeSessionState(s, summ, turns);
    } catch { /* skip this session this beat — try again next heartbeat */ }
  }
}, STATE_SNAPSHOT_MS);
