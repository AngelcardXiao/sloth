// Regression test for the waiting-detection added 2026-05-16 (v0.2.4):
// a session parked on an unanswered AskUserQuestion / ExitPlanMode used to read as a
// grey 'idle' — the Notification hook never fires for a tool call — and, after STUCK_MS,
// could even decay into a false 'stuck'. transcriptTail now reports askMessage, and
// sessSummary classifies such a session as 'waiting' *before* the stuck check.
//
// Run: node test-waiting-detection.mjs   (exit 0 = pass, 1 = fail)
import { writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { transcriptTail } from './src/transcript.mjs';

let failed = 0;
function check(name, cond) {
  if (cond) { console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name}`); failed++; }
}

// sessSummary's waiting / stuck decision order, lifted verbatim from server.mjs so the
// test pins the actual classification — including that 'waiting' is decided before 'stuck'.
const STUCK_MS = 8 * 60 * 1000;
function classify(tail, ptyGapMs, transcriptGapMs) {
  if (!tail) return 'idle';
  if (tail.askMessage != null) return 'waiting';            // ← before the stuck check
  if (tail.incomplete) {
    const quietFor = tail.toolRunning ? Math.min(ptyGapMs, transcriptGapMs) : transcriptGapMs;
    if (quietFor > STUCK_MS) return 'stuck';
  }
  return 'idle';
}

function tmpTranscript(lines) {
  const dir = mkdtempSync(join(tmpdir(), 'liedown-test-'));
  const f = join(dir, 'x.jsonl');
  writeFileSync(f, lines.map(o => JSON.stringify(o)).join('\n') + '\n');
  return f;
}

// An assistant tool_use of AskUserQuestion, shaped like the real transcript entry.
const askToolUse = (qText) => ({
  type: 'assistant',
  message: { role: 'assistant', content: [{ type: 'tool_use', name: 'AskUserQuestion',
    input: { questions: [{ question: qText, header: 'x', options: [], multiSelect: false }] } }] },
  timestamp: '2026-05-16T20:00:05Z',
});

console.log('1. Unanswered AskUserQuestion at the tail:');
{
  const f = tmpTranscript([
    { type: 'user', message: { role: 'user', content: 'go' }, timestamp: '2026-05-16T20:00:00Z' },
    askToolUse('Which approach do you want?'),
  ]);
  const tail = transcriptTail(f);
  check('askMessage carries the question text', tail && tail.askMessage === 'Which approach do you want?');
  check('classifies as waiting', classify(tail, 0, 0) === 'waiting');
  check('40 min of silence -> still waiting, NOT a false stuck', classify(tail, 40 * 60_000, 40 * 60_000) === 'waiting');
}

console.log('2. AskUserQuestion already answered (user tool_result follows):');
{
  const f = tmpTranscript([
    askToolUse('Which approach?'),
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'option 1' }] }, timestamp: '2026-05-16T20:00:30Z' },
  ]);
  const tail = transcriptTail(f);
  check('askMessage === null (answered ⇒ not blocked)', tail && tail.askMessage === null);
  check('not waiting', classify(tail, 0, 0) !== 'waiting');
}

console.log('3. ExitPlanMode awaiting approval (no questions field):');
{
  const f = tmpTranscript([
    { type: 'user', message: { role: 'user', content: 'plan it' }, timestamp: '2026-05-16T20:00:00Z' },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'ExitPlanMode', input: { plan: 'do the thing' } }] }, timestamp: '2026-05-16T20:00:05Z' },
  ]);
  const tail = transcriptTail(f);
  check("askMessage === '' (blocking, but no question text)", tail && tail.askMessage === '');
  check('classifies as waiting', classify(tail, 0, 0) === 'waiting');
}

console.log('4. A normal long-running tool must NOT read as waiting:');
{
  const f = tmpTranscript([
    { type: 'user', message: { role: 'user', content: 'install' }, timestamp: '2026-05-16T20:00:00Z' },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'PowerShell', input: { command: 'npm install' } }] }, timestamp: '2026-05-16T20:00:05Z' },
  ]);
  const tail = transcriptTail(f);
  check('askMessage === null (PowerShell is not a blocking tool)', tail && tail.askMessage === null);
  check('still classified as a running tool, never waiting', classify(tail, 5_000, 12 * 60_000) !== 'waiting');
}

console.log('5. Finished assistant reply is idle, never waiting:');
{
  const f = tmpTranscript([
    { type: 'user', message: { role: 'user', content: 'hi' }, timestamp: '2026-05-16T20:00:00Z' },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'done' }] }, timestamp: '2026-05-16T20:00:10Z' },
  ]);
  const tail = transcriptTail(f);
  check('askMessage === null', tail && tail.askMessage === null);
  check('not waiting however long it sits', classify(tail, 1e9, 1e9) !== 'waiting');
}

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
