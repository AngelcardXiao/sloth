# Dev log — 2026-05-16 — "waiting on a question" no longer reads as grey idle

## Symptom

A phone screenshot: two tabs, `Lie-Down Work Mode` and `yoga-cardpunch`. The yoga
session was sitting on an `AskUserQuestion` — Claude had asked the user to pick a
direction and was blocked, suspended mid-turn, waiting. Its tab dot was plain grey.

Grey is the `idle` dot. So a session blocked on a question and a session genuinely
doing nothing looked identical. On the phone, that is the whole signal lost: you
cannot tell which tab wants you back.

## Root cause

The amber pulsing `waiting` dot already existed (`.tab.waiting` in `index.html`).
But `sessSummary()` could only reach `waiting` one way: `readWaitState()`, which
reads a status file written by a Claude Code **Notification hook**.

Two problems:
1. The Notification hook is not installed here (backlog item RC-2 — it needs the
   user to authorize editing `~/.claude/settings.json`).
2. Even installed, the Notification hook fires for *permission prompts* and idle
   notifications. `AskUserQuestion` is a **tool call**, not a permission prompt —
   the hook would most likely never fire for it at all.

So a session blocked on `AskUserQuestion` had no path to `waiting`. It fell through
to the PTY heuristic: no PTY output for 2.5s ⇒ `idle` ⇒ grey dot.

Worse, latent: a session correctly parked on a question is `incomplete` with a tool
mid-run. After `STUCK_MS` (8 min) of silence it would have decayed into a false
`stuck` (red) — a legitimate, indefinite wait misreported as a hang.

## Fix

The transcript already holds the truth. An unanswered `AskUserQuestion` is, at the
transcript tail, an `assistant` message whose content is a `tool_use` named
`AskUserQuestion`. Verified against the real yoga transcript: the input shape is
`{ questions: [ { question, header, options, multiSelect }, … ] }`. Once the user
answers, a `user` tool_result follows and the tail is no longer that tool_use.

- `transcript.mjs`: `BLOCKING_TOOLS = {AskUserQuestion, ExitPlanMode}` — tools whose
  semantics are "suspend the turn and wait for the human". `transcriptTail()` now
  returns `askMessage`: the first question string when the tail is an unanswered
  blocking tool, `''` when blocking with no question text, `null` otherwise.
- `server.mjs`: `sessSummary()` checks `tail.askMessage` right after the hook check
  and *before* the stuck check. Non-null ⇒ `waiting` (the amber dot), with the
  question as the banner message — and the early return short-circuits the stuck
  check, so a legitimate wait can never become a false `stuck`.

No Notification hook needed — this is read straight from the `.jsonl`, the same
structured source the rest of the phone UI already trusts.

## Verified

- `test-waiting-detection.mjs` — 5 cases, 12 checks: unanswered AskUserQuestion ⇒
  waiting (and still waiting after 40 min, not stuck); answered ⇒ not waiting;
  ExitPlanMode ⇒ waiting; a normal long-running tool ⇒ not waiting; a finished
  reply ⇒ idle.
- `test-stuck-detection.mjs` still fully passes — the `transcriptTail` contract was
  extended, not changed.
- Real data: `transcriptTail()` on the live yoga transcript (its question already
  answered by then) correctly returns `askMessage: null`.

## Not in scope

The dot only goes amber once Lie-Down's `/api/sessions` poll picks up the new status
— the phone still has to be open. Lock-screen push for "a tab needs you" is the next
piece, still unbuilt.
