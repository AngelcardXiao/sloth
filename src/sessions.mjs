// PTY-backed Claude Code sessions. The server owns each `claude` process's stdin,
// so the phone can type into it. Display comes from the transcript (see transcript.mjs),
// not from this PTY stream — the raw TUI bytes are noise *for display*.
//
// They are NOT noise for permission approval: a permission dialog appears ONLY in the
// PTY stream, never in the transcript. So each session also mirrors its PTY into a
// headless terminal — an authoritative copy of the live screen — which the server
// parses for permission prompts and relays to the phone (v0.3.0 remote approval).
import pty from 'node-pty';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import headless from '@xterm/headless';
import serializePkg from '@xterm/addon-serialize';
import { parsePermissionScreen } from './permission.mjs';

const { Terminal } = headless;
const { SerializeAddon } = serializePkg;

const CLAUDE_BIN = process.env.CLAUDE_BIN
  || 'H:\\Apps\\node-v22.22.1-win-x64\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe';

// A new session boots in `default` permission mode: claude draws a TUI dialog for every
// tool it is not pre-authorised for, and that dialog is what the headless mirror parses
// into the phone's approve/deny card. This is load-bearing for remote approval — without
// it claude would start in the user's configured `auto` mode (a built-in classifier
// silently decides each tool call; a denied high-risk action just fails, reaching
// nobody). LIEDOWN_PERMISSION_MODE overrides the *initial* mode; the phone can then
// switch a live session between the three tiers below — see Session.setMode().
const PERMISSION_MODE = process.env.LIEDOWN_PERMISSION_MODE || 'default';

// The three approval tiers the phone's mode switch cycles. Each is a real Claude Code
// --permission-mode value:
//   'default'           手动   — every non-preauthorised tool draws a dialog → a phone card.
//   'acceptEdits'       半自动 — file edits auto-accepted; Bash / other tools still prompt.
//   'bypassPermissions' 全自动 — nothing prompts; claude runs unattended (approval net off).
export const MODES = ['default', 'acceptEdits', 'bypassPermissions'];

// Control keys the phone can send (for navigating menus, interrupting, etc.).
const KEYS = {
  enter: '\r', 'ctrl-c': '\x03', escape: '\x1b', tab: '\t', 'shift-tab': '\x1b[Z',
  up: '\x1b[A', down: '\x1b[B', left: '\x1b[D', right: '\x1b[C',
};

const IDLE_AFTER_MS = 2500;   // no PTY output for this long ⇒ "idle" (precise "waiting" is stage 2, via Notification hook)

// PTY geometry. The headless mirror MUST use the same cols/rows or the screen the phone
// sees — and the permission dialog parsed off it — is misaligned.
const COLS = 120, ROWS = 40;

class Session {
  constructor(cwd, owner) {
    this.id = randomUUID().slice(0, 8);
    this.owner = owner || null;       // which user owns this session (multi-user isolation)
    this.cwd = resolve(cwd);          // normalize: collapses '\\', forward slashes, relative bits
    this.startedAt = Date.now();
    this.lastOutputAt = Date.now();
    this.exitCode = null;
    this.transcriptPath = null;   // resolved lazily on first read
    this.autoWakeCount = 0;       // auto-wake nudges since this session last made progress
    this.autoWakeAt = 0;          // ts of the last auto-wake nudge (see src/autowake.mjs)
    this.screenRev = 0;           // bumps on every PTY byte — lets the phone poll the mirror cheaply
    // A claude session id we pick ourselves (--session-id), so a later mode switch can
    // reliably `claude --resume <this id>` the *same* conversation. Deterministic — no
    // dependency on discovering the transcript file first.
    this.claudeSessionId = randomUUID();
    this.mode = MODES.includes(PERMISSION_MODE) ? PERMISSION_MODE : 'default';
    this.alive = false;
    this.term = null; this._screen = null; this._serialize = null;
    // First spawn: a fresh conversation under our chosen id.
    this._spawn(['--session-id', this.claudeSessionId]);
  }

  // Spawn `claude`, wiring a fresh PTY + headless mirror onto this session. `extraArgs`
  // is ['--session-id', id] for the first spawn and ['--resume', id] for a mode-switch
  // respawn; the current --permission-mode is always appended last. onData/onExit are
  // guarded by `this.term !== term`: a mode switch installs a new PTY, and the superseded
  // one's trailing bytes / expected exit must not touch the live session state.
  _spawn(extraArgs) {
    const args = [...extraArgs, '--permission-mode', this.mode];
    const term = pty.spawn(CLAUDE_BIN, args, {
      name: 'xterm-256color', cols: COLS, rows: ROWS, cwd: this.cwd, env: process.env,
    });
    // Headless mirror of the live TUI. Consumes every PTY byte and maintains the
    // authoritative screen state — the source for permissionPrompt() and the phone mirror.
    const screen = new Terminal({ cols: COLS, rows: ROWS, scrollback: 200, allowProposedApi: true });
    const serialize = new SerializeAddon();
    screen.loadAddon(serialize);
    this.term = term;
    this._screen = screen;
    this._serialize = serialize;
    this.alive = true;
    this.exitCode = null;
    this.lastOutputAt = Date.now();
    term.onData((d) => {
      if (this.term !== term) return;          // superseded by a mode-switch respawn
      this.lastOutputAt = Date.now();
      this.screenRev++;
      try { screen.write(d); } catch { /* a malformed chunk must not kill the session */ }
    });
    term.onExit(({ exitCode }) => {
      if (this.term !== term) return;          // a superseded PTY's exit is expected — ignore
      this.alive = false;
      this.exitCode = exitCode;
    });
  }

  // Switch this session's approval mode (手动/半自动/全自动) live. --permission-mode is a
  // spawn-time flag, so the switch respawns `claude --resume <our session id>`: the
  // conversation continues (transcript reused, context intact) and only the PTY blinks
  // for the moment claude takes to reload. No-op when the mode is unchanged.
  setMode(mode) {
    if (!MODES.includes(mode)) return { ok: false, error: 'unknown permission mode: ' + mode };
    if (!this.alive) return { ok: false, error: 'session has exited' };
    if (mode === this.mode) return { ok: true, mode };
    const oldTerm = this.term, oldScreen = this._screen;
    this.mode = mode;
    this._spawn(['--resume', this.claudeSessionId]);   // installs the new term/screen
    try { oldTerm.kill(); } catch {}                   // old onExit is guarded → no false 'exited'
    try { oldScreen.dispose(); } catch {}
    return { ok: true, mode };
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

  // The live ROWS-row viewport, one string per row. Scrollback is excluded on purpose:
  // a stale, already-answered prompt sitting in history must never read as a live one.
  screenText() {
    const b = this._screen.buffer.active;
    const out = [];
    for (let r = 0; r < ROWS; r++) {
      const ln = b.getLine(b.baseY + r);
      out.push(ln ? ln.translateToString(true) : '');
    }
    return out;
  }

  // The viewport serialized back to an ANSI string — the phone writes this straight into
  // its own xterm.js to mirror the screen 1:1.
  screenSerialized() {
    try { return this._serialize.serialize({ scrollback: 0 }); } catch { return ''; }
  }

  // The permission dialog currently on screen, or null. See src/permission.mjs.
  permissionPrompt() {
    if (!this.alive) return null;
    try { return parsePermissionScreen(this.screenText()); } catch { return null; }
  }

  // Answer the live permission menu: arrow from its current selection to option `n`,
  // then Enter. Re-reads the screen so the move is measured from the real selection,
  // not a client guess that may be a poll-interval stale.
  answerPermission(n) {
    if (!this.alive) return { ok: false, error: 'session has exited' };
    const perm = this.permissionPrompt();
    if (!perm) return { ok: false, error: 'no permission prompt on screen' };
    const idx = perm.options.findIndex((o) => o.n === Number(n));
    if (idx < 0) return { ok: false, error: 'no such option' };
    const delta = idx - perm.selected;
    const step = delta >= 0 ? KEYS.down : KEYS.up;
    this.term.write(step.repeat(Math.abs(delta)) + KEYS.enter);
    return { ok: true };
  }

  kill() {
    try { this.term.kill(); } catch {}
    try { this._screen.dispose(); } catch {}
    this.alive = false;
  }

  summary() {
    return { id: this.id, owner: this.owner, cwd: this.cwd, status: this.status(), mode: this.mode, pid: this.term ? this.term.pid : null, startedAt: this.startedAt };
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
