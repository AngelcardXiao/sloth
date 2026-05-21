// Pure decision logic for v0.6.0 anomaly push — when to fire a lock-screen notification
// for a session that has gone stuck. Kept side-effect-free (no sendNotification, no I/O)
// so it can be unit-tested without a PTY or a push service, exactly like planAutoWake().
// server.mjs holds the per-session state and performs the actual sendNotification.
//
// Per-session push state (the value server.mjs persists between heartbeats):
//   null         — not in a stuck episode (cleared / never started)
//   'stuck'      — already pushed the "gone quiet" card
//   'escalated'  — already pushed the "auto-wake gave up" card
//
// Escalation is one-way within an episode: stuck → escalated. Recovery (status leaving
// 'stuck') clears state to null, so a later relapse starts a fresh episode and pushes again.

// → { push, kind, next }
//   push : boolean — fire a notification this beat?
//   kind : 'stuck' | 'escalated' | null — which card (null when push is false)
//   next : the push-state to store for this session ('stuck' | 'escalated' | null)
export function planAnomalyPush(prev, { status, escalated }) {
  if (status !== 'stuck') return { push: false, kind: null, next: null };
  if (escalated) {
    if (prev === 'escalated') return { push: false, kind: null, next: 'escalated' };
    return { push: true, kind: 'escalated', next: 'escalated' };
  }
  // plain stuck: push once per episode, never downgrade an already-escalated state
  if (prev) return { push: false, kind: null, next: prev };
  return { push: true, kind: 'stuck', next: 'stuck' };
}
