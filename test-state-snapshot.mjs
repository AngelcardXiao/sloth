// Regression test for STATE.md snapshots (src/state-snapshot.mjs).
// Run: node test-state-snapshot.mjs
import { renderState } from './src/state-snapshot.mjs';

let pass = 0, fail = 0;
const ok = (cond, label) => {
  if (cond) { pass++; console.log('  ok   ' + label); }
  else { fail++; console.log('  FAIL ' + label); }
};

// 1. A hung session — the exact case STATE.md exists to survive.
console.log('1. Hung session (status=stuck): snapshot must carry the recovery path:');
const hung = {
  id: 'adc24105', owner: 'Xinchen', cwd: 'H:\\Lie-Down Work Mode',
  startedAt: Date.parse('2026-05-16T13:16:00Z'),
  transcriptPath: 'C:\\Users\\x\\.claude\\projects\\H--Lie-Down-Work-Mode\\adc24105-57d7.jsonl',
};
const turns = [
  { role: 'user', ts: '2026-05-16T13:30:00Z', text: 'github 迭代问题处理的怎么样了？' },
  { role: 'assistant', ts: '2026-05-16T13:32:00Z', text: 'Checked the repo state.',
    tools: [{ name: 'Bash', brief: 'git status --short' }] },
];
const md = renderState(hung, { status: 'stuck', stuckMinutes: 27 }, turns);
ok(md.includes('STUCK'), 'status line flags STUCK');
ok(md.includes('27 min'), 'shows how long it has been quiet');
ok(md.includes('claude --resume'), 'gives the one resume command');
ok(md.includes(hung.transcriptPath), 'points at the transcript to resume');
ok(md.includes('github 迭代'), 'recent turns carry the live conversation thread');
ok(md.includes('git status --short'), 'tool calls are listed under their turn');

// 2. Fresh idle session, no turns yet — must not crash on an empty transcript.
console.log('2. Idle session, no turns yet:');
const md2 = renderState({ id: 'beef', cwd: 'H:\\proj', startedAt: Date.now() }, { status: 'idle' }, []);
ok(md2.includes('IDLE'), 'idle status renders');
ok(md2.includes('No conversational turns'), 'empty transcript handled gracefully');
ok(!md2.includes('| Transcript |'), 'no Transcript row when transcriptPath is absent');

// 3. Degenerate input — null turns, empty summary — must still return a string.
console.log('3. Degenerate input never throws:');
let robust = false;
try { robust = typeof renderState({ id: 'x', cwd: 'C:\\x', startedAt: 0 }, {}, null) === 'string'; }
catch { robust = false; }
ok(robust, 'renders a string with null turns + empty summ');

console.log(fail ? `\n${fail} FAILED` : `\nALL PASS (${pass})`);
process.exit(fail ? 1 : 0);
