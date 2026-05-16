# Sloth Mode

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](./LICENSE)
[![Trademark: USPTO 99821625](https://img.shields.io/badge/USPTO-99821625-orange.svg)](./TRADEMARKS.md)

> **`Sloth Mode = Open-source automation tool + closed-source identity.`**
>
> **Positioning** | An AI-native "lying-down creation" brand/IP + an open-source developer-automation tool.
> **定位** | AI 原生「躺着创造」品牌/IP + 开源开发者自动化工具。

> **Sloth Mode 是一个「躺着创造」的 AI 原生潮玩 IP：身体慵懒，AI agents 自动执行，
> 创作者只负责灵魂、意图、审计和判断。**
>
> *An AI-native designer-toy IP for "lying-down creation": lazy body, auto-running agents,
> creator owns soul · intent · audit · judgment.*

**Not lazy. Just automated.** · **Lazy body. Builder mind.** · 躺着写程序，让 AI 把工作自动完成。

---

This repo is the **software half** of that IP. Phone as a Claude Code frontend — review
and steer N `claude` sessions from your phone, lying down (or from a café / car / waiting
room — anywhere away from the desk). One tiny Node process: a no-framework HTTP API that
spawns `claude` in a ConPTY/PTY, plus a static phone UI that polls it. Your home PC does
the heavy lifting; the phone is just the portal.

> Project directory is still `Lie-Down Work Mode/` (internal codename). Public brand: **Sloth Mode**.
> Brand IP (mascot, slogans, design prompts, 8 mode variants, visual assets) is **closed
> and lives in a private archive maintained by the author**. See [`BRAND.md`](./BRAND.md)
> for what's licensed (code) vs reserved (brand/IP).

> Status: personal tool, stage 0. Works on the author's Windows box; the steps below are
> what someone else needs to run it. See `DESIGN.md` for the design rationale and stages.

## Requirements

- **Node.js 18+** (author runs Node 22).
- A C/C++ toolchain — `node-pty` is a native addon and compiles on `npm install`:
  - Windows: Visual Studio Build Tools (C++ workload) + Python 3.
  - macOS: `xcode-select --install`.
  - Linux: `build-essential` + `python3`.
- **Claude Code** installed and on `PATH` (`claude` / `claude.exe`). Get it from Anthropic
  (`npm i -g @anthropic-ai/claude-code`). This project does *not* bundle it.

## Run

```bash
git clone <this-repo>
cd "Lie-Down Work Mode"
npm install
npm start            # -> http://localhost:7878  and  http://<your-LAN-ip>:7878
```

Open the LAN URL on your phone (same Wi-Fi). To reach it off-Wi-Fi the author points a
`cloudflared` tunnel at `localhost:7878` — bring your own tunnel; nothing tunnel-specific
is in this repo.

### Config

- `PORT` — HTTP port (default `7878`).
- `LIEDOWN_DEFAULT_CWD` — fallback working dir for new sessions (default: process cwd).

## Optional: the "waiting" hook

`hooks/liedown-status.mjs` is a Claude Code hook (register it for
`Notification` / `Stop` / `SubagentStop` / `UserPromptSubmit` in your `~/.claude/settings.json`).
It writes per-session state files so the phone can tell "blocked on me" from "just idle".
Without it, the server falls back to a PTY heuristic.

**Heads-up:** several files contain the author's hardcoded paths and will need editing on
another machine:
- `hooks/liedown-status.mjs` — writes to `H:\.liedown\sessions\`.
- `restart-server.ps1` — hardcoded `node.exe` path and project root (Windows-only helper).
- `spike-pty.mjs` — hardcoded path to `claude.exe` (it's a throwaway spike, ignore it).

## Security — read this before exposing it

**The server has no authentication.** Anyone who can reach the port can spawn `claude`
processes on the host and read files that are currently detected artifacts of a live
session. That's fine on a trusted LAN; if you put a tunnel in front of it, put auth in
front of the tunnel (Cloudflare Access, basic-auth proxy, etc.). Do not expose it raw to
the internet.

## License — Code vs Brand (read both, they're separate)

> **Open-source the tool, not the identity.**
> **Code can be forked. The Sloth Mode IP cannot.**

This project uses an **Open Source Code + Closed Brand/IP** model. Two licenses, two
asset classes — don't conflate them.

### Code: [GNU AGPL v3.0 or later](./LICENSE)

You can use, modify, and self-host the code freely. If you run a **modified version as
a network service** (SaaS, hosted product, etc.), you must offer the source of your
modifications to its users under the same license (AGPL § 13). Want to use the code in
a closed-source / commercial product? Open an issue to discuss a commercial code license.

### Brand / Mascot / Visual Identity: **NOT** open source

The name **"Sloth Mode"**, the sloth mascot character (matte vinyl + AI smart sunglasses +
half-lidded + lying-pose), the 8 mode variants, the slogans, the visual identity, the
prompt system, 3D models, and all brand/merchandise designs are **proprietary IP owned
by Xin Chen**. They are **excluded** from the AGPL grant. Forking the code is fine;
forking the brand is not.

Three files spell this out for different audiences:

| File | For |
| --- | --- |
| [`TRADEMARKS.md`](./TRADEMARKS.md) | Formal trademark / brand-usage policy — permitted uses, prohibited uses, how to request permission |
| [`BRAND-ASSETS-LICENSE.md`](./BRAND-ASSETS-LICENSE.md) | Explicit "no license granted" file for license scanners |
| [`NOTICE`](./NOTICE) | Apache-style attribution + IP carve-out summary |
| [`BRAND.md`](./BRAND.md) | Friendly developer-facing explainer |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) | Contributor terms — code contributions grant no brand rights |

**TL;DR for forkers**: rename your fork, replace the mascot in any user-facing surface,
and you're fine on the brand side. AGPL § 13 still applies to the code.

> Same pattern as Mozilla (Firefox code open, "Firefox" name + fox logo closed),
> WordPress (GPLv2 code, "WordPress" name + logo Automattic-owned), Red Hat (Linux open,
> "Red Hat" trademark closed). Standard practice for projects where the IP is the asset
> and the code is the substrate.
