// Regression test for v0.2.5 auto-wake — the server recovering a stuck claude
// session on its own (Esc + 继续) instead of only painting a red dot nobody sees.
//
// Run: node test-autowake.mjs   (exit 0 = pass, 1 = fail)
import { planAutoWake, AUTOWAKE_MAX, AUTOWAKE_COOLDOWN_MS } from './src/autowake.mjs';
import { renderState } from './src/state-snapshot.mjs';

let failed = 0;
function check(name, cond) {
  if (cond) { console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name}`); failed++; }
}

const T0 = 1_000_000_000_000;          // an arbitrary fixed "now" base
const COOL = AUTOWAKE_COOLDOWN_MS;

console.log('1. A healthy (non-stuck) session is never nudged:');
{
  const p = planAutoWake({ count: 0, at: 0 }, { status: 'idle', progressTs: 0, now: T0 });
  check('no nudge when idle', p.nudge === false);
  check('not escalated', p.escalated === false);
  const r = planAutoWake({ count: 0, at: 0 }, { status: 'running', progressTs: 0, now: T0 });
  check('no nudge when running', r.nudge === false);
}

console.log('2. First time stuck -> nudge, counter 1:');
{
  const p = planAutoWake({ count: 0, at: 0 }, { status: 'stuck', progressTs: 0, now: T0 });
  check('nudge fired', p.nudge === true);
  check('count incremented to 1', p.count === 1);
  check('nudge timestamp recorded', p.at === T0);
  check('not escalated', p.escalated === false);
}

console.log('3. Still stuck inside the cooldown -> no second nudge yet:');
{
  const p = planAutoWake({ count: 1, at: T0 }, { status: 'stuck', progressTs: 0, now: T0 + COOL - 1 });
  check('no nudge during cooldown', p.nudge === false);
  check('count unchanged', p.count === 1);
}

console.log('4. Still stuck past the cooldown, no progress -> next nudge:');
{
  const p = planAutoWake({ count: 1, at: T0 }, { status: 'stuck', progressTs: 0, now: T0 + COOL + 1 });
  check('nudge fired after cooldown', p.nudge === true);
  check('count incremented to 2', p.count === 2);
}

console.log('5. AUTOWAKE_MAX nudges with no progress -> escalate, stop nudging:');
{
  const p = planAutoWake({ count: AUTOWAKE_MAX, at: T0 }, { status: 'stuck', progressTs: 0, now: T0 + 10 * COOL });
  check('escalated', p.escalated === true);
  check('no further nudge once escalated', p.nudge === false);
  check('count held at AUTOWAKE_MAX', p.count === AUTOWAKE_MAX);
}

console.log('6. A nudge that produced real output (assistant turn after it) resets the counter:');
{
  const p = planAutoWake({ count: 2, at: T0 }, { status: 'idle', progressTs: T0 + 5000, now: T0 + 6000 });
  check('counter reset to 0 on real progress', p.count === 0);
  check('no nudge (session is healthy again)', p.nudge === false);
}

console.log('7. After a reset, an independent later hang gets a fresh budget:');
{
  // count already reset to 0 in step 6; a new hang 5 min later.
  const p = planAutoWake({ count: 0, at: T0 }, { status: 'stuck', progressTs: T0 + 5000, now: T0 + 5 * 60_000 });
  check('fresh hang nudged again', p.nudge === true);
  check('count starts over at 1', p.count === 1);
}

console.log('8. An escalated session that somehow makes progress un-escalates:');
{
  const p = planAutoWake({ count: AUTOWAKE_MAX, at: T0 }, { status: 'stuck', progressTs: T0 + 5000, now: T0 + 10 * COOL });
  check('progress cleared the counter', p.count === 1);   // reset to 0, then this hang nudges -> 1
  check('nudged again, not escalated', p.nudge === true && p.escalated === false);
}

console.log('9. Snapshot status line reflects the auto-wake state honestly:');
{
  const s = { id: 'abcd1234', cwd: 'H:\\demo', owner: 'Xinchen', startedAt: T0, transcriptPath: 'x.jsonl' };
  const fresh = renderState(s, { status: 'stuck', stuckMinutes: 9 }, []);
  check('fresh stuck mentions auto-wake will nudge', fresh.includes('auto-wake will nudge'));

  const woke = renderState(s, { status: 'stuck', stuckMinutes: 12, autoWake: { count: 2, max: 3, escalated: false } }, []);
  check('mid-recovery line shows the nudge count', woke.includes('auto-woke 2'));

  const gaveUp = renderState(s, { status: 'stuck', stuckMinutes: 28, autoWake: { count: 3, max: 3, escalated: true } }, []);
  check('escalated line says auto-wake gave up', gaveUp.includes('auto-wake gave up'));
  check('escalated line points the user at claude --resume', gaveUp.includes('claude --resume'));
}

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
