// Unit test for src/notify.mjs — the pure anomaly-push decision logic (v0.6.0).
// Simulates a session's lifecycle through the heartbeat by threading the returned `next`
// state back in as `prev` on the following beat, exactly as server.mjs does.
//
// Run: node test-notify.mjs
import { planAnomalyPush } from './src/notify.mjs';

let passed = 0, failed = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { passed++; console.log('  ✓', name); }
  else { failed++; console.log('  ✗', name, '\n      got ', JSON.stringify(got), '\n      want', JSON.stringify(want)); }
}

console.log('Test 1: a healthy (non-stuck) session never pushes and stays cleared');
{
  eq('idle → no push, cleared',    planAnomalyPush(null, { status: 'idle', escalated: false }),    { push: false, kind: null, next: null });
  eq('running → no push, cleared', planAnomalyPush(null, { status: 'running', escalated: false }), { push: false, kind: null, next: null });
  eq('waiting → no push, cleared', planAnomalyPush(null, { status: 'waiting', escalated: false }), { push: false, kind: null, next: null });
}

console.log('\nTest 2: first stuck beat pushes "stuck" exactly once');
{
  let prev = null;
  let p = planAnomalyPush(prev, { status: 'stuck', escalated: false });
  eq('beat 1: push stuck', p, { push: true, kind: 'stuck', next: 'stuck' });
  prev = p.next;
  p = planAnomalyPush(prev, { status: 'stuck', escalated: false });
  eq('beat 2: still stuck, silent', p, { push: false, kind: null, next: 'stuck' });
  prev = p.next;
  p = planAnomalyPush(prev, { status: 'stuck', escalated: false });
  eq('beat 3: still stuck, silent', p, { push: false, kind: null, next: 'stuck' });
}

console.log('\nTest 3: escalation pushes once after a stuck episode');
{
  let prev = 'stuck';   // already pushed the gone-quiet card
  let p = planAnomalyPush(prev, { status: 'stuck', escalated: true });
  eq('escalated: push escalated', p, { push: true, kind: 'escalated', next: 'escalated' });
  prev = p.next;
  p = planAnomalyPush(prev, { status: 'stuck', escalated: true });
  eq('still escalated: silent', p, { push: false, kind: null, next: 'escalated' });
}

console.log('\nTest 4: escalation that arrives without a prior "stuck" beat still pushes once');
{
  // e.g. the session was already past the retry limit the very first heartbeat we saw it stuck
  let p = planAnomalyPush(null, { status: 'stuck', escalated: true });
  eq('cold escalated: push escalated', p, { push: true, kind: 'escalated', next: 'escalated' });
}

console.log('\nTest 5: recovery clears state; a relapse pushes "stuck" again');
{
  let prev = 'escalated';
  let p = planAnomalyPush(prev, { status: 'running', escalated: false });   // auto-wake revived it
  eq('recovered → cleared', p, { push: false, kind: null, next: null });
  prev = p.next;   // null
  p = planAnomalyPush(prev, { status: 'stuck', escalated: false });          // hung again later
  eq('relapse → push stuck again', p, { push: true, kind: 'stuck', next: 'stuck' });
}

console.log('\nTest 6: stuck never downgrades an already-escalated state');
{
  // Defensive: if escalated flips back to false while still stuck, don't re-push 'stuck'.
  let p = planAnomalyPush('escalated', { status: 'stuck', escalated: false });
  eq('escalated + plain-stuck beat: silent, stays escalated', p, { push: false, kind: null, next: 'escalated' });
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
