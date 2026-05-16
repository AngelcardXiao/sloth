// Claude Code hook → Sloth "waiting" state.
// Registered globally for Notification / Stop / SubagentStop / UserPromptSubmit.
// Reads the hook JSON from stdin and writes <state-dir>/<session_id>.json
// = { state, ts, message, event }. The server reads these so the phone can
// show which session is actually blocked on the user (vs. just done) — DESIGN.md stage 2.
// Must be dead simple and fast: it runs for *every* such event in *every* claude session.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const DIR = process.env.LIEDOWN_STATE_DIR || join(homedir(), '.liedown', 'sessions');
const HARD_EXIT_MS = 2000;        // never let a hook hang a session

const bail = (code = 0) => process.exit(code);
const killer = setTimeout(bail, HARD_EXIT_MS);
killer.unref?.();

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('error', () => bail());
process.stdin.on('end', () => {
  clearTimeout(killer);
  let j = {};
  try { j = JSON.parse(raw); } catch {}
  const sid = j && j.session_id;
  if (!sid || /[\\/:]/.test(String(sid))) bail();        // no id / unsafe id → nothing to do
  const ev = String((j && j.hook_event_name) || '');
  const state =
    ev === 'Notification' ? 'waiting' :
    ev === 'UserPromptSubmit' ? 'running' :
    'idle';                                                // Stop / SubagentStop / anything else
  try {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(join(DIR, sid + '.json'), JSON.stringify({
      state, ts: Date.now(), event: ev,
      message: (j && typeof j.message === 'string') ? j.message.slice(0, 300) : '',
      transcriptPath: (j && typeof j.transcript_path === 'string') ? j.transcript_path : '',
    }));
  } catch {}
  bail();
});
