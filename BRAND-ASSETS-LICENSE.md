# Brand Assets — License Status: **NO LICENSE GRANTED**

> This file exists so that license scanners and human readers do not infer that
> the brand assets are open-licensed by virtue of being in an open-source code
> repository. **They are not.**

---

## Status

**All Sloth Mode brand assets are proprietary IP owned by Xin Chen.**
**No license is granted, expressly or by implication, to any user of this code.**

## What "brand assets" means here

Brand assets include, without limitation:

- The name **"Sloth Mode"** (in English and all transliterations)
- The Sloth Mode sloth mascot character and all its variants
- The mascot's distinctive features: AI smart sunglasses, half-lidded
  expression, lying pose, sloth claws, AI-agent surroundings
- The 8 Mode series (Night Coder, Commander, Debug Zzz, Receipt Mode,
  Vacation Mode, Boss Mode, Chill Compile, Blank Mode)
- All slogans ("Not lazy. Just automated.", "Lazy body. Builder mind.",
  "躺着写程序，让 AI 把工作自动完成。")
- The canonical brand-definition sentence
- Logos, wordmarks, and stylized renderings
- The visual identity (color system, lighting aesthetic, world-building)
- Posters, brand boards, marketing artwork
- Prompt systems and prompt templates used to generate brand artwork
- 3D models, plush designs, blind-box figures, merchandise designs
- Avatars, social-media profile images, sticker packs

For the authoritative list and rules, see [`TRADEMARKS.md`](./TRADEMARKS.md).

## Why a separate file

Standard tooling (license scanners like `licensee`, GitHub's license detection,
SPDX scanners, FOSSA, ScanCode) typically reads `LICENSE`, `LICENSE.md`,
`COPYING`, `NOTICE`. Without an explicit statement, a scanner that finds AGPL
in `LICENSE` may incorrectly infer that **everything** in the repo is under
AGPL — including any image files, design documents, or brand prompts.

This file is the **explicit negative statement**: those assets are **excluded**
from AGPL coverage. Same pattern used by Mozilla
([brand assets at mozilla.design](https://mozilla.design/firefox/logos-usage/)),
WordPress (`wordpress.org/about/logos/`), and Red Hat
([trademark guidelines](https://www.redhat.com/en/about/brand/standards)).

## What this means in practice

You **may not**:

- Copy, redistribute, modify, sublicense, or commercialize any brand asset
- Train AI models on brand assets
- Use brand assets in your own product's UI, marketing, or merchandise
- Use brand assets to imply endorsement or affiliation

You **may**:

- Refer to the project by name in commentary, journalism, attribution
  (nominative fair use, see [`TRADEMARKS.md`](./TRADEMARKS.md) § 2)
- Fork the code under AGPL-3.0-or-later, renaming your fork and replacing the
  brand assets in user-facing surfaces

## Relationship to other files

| File | Scope |
| --- | --- |
| [`LICENSE`](./LICENSE) | The **code** license (AGPL-3.0-or-later) |
| [`NOTICE`](./NOTICE) | Apache-style attribution + IP-carve-out summary |
| [`TRADEMARKS.md`](./TRADEMARKS.md) | Detailed trademark / mascot / trade-dress policy |
| [`BRAND.md`](./BRAND.md) | Friendly explainer for developers |
| **This file** | Explicit "no license granted" statement for license scanners |

## Inquiries

To request a license for any specific use, see [`TRADEMARKS.md`](./TRADEMARKS.md) § 4.

---

**Copyright © 2026 Xin Chen. All rights reserved in the brand assets.**
