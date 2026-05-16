# Sloth — Design Notes

Why the tool is built the way it is. Kept short on purpose — the code is the detail.

## The problem

Reviewing and steering long-running AI coding agents shouldn't require sitting at
a desk for hours. The bottleneck isn't typing or reading — it's two other things:

- **Orchestration visibility.** With several agent sessions running at once,
  there's no single view of which is running, which is done, and which is
  blocked waiting on a decision.
- **Posture.** Most useful output is visual — web pages, mockups, design work —
  and has to be *rendered* to be reviewed, not read back as a text log.

So the goal is the whole interaction loop on a phone: see what each session is
doing, send it instructions, and render whatever it produces — from anywhere
that isn't a desk.

"Lying down" (or on the move) is treated as a *rich* mode, not a degraded one: a
modern phone with a browser is a capable workstation. The real constraints are
**posture** and **a single device** — not screen size. So the UI is a full
multi-panel view, not a stripped-down one.

## Architecture decisions

**Display reads transcripts, not the screen.** Claude Code writes each session to
a structured, append-only JSONL transcript. The server tails that file and the
phone renders the recent turns. Reading the documented transcript format is far
less fragile than reverse-engineering terminal output, which changes whenever the
CLI's UI changes.

**Control writes to the PTY.** The server spawns `claude` inside a PTY (Windows
ConPTY via `node-pty`) and writes the phone's input to its stdin. Tradeoff: only
sessions started *through* the tool are controllable — externally started
`claude` processes are visible (via their transcript) but not steerable.

**"Waiting for you" comes from a hook.** A Claude Code `Notification` hook writes
a per-session state file when a session needs permission or input. This is more
reliable than parsing PTY output for prompt patterns.

**Artifacts surface automatically.** The server watches each session's working
directory; new previewable files (`.html`, images, video, audio) and local
`localhost:` URLs appear on the phone as inline preview chips.

**Summaries are a side call.** A "summarize" action runs a cheap, separate LLM
call over the recent transcript. It never injects a meta-prompt into the session
itself, so it doesn't pollute the actual work.

## Constraints

- **$0 to run.** One local Node process, no new services. For off-LAN access,
  point your own tunnel at the port.
- **A web page, not an app.** Nothing to install on the phone.
- **No built-in auth.** Fine on a trusted LAN; put authentication in front before
  exposing it to the internet.

## Stages

0. **Single session** — spawn `claude`, see it on the phone, send input. (LAN.)
1. **Artifact preview** — render `.html` / images / local URLs on the phone.
2. **Multi-session** — a session list with idle / running / waiting / exited status.
3. **Polish** — richer input, shortcuts, notifications.
