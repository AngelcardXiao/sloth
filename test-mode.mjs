// test-mode.mjs — live end-to-end check of the 手动/半自动/全自动 mode switch (v0.4.0).
// Spawns a real `claude` session, drives one turn, switches the approval mode (which
// respawns `claude --resume` under the new --permission-mode), and verifies the
// conversation survived: still alive, mode applied, claude still answers.
// Run from the project root (a dir claude already trusts): node test-mode.mjs
import { newSession, dropSession, MODES } from './src/sessions.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Wait until claude has produced output AND gone quiet — i.e. settled on a prompt/reply.
async function settle(s, label, maxMs = 70000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    if (!s.alive) throw new Error(label + ': session exited (code ' + s.exitCode + ')');
    if (s.screenRev > 0 && Date.now() - s.lastOutputAt > 3000) return;
    await sleep(500);
  }
  throw new Error(label + ': timed out waiting to settle');
}

console.log('test-mode: live mode-switch end-to-end\n');
const s = newSession(process.cwd(), 'test');
try {
  ok(MODES.length === 3, 'MODES has three tiers');
  ok(s.mode === 'default', 'a new session boots in default (手动)');

  await settle(s, 'initial boot');
  console.log('  · claude booted');

  s.send('Reply with exactly: PING1');
  await sleep(2500);
  await settle(s, 'first turn');
  let rev = s.screenRev;

  // 手动 → 半自动
  let r = s.setMode('acceptEdits');
  ok(r.ok && r.mode === 'acceptEdits', 'setMode(acceptEdits) accepted');
  ok(s.mode === 'acceptEdits', 'mode is now acceptEdits (半自动)');
  ok(s.alive, 'session still alive across the respawn');
  await settle(s, 'resume after acceptEdits');
  ok(s.screenRev > rev, 'the respawned PTY produced output (claude reloaded)');

  // claude still answers after the respawn → the resumed conversation is functional
  rev = s.screenRev;
  s.send('Reply with exactly: PING2');
  await sleep(2500);
  await settle(s, 'turn after the switch');
  ok(s.screenRev > rev, 'claude answers again after the switch');

  // 半自动 → 全自动
  r = s.setMode('bypassPermissions');
  ok(r.ok && s.mode === 'bypassPermissions', 'setMode(bypassPermissions) → 全自动');
  ok(s.alive, 'session alive after the second switch');

  // guards
  ok(!s.setMode('nonsense').ok, 'an unknown mode is rejected');
  ok(s.setMode('bypassPermissions').ok, 'switching to the current mode is a no-op ok');
} finally {
  dropSession(s.id);
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
