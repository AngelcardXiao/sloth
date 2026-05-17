// Auto-wake — recover a stuck claude session without a human at the terminal.
//
// A 'stuck' session (see sessSummary in server.mjs) owes an assistant turn but has
// gone fully silent past STUCK_MS — almost always a Claude Code inference request
// that stalled with no client-side timeout. A person watching the TUI would press
// Esc and re-prompt. Nobody is watching here — the phone is face-down. So the server
// does it: Esc cancels the dead request, "继续" re-triggers inference.
//
// This module is the *decision*, kept pure so it can be tested without a PTY or a
// running server. server.mjs carries { count, at } on the Session across heartbeats
// and applies the verdict (sends the keys). See server.mjs autoWake() + heartbeat.

// Give up after this many nudges that produced no real progress, and escalate to the
// user instead of nudging forever — a session whose process crashed, whose network is
// down, or that is wedged below the TUI will never answer an Esc.
export const AUTOWAKE_MAX = 3;

// Minimum gap between nudges. Once "继续" lands, the transcript advances and the next
// 'stuck' cannot fire for another STUCK_MS anyway; this cooldown only bites the case
// where the nudge never landed (PTY wedged) and 'stuck' stays continuously true —
// without it the heartbeat would hammer Esc every STATE_SNAPSHOT_MS.
export const AUTOWAKE_COOLDOWN_MS = 2 * 60 * 1000;

// Decide whether a stuck session should be nudged on this heartbeat.
//
//   state — recovery counter carried on the Session: { count, at }
//           count = nudges since the session last made real progress
//           at    = timestamp (ms) of the last nudge
//   ctx   — { status, progressTs, now }
//           status     = the refined session status this heartbeat
//           progressTs = ts (ms) of the most recent assistant turn in the transcript
//           now        = Date.now()
//
// → { count, at, nudge, escalated }
//   nudge     — server should send Esc + 继续 now
//   escalated — auto-wake has given up; the user must step in
//
// A nudge counts as "worked" once claude produces an assistant turn dated after it
// (progressTs > at): real output, not the echoed keystrokes. That resets the counter,
// so a session that makes progress between independent hangs gets a fresh budget each
// time, while one that never answers a nudge climbs to AUTOWAKE_MAX and escalates.
export function planAutoWake(state, ctx) {
  let count = Number(state && state.count) || 0;
  let at = Number(state && state.at) || 0;

  if (count > 0 && Number(ctx.progressTs) > at) count = 0;   // last nudge produced real work

  let nudge = false;
  let escalated = false;
  if (ctx.status === 'stuck') {
    if (count >= AUTOWAKE_MAX) {
      escalated = true;                                      // out of budget — hand it to the user
    } else if (ctx.now - at > AUTOWAKE_COOLDOWN_MS) {
      nudge = true;
      count += 1;
      at = ctx.now;
    }
  }
  return { count, at, nudge, escalated };
}
