# Changelog

All notable changes to Lie-Down Work Mode. Version = `package.json` `version`.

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
