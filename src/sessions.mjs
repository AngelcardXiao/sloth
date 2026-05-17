// PTY-backed Claude Code sessions. The server owns each `claude` process's stdin,
// so the phone can type into it. Display comes from the transcript (see transcript.mjs),
// not from this PTY stream — the raw TUI bytes are noise.
import pty from 'node-pty';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

const CLAUDE_BIN = process.env.CLAUDE_BIN
  || 'H:\\Apps\\node-v22.22.1-win-x64\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe';

// Control keys the phone can send (for navigating menus, interrupting, etc.).
const KEYS = {
  enter: '\r', 'ctrl-c': '\x03', escape: '\x1b', tab: '\t', 'shift-tab': '\x1b[Z',
  up: '\x1b[A', down: '\x1b[B', left: '\x1b[D', right: '\x1b[C',
};

const IDLE_AFTER_MS = 2500;   // no PTY output for this long ⇒ "idle" (precise "waiting" is stage 2, via Notification hook)

class Session {
  constructor(cwd, owner) {
    this.id = randomUUID().slice(0, 8);
    this.owner = owner || null;       // which user owns this session (multi-user isolation)
    this.cwd = resolve(cwd);          // normalize: collapses '\\', forward slashes, relative bits
    this.startedAt = Date.now();
    this.lastOutputAt = Date.now();
    this.alive = true;
    this.exitCode = null;
    this.transcriptPath = null;   // resolved lazily on first read
    this.autoWakeCount = 0;       // auto-wake nudges since this session last made progress
    this.autoWakeAt = 0;          // ts of the last auto-wake nudge (see src/autowake.mjs)
    this.term = pty.spawn(CLAUDE_BIN, [], {
      name: 'xterm-256color', cols: 120, rows: 40, cwd: this.cwd, env: process.env,
    });
    this.term.onData(() => { this.lastOutputAt = Date.now(); });
    this.term.onExit(({ exitCode }) => { this.alive = false; this.exitCode = exitCode; });
  }

  // Send a prompt and submit it. Newlines collapse to spaces (the TUI treats Enter
  // as submit); split long multi-line prompts into multiple sends if needed.
  send(text) {
    if (!this.alive) return;
    this.term.write(String(text).replace(/\r?\n/g, ' ') + '\r');
  }

  sendKey(name) {
    if (!this.alive) return;
    const seq = KEYS[name];
    if (seq) this.term.write(seq);
  }

  status() {
    if (!this.alive) return 'exited';
    return Date.now() - this.lastOutputAt > IDLE_AFTER_MS ? 'idle' : 'running';
  }

  kill() {
    try { this.term.kill(); } catch {}
    this.alive = false;
  }

  summary() {
    return { id: this.id, owner: this.owner, cwd: this.cwd, status: this.status(), pid: this.term.pid, startedAt: this.startedAt };
  }
}

const sessions = new Map();

export function newSession(cwd, owner) {
  const s = new Session(cwd, owner);
  sessions.set(s.id, s);
  return s;
}
export function getSession(id) { return sessions.get(id); }
export function listSessions() { return [...sessions.values()].map(s => s.summary()); }
export function allSessions() { return [...sessions.values()]; }
export function dropSession(id) {
  const s = sessions.get(id);
  if (s) { s.kill(); sessions.delete(id); }
}
