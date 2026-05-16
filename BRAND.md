# Sloth Mode — Brand & IP Policy

> **Open-source the tool, not the identity.**
> **Code can be forked. The Sloth Mode IP cannot.**

> **TL;DR** — The code in this repo is **AGPL-3.0-or-later**. The brand, mascot,
> visual identity, world-building, and all related IP are **NOT** open and are
> reserved by the author. Two separate licenses. Don't confuse them.

This is the **Open Source Code + Closed Brand/IP** model. Same pattern used by
Mozilla (Firefox code is open, "Firefox" name + fox logo are closed), WordPress
(GPLv2 code, "WordPress" name + logo are Automattic-owned), Red Hat (Linux is
open, "Red Hat" trademark is closed), Hashicorp pre-BSL Terraform, and many
others. The code license gives you the right to use the *software*; it does
**not** grant you any right to the *brand*.

---

## 1. What's open (covered by [`LICENSE`](./LICENSE), AGPL-3.0-or-later)

- All source code in this repository: `.mjs`, `.js`, `.ts`, `.html`, `.css`,
  `.ps1`, configuration files, build scripts.
- Code comments, code-level documentation, function/variable/class names.
- The technical architecture (HTTP API + PTY + transcript tail + artifact watch).

You may freely:

- Use the software for any purpose, including commercial use.
- Modify it.
- Self-host it on your own infrastructure.
- Redistribute the source under the same AGPL terms.
- Run a modified version as a network service — **provided** you make the
  source of your modifications available to its users under AGPL (this is the
  AGPL § 13 "network use" clause).

## 2. What's closed (NOT covered by [`LICENSE`](./LICENSE))

The following are the property of the author and are **explicitly excluded**
from the open-source license. You have no right to use, copy, distribute,
modify, sublicense, or commercialize any of them:

### 2.1 Names & wordmarks
- **"Sloth Mode"** (the brand name, in English or any translation/transliteration)
- **"躺着写程序"** as a brand slogan
- **"Not lazy. Just automated."** as a brand slogan
- **"Lazy body. Builder mind."** as a brand slogan
- Any wordmark, logotype, or stylized rendering of the above

### 2.2 Mascot character & likeness
- The **Sloth Mode sloth mascot**: chubby designer-toy sloth, matte vinyl, milk-coffee
  brown body, cream face/belly, sleepy dark eye-mask, half-lidded lazy confident eyes,
  curved sloth claws, oversized hoodie, **futuristic AI smart sunglasses with glowing
  pixel "AI" on lenses**.
- The mascot's poses, expressions, costume variants, the 8 "Mode" series
  (Night Coder / Commander / Debug Zzz / Receipt Mode / Vacation Mode / Boss Mode /
  Chill Compile / Blank Mode), and any future Mode extensions.
- The mascot's stylized claws, AI sunglasses design, hoodie design, beanbag design,
  and any other distinctive design element of the mascot.
- Any rendering, photograph, sculpt, 3D model, NFT, sticker, emoji, plush,
  blind-box figure, or other physical or digital embodiment of the mascot.

### 2.3 Visual identity & world-building
- The Sloth Mode color system (milk-coffee brown body + cream + neon green AI
  accents + warm beige brown palette) **as applied to the brand**.
- The "cozy cyber studio lighting" / "AI agents auto-completing tasks" / "AUTO
  COMPLETE + Receipt" visual world.
- Poster compositions, brand boards, marketing artwork.
- All brand prompts and prompt templates (maintained in the author's private IP
  archive, not distributed with this public repo).

### 2.4 Brand definition
- The canonical brand positioning sentence:
  > "Sloth Mode 是一个「躺着创造」的 AI 原生潮玩 IP：身体慵懒，AI agents 自动执行，
  > 创作者只负责灵魂、意图、审计和判断。"

  and any translations thereof, as a brand identity.

## 3. What you CAN do with a fork

You can absolutely fork the code under AGPL. When you do:

- ✅ You **must** rename your fork. Use anything but "Sloth Mode" or anything
  confusingly similar. Generic descriptions of the technical capability are
  fine ("phone Claude Code frontend", "lying-down dev tool", "mobile session
  controller", etc.).
- ✅ You **must** remove or replace the mascot character, slogans, brand
  prompts, and any reference to Sloth Mode identity from your distribution's
  user-visible surfaces (UI title, splash screens, marketing pages, app icons,
  store listings).
- ✅ You **may** keep historical internal references (CSS class `liedown-pulse`,
  localStorage keys `liedown.*`, source-code comments referencing prior names,
  the project directory codename `Lie-Down Work Mode`). These are technical
  artifacts, not brand uses.
- ✅ You **may** state factually that your fork is "based on Sloth Mode" or
  "derived from Sloth Mode" in attribution/credits/README, as long as you do
  not use the name as **your** product identifier and do not imply endorsement.

What you **cannot** do (even with a perfectly AGPL-compliant code fork):

- ❌ Distribute or sell merchandise (plush, stickers, blind boxes, figurines,
  prints, apparel) bearing the Sloth Mode mascot or name.
- ❌ Use the Sloth Mode mascot or name in your fork's UI, app store listing,
  marketing, social-media handles, or product identity.
- ❌ Train, fine-tune, or distribute an AI model whose outputs reproduce the
  Sloth Mode mascot character.
- ❌ Register domains, trademarks, or social handles containing "Sloth Mode"
  in any market segment overlapping designer-toy IPs, developer tools, or
  AI-agent products.
- ❌ Create derivative mascots that retain the distinctive combination of:
  matte-vinyl sloth + AI smart sunglasses + half-lidded lazy expression +
  lying pose + surrounding AI agents.

## 4. Why this split exists

The code is a means to an end. **The IP is the asset.** The mascot is the
author's self-portrait as a creator in the AI era — lying body, builder mind,
agents executing while the human owns soul · intent · audit · judgment. It is
non-licensable for the same reason your face is non-licensable: it isn't a
product, it's an identity.

Code openness gives developers the ability to self-host and contribute. Brand
closedness keeps the IP coherent — one mascot, one canon, one creator.

## 5. Want to do something the policy doesn't cover?

Open an issue or contact the author. Examples of things that are negotiable:

- Commercial use of the mascot in a product (licensing fee + brand-compliance review).
- Collaboration / co-branded merch.
- Translation of brand assets into a specific market.
- Brand-compliant fan art (probably fine for non-commercial use, but ask first).

Examples that are not negotiable:

- "Can I use Sloth Mode as the name of my competing SaaS?" — No.
- "Can I print my own Sloth Mode plush?" — No.

## 6. Updates to this policy

This policy may evolve. The version effective at the time you encountered the
project is the one that applies to your prior use of brand assets up to that
point. For ongoing use, refresh against the current `BRAND.md` in `main`.

---

*Last updated: 2026-05-13. Effective date: project-start.*
