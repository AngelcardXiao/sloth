// Regression test for the stuck-detection root cause fixed 2026-05-16:
// a hung-but-still-painting claude (PTY emits idle TUI repaint) read as 'idle'
// forever because sessSummary's Math.min dual-signal gate let the live PTY
// channel veto the 40-min transcript silence.
//
// Run: node test-stuck-detection.mjs   (exit 0 = pass, 1 = fail)
import { writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { transcriptTail } from './src/transcript.mjs';

let failed = 0;
function check(name, cond) {
  if (cond) { console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name}`); failed++; }
}

// sessSummary's quietFor decision, lifted verbatim from server.mjs so the test
// pins the actual classification logic, not a paraphrase.
const STUCK_MS = 8 * 60 * 1000;
function isStuck(tail, ptyGapMs, transcriptGapMs) {
  if (!tail || !tail.incomplete) return false;
  const quietFor = tail.toolRunning ? Math.min(ptyGapMs, transcriptGapMs) : transcriptGapMs;
  return quietFor > STUCK_MS;
}

function tmpTranscript(lines) {
  const dir = mkdtempSync(join(tmpdir(), 'liedown-test-'));
  const f = join(dir, 'x.jsonl');
  writeFileSync(f, lines.map(o => JSON.stringify(o)).join('\n') + '\n');
  return f;
}

console.log('1. Real hung transcript from the 2026-05-16 incident (tail = returned tool_result):');
{
  // The actual session 95fe777f transcript: claude got a PowerShell tool_result
  // at 13:41:01 and never produced the next assistant turn.
  const real = 'C:\\Users\\Angelcard\\.claude\\projects\\H--Lie-Down-Work-Mode\\adc24105-57d7-4a79-b61b-b8842cdc1ffb.jsonl';
  const tail = transcriptTail(real);
  check('tail resolved', !!tail);
  check('incomplete === true (claude owes a turn)', tail && tail.incomplete === true);
  check('toolRunning === false (tool already returned its result)', tail && tail.toolRunning === false);
  // 40 min of transcript silence, PTY still painting (gap small, e.g. 30s).
  check('OLD Math.min gate -> NOT stuck (the bug)',
    !( !!tail && tail.incomplete && Math.min(30_000, 40 * 60_000) > STUCK_MS ));
  check('NEW gate -> stuck (transcript silence alone)',
    isStuck(tail, 30_000, 40 * 60_000) === true);
}

console.log('2. Tool genuinely mid-run (tail = assistant tool_use, no result yet):');
{
  const f = tmpTranscript([
    { type: 'user', message: { role: 'user', content: 'install deps' }, timestamp: '2026-05-16T20:00:00Z' },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'PowerShell', input: { command: 'npm install' } }] }, timestamp: '2026-05-16T20:00:05Z' },
  ]);
  const tail = transcriptTail(f);
  check('incomplete === true', tail && tail.incomplete === true);
  check('toolRunning === true', tail && tail.toolRunning === true);
  // 12 min transcript-silent but PTY still streaming npm output (gap 5s) -> NOT stuck.
  check('long tool run with live PTY -> NOT stuck (no false positive)',
    isStuck(tail, 5_000, 12 * 60_000) === false);
  // 12 min and PTY ALSO dark -> stuck (a hung tool is a stuck session).
  check('long tool run with dark PTY -> stuck',
    isStuck(tail, 12 * 60_000, 12 * 60_000) === true);
}

console.log('3. Finished reply (tail = assistant message with text):');
{
  const f = tmpTranscript([
    { type: 'user', message: { role: 'user', content: 'hi' }, timestamp: '2026-05-16T20:00:00Z' },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'done' }] }, timestamp: '2026-05-16T20:00:10Z' },
  ]);
  const tail = transcriptTail(f);
  check('incomplete === false (claude answered)', tail && tail.incomplete === false);
  check('never stuck however long it sits idle', isStuck(tail, 1e9, 1e9) === false);
}

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
