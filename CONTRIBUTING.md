# Contributing

Thanks for considering a contribution. Sloth is a small, personal tool that's
open to the public — code contributions are welcome.

## Before you start

- **Search existing issues and PRs** first.
- For **non-trivial changes** (new features, architectural changes, new
  dependencies): open an issue to discuss before writing code.
- For **trivial fixes** (typos, docs, obvious bugs): just open a PR.

## Setup

See [`README.md`](./README.md). In short: Node.js 18+, a C/C++ toolchain for
`node-pty`, and Claude Code installed and on `PATH`.

## Coding conventions

- The codebase is intentionally **minimal** — no framework, no build step for
  the server, plain ESM Node. Match that style.
- Keep changes **surgical and focused**. Don't refactor unrelated code in the
  same PR.
- Comment only when the *why* is non-obvious. Don't restate what the code does.
- Don't add dependencies casually — justify a new one in an issue first.

## Pull requests

1. Fork, branch off `main`, make focused commits.
2. Open the PR with: what changed, why, how to test, and a screenshot if it's
   visual.
3. Address review feedback in additional commits.

Likely to be merged: bug fixes with a clear repro, documentation improvements,
small UX improvements, better error messages, cross-platform fixes, tests.

Open an issue to discuss first: major architectural changes, new dependencies,
anything that introduces a recurring cost.

## Contributor license

By submitting a contribution you license it under the same
**AGPL-3.0-or-later** that governs the project, including the §13 network-use
clause. Sign your commits (`git commit -s`, Developer Certificate of Origin).

## Security issues

Please do **not** open a public issue for security vulnerabilities. Report them
privately through the repository's GitHub security advisory feature.

## Code of conduct

Be respectful. Disagree on ideas, not on people.
