// Locate and parse a Claude Code session transcript (.jsonl) for display on the phone.
// We never screen-scrape the PTY — the .jsonl is the structured source of truth.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PROJECTS_DIR = join(homedir(), '.claude', 'projects');

// After we spawn `claude` in a directory, it writes its transcript under
// ~/.claude/projects/<slug>/<session-uuid>.jsonl. The slug scheme isn't worth
// guessing — instead we scan for a .jsonl that (a) is newer than our spawn time
// and (b) whose first lines report the same cwd. Robust to any slug rule.
// Normalize a Windows path for comparison: lowercase, collapse runs of / and \ to one \.
function normPath(p) {
  return String(p || '').replace(/[\\/]+/g, '\\').replace(/\\$/, '').toLowerCase();
}

export function findNewTranscript(cwd, spawnedAtMs) {
  if (!existsSync(PROJECTS_DIR)) return null;
  const wanted = normPath(cwd);
  let best = null;
  for (const proj of readdirSync(PROJECTS_DIR)) {
    const dir = join(PROJECTS_DIR, proj);
    let entries;
    try { entries = readdirSync(dir); } catch { continue; }
    for (const name of entries) {
      if (!name.endsWith('.jsonl')) continue;
      const full = join(dir, name);
      let st;
      try { st = statSync(full); } catch { continue; }
      if (st.mtimeMs < spawnedAtMs - 2000) continue;       // too old to be ours
      if (normPath(transcriptCwd(full)) !== wanted) continue;
      if (!best || st.mtimeMs > best.mtimeMs) best = { full, mtimeMs: st.mtimeMs };
    }
  }
  return best ? best.full : null;
}

function transcriptCwd(file) {
  try {
    const head = readFileSync(file, 'utf8').split('\n', 8);
    for (const line of head) {
      if (!line) continue;
      try { const o = JSON.parse(line); if (o.cwd) return String(o.cwd); } catch {}  // raw case; callers normalize for comparison
    }
  } catch {}
  return null;
}

// Directories the user has already run `claude` in (one folder per cwd under ~/.claude/projects).
// We read each project's newest .jsonl to recover the *real* cwd (the dir-name slug is lossy),
// drop ones that no longer exist, dedup, and sort most-recently-used first — so the phone can
// offer a tap-to-pick list instead of making the user type a path.
export function listKnownProjects(limit = 20) {
  if (!existsSync(PROJECTS_DIR)) return [];
  const found = [];
  for (const proj of readdirSync(PROJECTS_DIR)) {
    const dir = join(PROJECTS_DIR, proj);
    let names;
    try { names = readdirSync(dir).filter(n => n.endsWith('.jsonl')); } catch { continue; }
    let newest = null;
    for (const n of names) {
      let st; try { st = statSync(join(dir, n)); } catch { continue; }
      if (!newest || st.mtimeMs > newest.mtimeMs) newest = { full: join(dir, n), mtimeMs: st.mtimeMs };
    }
    if (!newest) continue;
    const cwd = transcriptCwd(newest.full);
    if (!cwd || !existsSync(cwd)) continue;
    if (/[\\/]\.claude[\\/]/i.test(cwd)) continue;        // git worktrees, hook dirs, etc — not real projects
    if (/^[a-zA-Z]:[\\/]?$/.test(cwd)) continue;          // bare drive root (C:\, H:\)
    found.push({ cwd, lastUsed: newest.mtimeMs });
  }
  const byPath = new Map();
  for (const p of found.sort((a, b) => b.lastUsed - a.lastUsed)) {
    const key = normPath(p.cwd);
    if (!byPath.has(key)) byPath.set(key, p);
  }
  return [...byPath.values()].slice(0, limit);
}

// Return the last `limit` conversational turns, shaped for the mobile UI.
// turn = { role: 'user'|'assistant', ts, text, tools? }
// Tool-result-only user messages are dropped (noise — the assistant's reply covers it).
export function readRecentTurns(file, limit = 25) {
  let lines;
  try { lines = readFileSync(file, 'utf8').split('\n'); } catch { return []; }
  const turns = [];
  for (const line of lines) {
    if (!line) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (o.type === 'user' && o.message) {
      const text = textOf(o.message.content);
      if (!text && hasToolResult(o.message.content)) continue;
      turns.push({ role: 'user', ts: o.timestamp, text });
    } else if (o.type === 'assistant' && o.message) {
      const text = textOf(o.message.content);
      const tools = toolsOf(o.message.content);
      if (!text && tools.length === 0) continue;
      turns.push({ role: 'assistant', ts: o.timestamp, text, tools });
    }
  }
  return turns.slice(-limit);
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.filter(c => c && c.type === 'text').map(c => c.text).join('\n').trim();
  return '';
}
function hasToolResult(content) {
  return Array.isArray(content) && content.some(c => c && c.type === 'tool_result');
}
function toolsOf(content) {
  if (!Array.isArray(content)) return [];
  return content.filter(c => c && c.type === 'tool_use').map(c => ({ name: c.name, brief: briefInput(c.input) }));
}
function briefInput(input) {
  if (!input || typeof input !== 'object') return '';
  const k = input.file_path || input.path || input.command || input.pattern || input.url || input.prompt || input.description;
  const s = k == null ? '' : String(k);
  return s.length > 80 ? s.slice(0, 79) + '…' : s;
}

// Tools whose semantics are "suspend the turn and wait for the human": until the user
// answers, claude is *blocked* — not idle, not hung. A session parked on one of these is
// the one "waiting on you" signal readable straight from the transcript, no Notification
// hook needed. The hook never fired for AskUserQuestion anyway — it's a tool call, not a
// permission prompt — which is exactly why such a session used to read as a grey 'idle'.
const BLOCKING_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);

// Given an assistant message's content, decide whether it is blocked on the user:
//  - null  ⇒ no unanswered user-blocking tool_use here
//  - ''    ⇒ blocked, but no question text to show
//  - '...' ⇒ blocked; the first question, for the phone's "waiting" banner
function blockedOnUser(content) {
  if (!Array.isArray(content)) return null;
  for (const c of content) {
    if (!c || c.type !== 'tool_use' || !BLOCKING_TOOLS.has(c.name)) continue;
    const qs = c.input && c.input.questions;          // AskUserQuestion: { questions:[{question,…}] }
    if (Array.isArray(qs) && qs[0] && qs[0].question) return String(qs[0].question);
    return '';
  }
  return null;
}

// Inspect the transcript tail to answer "is claude mid-cycle?" — used to tell a session
// that genuinely hung (hung inference / crashed-but-alive process / a prompt the PTY never
// took) apart from one that simply finished. Returns { ts, incomplete, toolRunning,
// askMessage } or null.
//  - incomplete=true  ⇒ the last conversational entry is NOT a finished assistant reply:
//    claude got a user prompt or tool results and still owes the next assistant turn.
//  - incomplete=false ⇒ the last entry is an assistant message with visible text — claude
//    answered; the session is done, not stuck.
//  - askMessage       ⇒ non-null when the tail is an unanswered user-blocking tool
//    (AskUserQuestion / ExitPlanMode): the session is *waiting on you*, not idle and not
//    hung — see BLOCKING_TOOLS. The string is the first question, for the phone banner.
export function transcriptTail(file) {
  let lines;
  try { lines = readFileSync(file, 'utf8').split('\n'); } catch { return null; }
  let last = null;
  for (const line of lines) {
    if (!line) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if ((o.type === 'user' || o.type === 'assistant') && o.message) last = o;   // skip trailing meta lines (ai-title, permission-mode, …)
  }
  if (!last) return null;
  const ts = Date.parse(last.timestamp) || 0;
  // A finished reply is an assistant message carrying visible text. Anything else at the
  // tail — assistant tool_use only, or a user line (fresh prompt / tool_result) — means
  // claude still owes the next assistant turn.
  const incomplete = !(last.type === 'assistant' && textOf(last.message.content));
  // toolRunning: the tail is an assistant tool_use with no tool_result back yet — a tool
  // is mid-run. Its output (npm install, ffmpeg, a subagent) legitimately streams through
  // the PTY for minutes, so the PTY channel is a real "still alive" signal *only* in this
  // case. When claude instead owes an assistant turn (tail is a prompt / a returned
  // tool_result), the PTY carries nothing but idle TUI repaint — not liveness. sessSummary()
  // uses this to decide whether the PTY byte stream may veto a stuck verdict.
  const toolRunning = incomplete && last.type === 'assistant';
  // Only an assistant tool_use tail can be blocked on the user, so compute it just there.
  const askMessage = toolRunning ? blockedOnUser(last.message.content) : null;
  return { ts, incomplete, toolRunning, askMessage };
}
