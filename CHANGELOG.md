# Changelog

All notable changes to Lie-Down Work Mode. Version = `package.json` `version`.

## 0.4.2 — 2026-05-19

### Changed — 顶部连接状态条 + 静默重试，少喊"断开"
- 老问题：手机锁屏几小时后回来，前一两次 `fetch('/api/sessions')` 没跑赢 Wi-Fi 恢复
  就抛错了，前端立刻把整页换成"连不上服务"。其实服务器一直在，再过 2 秒就好了。
- 现在前端追踪**连续失败次数**：1–2 次只把顶部 3px 状态条染琥珀（静默重试，#log 不动）；
  连续 ≥3 次才认定真断开，状态条变红 + 脉冲，弹回原来的 `err.noServer` 整页提示。
- 状态条 `#connbar` 默认透明 + click-through，**正常时完全不可见**（不占视觉资源、不
  跟 tab 的 running/exited 圆点撞色）；只有出事时才出现，整宽 3px 飘在顶端，整屏都看得到。
  此条可见时点一下 → toast "距上次连通 N 秒"。
- 早期版本曾用右上角的小圆点 `#conn`，但跟 tab 行同一水平线、又跟每个 tab 自己的状态
  圆点（`.tab .dot`）视觉撞了 —— 多开 session 时会被误认成"第三个孤儿 tab"。改顶部条
  解决。
- 监听浏览器自己的 `online`/`offline`：离线立刻状态条变红，回上线立刻触发一次 `refresh()`，
  不用等 2 秒下一个轮询节拍。
- 纯前端改动（`public/index.html`），服务器没动。

## 0.4.1 — 2026-05-17

### Changed — 键栏精简到 7 个按钮、不再横向滚
- 键栏按老板给的排版重排为：刷新 · 关闭 · 图片 · 屏幕 · 审批档(手动/半自动/全自动) · 中英 · 样式。
- 删掉 ⏎ Enter / ⎋ Esc / ⌃C 中断 / ▲ / ▼ 五个裸键 —— TUI 导航在 🖥 实时屏幕浮层里
  仍有 ▲▼⏎⎋，主键栏不再需要它们。
- `#keys` 从 `overflow-x:auto`（横向滚）改 `flex-wrap:wrap`，7 个键一屏看全、不用滑。

## 0.4.0 — 2026-05-17

### Added — approval-mode switch: 手动 / 半自动 / 全自动 from the phone
- v0.3.0 forced every session into `default` mode — every tool call became an approval
  card. Right for "review each step lying down", wrong when you trust a long task and
  just want it to run. The phone now picks the tier per session, and can change it live.
- The ⇧⇥ Mode key (which blind-cycled the TUI modes — you could not see which one you
  landed on) is replaced by a **three-state switch** in the keys bar showing the current
  session's mode. Tapping it cycles 手动 → 半自动 → 全自动. Each is a real Claude Code
  `--permission-mode`:
  - **🔒 手动 (`default`)** — every non-preauthorised tool draws a card. The v0.3.0
    remote-approval safety net, full strength.
  - **⚙️ 半自动 (`acceptEdits`)** — file edits auto-accepted; Bash and other tools still
    draw a card, so risky actions still surface.
  - **🚀 全自动 (`bypassPermissions`)** — nothing prompts; claude runs unattended. This
    deliberately turns the approval net OFF — the key is tinted amber as a standing signal.
- The switch is **live**. `--permission-mode` is a spawn-time flag, so a switch respawns
  `claude --resume <session id>` under the new mode: the conversation continues (transcript
  reused, context intact); only the live screen blinks for the moment claude takes to
  reload. To make `--resume` deterministic, every session now spawns with a self-assigned
  `--session-id` (a UUID we own) instead of letting claude pick one — no dependency on
  discovering the transcript file first.
- New `Session.setMode()` + `Session._spawn()` (a respawn-safe refactor: onData/onExit are
  guarded by `this.term !== term`, so a superseded PTY's trailing bytes / expected exit
  never corrupt the live session state). New `POST /api/sessions/:id/mode`; `summary()`
  carries `mode`. Regression test `test-mode.mjs` (11 checks) — a live end-to-end against
  real claude: spawn → switch tier → resume → claude still answers, across all three tiers.
  Detail in `docs/dev_log_2026-05-17_mode_switch.md`.

## 0.3.0 — 2026-05-17

### Added — remote permission approval: approve a tool call from the phone
- Two things together kept the phone from ever approving a high-risk action:
  1. **The session ran in `auto` permission mode.** The user's `~/.claude/settings.json`
     sets `permissions.defaultMode: "auto"`, so every spawned `claude` used Claude
     Code's built-in auto-mode classifier — it silently decides each tool call, and a
     blocked high-risk action just fails, reaching nobody. The controller now spawns
     with `--permission-mode default` (overriding the setting per-session, leaving the
     user's own config untouched). In `default` mode `claude` draws a TUI dialog for
     every tool it is not pre-authorised for.
  2. **That dialog lives only in the PTY byte stream** — never in the transcript
     `.jsonl`, which is all the phone was reading. So even the prompts that did appear
     reached nobody.
- Each session now mirrors its PTY into a **headless terminal** (`@xterm/headless`) —
  an authoritative copy of the live screen. `Session.permissionPrompt()` parses the
  permission dialog off that screen (`src/permission.mjs`, pure/tested): the tool name,
  the actual input/command, and the numbered options `claude` itself offered. The
  parser handles both dialog shapes — the `╭╮` box (Bash etc.) and the `──`/`╌╌` rule
  layout (Write/Edit, which shows a diff).
- `sessSummary()` surfaces a parsed prompt as `summ.permission`; the phone renders it
  as an **approve/deny card** in the waiting banner — big tap targets, the options
  shown verbatim. Tapping one POSTs `…/permission`, which arrows the live menu to that
  option and confirms. This check runs before the stuck check, so a session waiting on
  a prompt never decays into a false `stuck`.
- **Live-screen mirror** (the 🖥 key): a full-screen `xterm.js` view of the raw TUI,
  polled from the new `GET …/pty` endpoint. The card handles the common case; this is
  the fallback — see the real screen, drive it with the ▲▼⏎⎋ keys, for any prompt the
  parser does not recognise.
- Channel-disconnect is safe by construction: with no approval, the dialog simply
  waits — nothing executes, nothing hangs, the server does not crash. Auto-wake never
  fires on a permission prompt (its status is `waiting`, not `stuck`).
- Verified end-to-end against Claude Code 2.1.143: a real file-write request → the
  dialog parsed into a clean card → approve → the file was written.
- New deps: `@xterm/headless` + `@xterm/addon-serialize` (server), `@xterm/xterm`
  vendored into `public/vendor/` (client). Regression test `test-permission.mjs`
  (26 checks); `redeploy.cmd` for a one-double-click server restart. Detail in
  `docs/dev_log_2026-05-17_remote_approval.md`.
- Known boundary: the parser targets tool-permission prompts ("Do you want to…").
  Other menus — the first-run folder-trust dialog, plan-mode menus — are answered via
  the 🖥 live-screen mirror. Built-in "safe" commands (`echo`, `ls`, …) still run
  without a prompt even in `default` mode — by Claude Code's design, not a gap here.

## 0.2.5 — 2026-05-17

### Added — auto-wake: the server recovers a stuck session on its own
- v0.2.1–v0.2.4 made the server *detect* a stuck session well, but detection was the
  whole story: a hung session got a red dot and nothing else. If the phone is
  face-down — the normal case for lie-down work — a red dot reaches nobody. The
  session just sits dead. ("迭代很多次依然卡死，没有任何提示。")
- A `stuck` session is almost always a Claude Code inference request that stalled with
  no client-side timeout. A person at the terminal would press Esc and re-prompt;
  nobody is there. Now the server does it: on `stuck`, it sends `Esc` (cancels the
  dead request) then `继续` (re-triggers inference) — `autoWake()` in `server.mjs`.
- Capped recovery so an unrecoverable session escalates instead of looping forever:
  `planAutoWake()` (`src/autowake.mjs`, pure/tested) allows `AUTOWAKE_MAX` (3) nudges
  with a `AUTOWAKE_COOLDOWN_MS` (2 min) gap. A nudge "worked" once claude emits an
  assistant turn dated after it — that resets the counter, so progress between
  independent hangs always earns a fresh budget. Three nudges with no progress →
  `escalated`.
- The `.liedown-state` snapshot now tells the truth, not a black box: `⚠️ STUCK —
  auto-woke N×` while recovering, `🆘 STUCK — auto-wake gave up` once escalated.
- Regression test `test-autowake.mjs`; detail in
  `docs/dev_log_2026-05-17_autowake.md`.
- Known gap (next): when auto-wake *escalates*, the user still only learns of it by
  looking at the UI — no lock-screen push yet. That is the remaining half of "没有任何
  提示" and is tracked for v0.2.6.

## 0.2.4 — 2026-05-16

### Fixed — a session waiting on a question read as a grey "idle"
- A session parked on an unanswered `AskUserQuestion` (or `ExitPlanMode`) showed the
  plain grey `idle` dot — indistinguishable from a session genuinely doing nothing. On
  the phone that is the whole signal lost: you cannot tell which tab wants you back.
- The amber pulsing `waiting` dot already existed, but `sessSummary()` could only reach
  it via the Notification hook — which is not installed here, and never fires for a
  tool call anyway (`AskUserQuestion` is a tool, not a permission prompt).
- `transcriptTail()` now reports `askMessage`: non-null when the transcript tail is an
  unanswered user-blocking tool_use (`BLOCKING_TOOLS`). `sessSummary()` classifies such
  a session as `waiting` straight from the transcript — no hook needed — and carries the
  first question along as the banner message.
- This check runs *before* the stuck check, so a session legitimately parked on a
  question can sit silent indefinitely without decaying into a false `stuck` (red).
- Regression test `test-waiting-detection.mjs`; detail in
  `docs/dev_log_2026-05-16_askuserquestion_waiting.md`.

## 0.2.3 — 2026-05-16

### Changed — STATE.md is the *curated* project state; auto snapshots moved aside
- v0.2.2's auto snapshot wrote `<cwd>/STATE.md` every 20s. But STATE.md is far more
  valuable as the curated, agent-maintained "current state" doc — one-line status,
  what's in progress, next steps, what's pending deploy — overwritten deliberately at
  wrap-up. A 20s heartbeat would clobber that.
- The auto snapshot now writes `<cwd>/.liedown-state/session-<id>.md` instead: a
  per-session, gitignored hang/crash backstop. It only catches the gap between the
  curated STATE.md's deliberate updates — the mid-work hang STATE.md alone would miss.
- `STATE.md` is now reserved for the curated state, maintained per a read-first /
  overwrite-at-wrap-up discipline (this repo keeps one locally; it is gitignored).

## 0.2.2 — 2026-05-16

### Added — STATE.md session snapshots (crash / hang recovery)
- The server now writes a live `STATE.md` into each tracked session's working dir
  every ~20s: current status, last activity, the recent conversation turns, and the
  one command to resume the whole thing (`claude --resume` + the transcript path).
- It is written by the *server* process, not the session — so when a `claude` session
  hangs (frozen mid-inference, the 2026-05-16 incident), the snapshot still lands. A
  Stop / SessionEnd hook cannot do this: a hung session never cleanly "stops", so the
  hook never fires. The server is a separate watchdog process and keeps writing.
- Inspired by claude-mem, but server-side and dependency-free — plain markdown, no
  SQLite, no vector DB, no background worker. Pairs with the auto-memory `MEMORY.md`
  (durable facts); `STATE.md` is the *in-progress working state*.
- New `src/state-snapshot.mjs` (pure `renderState` + `writeSessionState`); regression
  test `test-state-snapshot.mjs`.

## 0.2.1 — 2026-05-16

### Fixed — hung sessions stuck on "idle" forever
- A genuinely hung `claude` (frozen in its own inference turn after a tool returned)
  was never flagged: the dual-signal `Math.min` gate let idle TUI repaints on the
  PTY keep `lastOutputAt` fresh, vetoing the transcript's correct 40-min silence.
  The phone showed `idle` for 25+ minutes with no reply.
- `transcriptTail()` now returns `toolRunning` (tail is an assistant tool_use whose
  result has not come back). The stuck gate trusts the PTY signal **only while a
  tool is genuinely running**; when claude owes its own reasoning turn, transcript
  silence alone decides. Long tool runs keep their dual-signal guard, so this does
  not reintroduce the 0.2.0 false positives.
- Root-cause detail: `docs/dev_log_2026-05-16_stuck_pty_veto_fix.md`.

## 0.2.0 — 2026-05-16

### Added — Multi-user "soul homes"
- Each family member / friend picks a name on the phone → their own private soul
  home (`.liedown-souls/<name>/`): own sessions, own memory, own `CLAUDE.md`. Every
  soul home `@import`s the one frozen, shared base soul kernel.
- New "Who's on this phone?" entry screen; `liedown_user` cookie; `GET/POST
  /api/whoami`. Sessions, generic-task workspaces, and file artifacts are now
  owner-scoped — a phone only ever sees its own user's work.
- Generic-task workspaces moved from `.liedown-work/<id>/` to
  `<soul home>/work/<id>/`, so Claude Code picks up the user's soul-home `CLAUDE.md`.

### Fixed — "session stuck" false positives
- Stuck threshold raised 90s → 8 min. The old 90s sat *below* a normal inference
  (measured transcript gaps reach ~130s), so the red banner fired during honest work.
- Dual-signal gate via new `transcriptTail()`: a session counts as stuck only when
  silent on **both** the transcript and the PTY while still owing a reply.
- Banner reworded from a verdict ("this session is stuck") to a statement the user
  can verify ("gone quiet for N min — may be deep in a long task, or may have hung").
- Root-cause detail: `docs/dev_log_2026-05-16_stuck_false_positive_fix.md`.

### Added — Desktop Enter-to-send
- On a computer Enter sends and Shift+Enter adds a newline; phones keep the textarea
  default (Enter = newline, tap Send). IME composition is guarded so committing a
  Chinese candidate with Enter never fires a send.

## 0.1.0 — 2026-05-13

- Initial release: phone-as-Claude-Code frontend, generic ("one chat → any task")
  sessions, video template library, English-primary bilingual UI, AGPL-3.0-or-later.
