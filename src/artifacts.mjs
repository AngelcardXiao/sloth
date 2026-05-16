// Detect previewable artifacts a session produced — so the phone can pop an inline
// preview without the user touching the desktop. Two kinds:
//   - file: a local .html/.htm or image/pdf the session wrote (the /design-html,
//           Pretext, screenshot, report cases). Served back via GET /file?path=.
//   - url : a local dev-server URL (localhost:PORT) the session mentioned. Shown
//           as a link, host rewritten to the LAN IP so the phone can reach it on
//           the same Wi-Fi. (Full reverse-proxy through the tunnel is stage 2.)
//
// We re-parse the .jsonl transcript ourselves rather than relying on the trimmed
// `tools[].brief` the UI gets — file paths are often longer than that 80-char cap.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { isAbsolute, resolve, join } from 'node:path';

const PREVIEWABLE = /\.(?:html?|png|jpe?g|gif|svg|webp|pdf|mp4|webm|mov|m4v|mp3|wav|m4a|ogg)$/i;
const EXTS = 'html?|png|jpe?g|gif|svg|webp|pdf|mp4|webm|mov|m4v|mp3|wav|m4a|ogg';
// Bare paths (no spaces): Windows drive C:\... or POSIX-ish ./... ../... /...
const FILE_RE = new RegExp(`(?:[a-zA-Z]:[\\\\/]|\\.{0,2}[\\\\/])[^\\s"'\`<>|*?]+\\.(?:${EXTS})(?=$|[\\s"'\`<>)\\],]|$)`, 'gi');
// Quoted paths (allow spaces inside the quotes) — Windows paths often live under `C:\Program Files\…`
// or other dirs with spaces. Match `"…"`, `'…'`, or `` `…` ``. Capture group 1 = the inner path.
const QUOTED_FILE_RE = new RegExp(`(?:["'\`])((?:[a-zA-Z]:[\\\\/]|\\.{0,2}[\\\\/])[^"'\`<>|*?\\n\\r]+\\.(?:${EXTS}))(?=["'\`])`, 'gi');
const URL_RE  = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d{2,5})?(?:\/[^\s"'`<>)\],]*)?/gi;

export function isPreviewable(p) { return PREVIEWABLE.test(String(p || '')); }

// Returns at most `limit` artifacts, most-recently-referenced first.
export function detectArtifacts(transcriptPath, cwd, limit = 8) {
  if (!transcriptPath || !existsSync(transcriptPath)) return [];
  let lines;
  try { lines = readFileSync(transcriptPath, 'utf8').split('\n'); } catch { return []; }

  const files = new Map();   // absPath -> artifact
  const urls = new Map();    // url -> artifact
  const addFile = (raw) => {
    if (!raw) return;
    let p = String(raw).trim().replace(/^['"`]|['"`]$/g, '');
    try { p = isAbsolute(p) ? p : resolve(cwd || process.cwd(), p); } catch { return; }
    if (!isPreviewable(p)) return;
    try { if (!statSync(p).isFile()) return; } catch { return; }
    files.delete(p); files.set(p, { kind: 'file', value: p, label: p.replace(/^.*[\\/]/, '') });
  };
  const scanText = (s) => {
    if (!s || typeof s !== 'string') return;
    for (const m of s.matchAll(FILE_RE)) addFile(m[0]);
    for (const m of s.matchAll(QUOTED_FILE_RE)) addFile(m[1]);
    for (const m of s.matchAll(URL_RE)) {
      const u = m[0].replace(/[).,;]+$/, '');
      urls.delete(u); urls.set(u, { kind: 'url', value: u, label: u });
    }
  };

  for (const line of lines) {
    if (!line) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const content = o && o.message && o.message.content;
    if (typeof content === 'string') { scanText(content); continue; }
    if (!Array.isArray(content)) continue;
    for (const c of content) {
      if (!c) continue;
      if (c.type === 'text') scanText(c.text);
      else if (c.type === 'tool_use' && c.input && typeof c.input === 'object') {
        addFile(c.input.file_path);
        addFile(c.input.notebook_path);
        scanText(c.input.command);
        scanText(c.input.url);
      } else if (c.type === 'tool_result') {
        if (typeof c.content === 'string') scanText(c.content);
        else if (Array.isArray(c.content)) for (const cc of c.content) if (cc && cc.type === 'text') scanText(cc.text);
      }
    }
  }

  // Sweep cwd/out/ directly: any previewable file the session dropped there should chip,
  // whether or not the agent happened to spell its path with a recognizable prefix in the
  // transcript. This is the "deliver-not-announce" guarantee — out/ is the contract.
  if (cwd) {
    const outDir = resolve(cwd, 'out');
    try {
      for (const entry of readdirSync(outDir, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        if (!isPreviewable(entry.name)) continue;
        const p = join(outDir, entry.name);
        if (!files.has(p)) files.set(p, { kind: 'file', value: p, label: entry.name });
      }
    } catch {}
  }

  return [...urls.values()].reverse().concat([...files.values()].reverse()).slice(0, limit);
}
