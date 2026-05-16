// Stage-0 spike: can node-pty drive `claude` interactive TUI under Windows ConPTY?
// Goal: spawn claude in a PTY, capture output, send a line to stdin, observe a response.
// Run: node spike-pty.mjs
import { spawn } from 'node-pty';
import { writeFileSync, appendFileSync } from 'node:fs';

const CLAUDE_EXE = 'H:\\Apps\\node-v22.22.1-win-x64\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe';
const LOG = 'H:\\Lie-Down Work Mode\\spike-pty.log';
writeFileSync(LOG, `=== spike start ${new Date().toISOString()} ===\n`);
const log = (s) => appendFileSync(LOG, s);

console.log('[spike] spawning claude under PTY (120x30)...');
const term = spawn(CLAUDE_EXE, [], {
  name: 'xterm-256color',
  cols: 120,
  rows: 30,
  cwd: 'H:\\Lie-Down Work Mode',
  env: process.env,
});

let bytes = 0;
term.onData((d) => {
  bytes += d.length;
  process.stdout.write(d);   // mirror raw to our stdout so we see the TUI
  log(d);                    // and to the log file (with ANSI, for inspection)
});

term.onExit(({ exitCode, signal }) => {
  console.log(`\n[spike] claude exited code=${exitCode} signal=${signal} totalBytes=${bytes}`);
  log(`\n=== exit code=${exitCode} signal=${signal} bytes=${bytes} ===\n`);
  process.exit(0);
});

// After 6s (give the TUI time to render), type a prompt + Enter.
setTimeout(() => {
  console.log('\n[spike] --- writing prompt to PTY stdin ---');
  log('\n=== SENT: hi reply with exactly the word PONG ===\n');
  term.write('hi, reply with exactly the word PONG and nothing else\r');
}, 6000);

// After 35s, send Ctrl-C twice then give up.
setTimeout(() => {
  console.log('\n[spike] --- sending exit ---');
  term.write('\x03');           // Ctrl-C
  setTimeout(() => term.write('\x03'), 300);
  setTimeout(() => { try { term.kill(); } catch {} process.exit(0); }, 2000);
}, 35000);
