# Contributing to Sloth Mode

Thanks for considering a contribution. Sloth Mode is a personal tool that grew
into an open-source codebase + closed-brand IP. The code is open; contributions
are welcome. The brand is not — please read the brand clause below before
submitting visual/marketing/asset contributions.

> **Open-source the tool, not the identity.**
> **Code can be forked. The Sloth Mode IP cannot.**

---

## TL;DR

- **Code PRs**: welcome — open an issue first for non-trivial changes.
- **Bug reports**: please include OS, Node version, repro steps, expected vs
  actual, and a screenshot if visual.
- **Brand / mascot / visual / marketing contributions**: see
  [§ 3 Brand contributions clause](#3-brand-contributions-clause) below.
  Short version: do not submit mascot fan art, brand redesigns, slogan
  proposals, or marketing assets unless you've opened a discussion first and
  the Owner has invited it. Unsolicited brand assets cannot be accepted.

---

## 1. How to contribute code

### 1.1 Before you start

1. **Search existing issues / PRs.** If your change isn't already discussed,
   open an issue describing the problem or proposal. This avoids you doing
   work that doesn't fit the project's direction.
2. **For non-trivial changes** (new features, architectural changes,
   dependencies): wait for a maintainer response before opening a PR.
3. **For trivial fixes** (typos, doc improvements, obvious bugs): open a PR
   directly with a clear description.

### 1.2 Development environment

See [README.md](./README.md) for setup. In short:

- Node.js 18+ (22 is what the author runs).
- A C/C++ toolchain for `node-pty`.
- Claude Code installed and on `PATH`.

### 1.3 Coding conventions

- This codebase is intentionally **minimal** — no framework, no transpiler
  (server-side), no build step for the API. Plain ESM Node. Match that style.
- Prefer **surgical, focused** changes. Don't refactor unrelated code in the
  same PR.
- Add a comment only when the **why** is non-obvious (a hidden constraint, a
  subtle invariant, a workaround). Don't restate what the code does.
- Don't add dependencies casually. If you need a new one, justify it in the
  issue first.
- Test files go alongside the code they test (no monolithic test directory).

### 1.4 Commit messages

Use imperative, descriptive messages:

  - Good: `fix(transcript): handle interleaved tool_use turns from Sonnet 4.6`
  - Good: `feat(artifacts): detect localhost:NNNN URLs in jsonl text turns`
  - Bad: `update files`, `wip`, `asdf`

### 1.5 Pull request flow

1. Fork the repo. Branch off `main`.
2. Make focused commits (one logical change per commit, generally).
3. Open the PR with: what changed, why, how to test, screenshots if visual.
4. Maintainer reviews. Address feedback in additional commits (don't rebase
   the visible PR history mid-review; the maintainer may squash on merge).
5. Once approved, the maintainer merges.

### 1.6 What gets merged vs. what doesn't

We will likely merge:
- Bug fixes with a clear repro
- Documentation improvements
- Small UX improvements to the phone UI
- Better error messages
- Cross-platform compatibility fixes (macOS, Linux)
- Test coverage improvements

We are unlikely to merge (open an issue first to discuss):
- Major architectural changes (PTY layer, transcript reading strategy)
- New external dependencies
- Auth / multi-user / RBAC features (this is intentionally single-user;
  the Owner has different plans for that surface)
- Anything that introduces a recurring cost (cloud SaaS dep, paid API
  requirement) — see [`README.md`](./README.md) on the $0-cost stance

---

## 2. Contributor License — code

By submitting a contribution to this repository, **you license your
contribution under the same AGPL-3.0-or-later** that governs the project,
**including** the Section 13 "remote network interaction" clause.

We follow the Developer Certificate of Origin (DCO) convention:

> By making a contribution to this project, I certify that the contribution
> was created in whole or in part by me and I have the right to submit it
> under the open-source license indicated in the file; or the contribution
> is based upon previous work that, to the best of my knowledge, is covered
> under an appropriate open-source license and I have the right under that
> license to submit that work with modifications; or the contribution was
> provided directly to me by some other person who certified the above and
> I have not modified it. I understand and agree that this project and the
> contribution are public and that a record of the contribution (including
> all personal information I submit with it, including my sign-off) is
> maintained indefinitely and may be redistributed consistent with this
> project or the open-source license(s) involved.

Sign your commits with `Signed-off-by: Your Name <you@example.com>`
(`git commit -s`) when contributing.

**Your code contribution does NOT grant you any rights in the Sloth Mode
brand, mascot, slogans, or visual assets.** See [§ 3](#3-brand-contributions-clause)
and [`TRADEMARKS.md`](./TRADEMARKS.md).

---

## 3. Brand contributions clause

> **The brand is closed. Do not submit unsolicited brand assets.**

The Sloth Mode brand, mascot, visual identity, slogans, world-building, and
related IP are the **proprietary property of Xin Chen** and are **NOT** part
of the open-source project. Specifically excluded from contribution:

- Mascot redesigns, alternate mascots, mascot fan art submitted as PRs
- Logo proposals, wordmark redesigns
- Slogan proposals, taglines, marketing copy
- Brand-asset translations (e.g., "Sloth Mode" in another language)
- Color palette / visual identity proposals
- Posters, marketing artwork
- 3D models, plush designs, merch concepts
- Avatars / sticker packs / emote packs

### Why

Brand IP is **identity**, not collaborative product. The Owner needs to keep
canonical control over what the mascot looks like, what the slogans say, and
what the visual world is, because:

- Brand consistency requires a single decision-maker.
- Future legal filings (trademark registration, design patents, DMCA
  enforcement) require clear chain-of-title; commingled contributions
  poison the chain.
- The Owner intends to commercialize the IP separately from the code (merch,
  collectibles, licensing). Accepting outside brand contributions would
  create ambiguity about ownership and royalty entitlements.

### What you CAN do

- **Open an issue** describing what you're thinking. The Owner may invite a
  formal collaboration (with a written agreement, not a casual PR).
- **Make non-commercial fan art** for your own personal enjoyment without
  publishing or distributing it. This is not regulated; just don't redistribute.
- **Request a license** for a specific commercial use via
  [`TRADEMARKS.md`](./TRADEMARKS.md) § 4.

### What happens to unsolicited brand PRs

They will be **closed without merge**. The Owner cannot review them on the
merits because accepting them would create the chain-of-title and
royalty-ambiguity problems described above. This is not a comment on the
quality of the work.

### Why we say this loudly

So no one wastes their time. We've seen smart, well-meaning contributors put
hours into mascot variants they thought would be welcomed, only to have the
PR closed. Saying it explicitly here is the friendliest version of "please
don't."

---

## 4. Reporting security issues

Do **NOT** open a public issue for security vulnerabilities.

Email the Owner directly (see repo's `Security` tab on GitHub if available,
or contact via the email on the public repo's profile). Include:

- Description of the issue and impact
- Reproduction steps
- Your suggested fix if you have one

The Owner will acknowledge within a reasonable time and coordinate disclosure.

---

## 5. Code of conduct

Be respectful. Disagree on ideas, not on people. Don't be a jerk in issues,
PRs, or discussions. The Owner reserves the right to remove comments and
block users who don't follow this.

---

## 6. Questions

Open a GitHub Discussion (preferred) or an issue. For private inquiries
(licensing, partnerships, brand use), see [`TRADEMARKS.md`](./TRADEMARKS.md) § 4.

---

*This document is governed by [`LICENSE`](./LICENSE) for the code policy and
[`TRADEMARKS.md`](./TRADEMARKS.md) + [`BRAND-ASSETS-LICENSE.md`](./BRAND-ASSETS-LICENSE.md)
for the brand policy.*

**Copyright © 2026 Xin Chen.**
