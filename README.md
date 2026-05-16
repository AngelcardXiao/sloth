# Sloth

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](./LICENSE)

**Drive Claude Code from your phone.** Your computer does the work; the phone is
just the window into it.

Sloth turns any phone browser into a frontend for the `claude` CLI running on
your own machine. Start a task, watch it work, answer its questions, send a new
instruction, preview whatever it produces — from bed, a café, a commute, a
waiting room. Anywhere that isn't your desk.

## Why

Real work shouldn't require ten hours in a desk chair. AI coding agents now run
for long stretches on their own — the human's job is mostly to *steer*: answer a
question, approve a step, change direction, drop in an idea. That doesn't need a
keyboard and a chair. It needs a glance and a sentence.

So Sloth keeps your powerful machine at home running the agents and turns your
phone into a thin, always-with-you window into them. It's built by someone who'd
rather think lying down than ache at a desk — and who's convinced that's a
perfectly good way to build real things.

## How it works

One small Node process, no framework:

- It spawns `claude` inside a PTY and writes your phone's input to its stdin.
- It tails Claude Code's JSONL transcripts and serves the recent turns to a
  static phone web UI that polls for updates.
- It watches each session's working directory and surfaces new artifacts —
  `.html`, images, video, audio — as inline previews on the phone.

Display reads the structured transcript, not the terminal screen, so it doesn't
break when the CLI's UI changes. See [`DESIGN.md`](./DESIGN.md) for the rationale.

The phone UI is English by default, with an optional Chinese toggle.

## Requirements

- **Node.js 18+**.
- A C/C++ toolchain — `node-pty` is a native addon that compiles on `npm install`:
  - Windows: Visual Studio Build Tools (C++ workload) + Python 3.
  - macOS: `xcode-select --install`.
  - Linux: `build-essential` + `python3`.
- **Claude Code** installed and on `PATH` (`npm i -g @anthropic-ai/claude-code`).
  Sloth drives that CLI; it does not bundle it.

## Run

```bash
git clone <this-repo>
cd sloth
npm install
npm start            # -> http://localhost:7878  and  http://<your-LAN-ip>:7878
```

Open the LAN URL on your phone (same Wi-Fi). To reach it from elsewhere, point a
tunnel (e.g. `cloudflared`) at `localhost:7878` — read the security note first.

### Config

- `PORT` — HTTP port (default `7878`).
- `LIEDOWN_DEFAULT_CWD` — fallback working directory for new sessions.
- `CLAUDE_BIN` — path to the `claude` executable (default: `claude`, resolved from `PATH`).

## Optional: the "waiting" hook

`hooks/liedown-status.mjs` is a Claude Code hook. Register it for
`Notification` / `Stop` / `SubagentStop` / `UserPromptSubmit` in your
`~/.claude/settings.json` and it writes per-session state so the phone can tell
"blocked, needs me" apart from "just idle". Without it, the server falls back to
a PTY heuristic.

## Security — read this before exposing it

**The server has no authentication.** Anyone who can reach the port can spawn
`claude` processes on the host and read files from active sessions. That's fine
on a trusted LAN. If you put a tunnel in front of it, put authentication in front
of the tunnel (Cloudflare Access, a basic-auth proxy, etc.). Do not expose it raw
to the internet.

## Status

A personal project — early and rough. It works; it isn't polished. Issues and
patches are welcome.

## License

The code is licensed under the [GNU AGPL v3.0 or later](./LICENSE). You can use,
modify, and self-host it freely. If you run a modified version as a network
service, AGPL §13 requires you to offer your modified source to its users.

> *"Sloth Mode" is a separate creative IP by the author and is not part of this
> license grant. This repository is `sloth`, the open-source tool.*
