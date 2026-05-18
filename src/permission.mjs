// Parse a Claude Code permission dialog out of the live TUI screen.
//
// The controller spawns `claude` as a plain interactive TUI inside a PTY, in `default`
// permission mode (see sessions.mjs). When `claude` wants a tool it is not pre-authorised
// for, the TUI draws a permission dialog. Two shapes occur in the wild:
//
//   Bash etc. — a ╭╮ box:                  Write/Edit — ─── / ╌╌╌ rules round a diff:
//   ╭─────────────────────────────╮        ─────────────────── Create file  foo.txt
//   │ Bash command                 │       ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
//   │ ssh root@prod 'restart app'   │        1 the new content
//   │ Do you want to proceed?       │       ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
//   │ ❯ 1. Yes                      │       Do you want to create foo.txt?
//   │   2. Yes, don't ask again     │       ❯ 1. Yes
//   │   3. No                       │         2. Yes, allow all edits this session
//   ╰─────────────────────────────╯          3. No
//
// This dialog lives ONLY in the PTY byte stream — never in the transcript .jsonl, which
// is why the phone never saw it before v0.3.0. The controller mirrors the PTY into a
// headless terminal (sessions.mjs) and runs this parser over that screen, so the operator
// can see the tool + input and approve or deny it remotely.
//
// Pure + line-oriented so it can be unit-tested without a PTY — see test-permission.mjs.

const BORDER = /[╭╮╰╯─╌│|]/g;
// One numbered menu row: leading border/space, an optional selection marker (❯ / > / ＞),
// the number, the label. A trailing border is tolerated.
const OPTION      = /^[\s│|]*([❯>＞])\s*(\d+)[.)]\s+(\S.*?)\s*[│|]?\s*$/;
const OPTION_PLAIN = /^[\s│|]*(\d+)[.)]\s+(\S.*?)\s*[│|]?\s*$/;

// `lines` — the headless terminal viewport, one string per row, box characters intact.
// → { question, body:[…], options:[{n,label}], selected } when a prompt is up, else null.
export function parsePermissionScreen(lines) {
  if (!Array.isArray(lines) || !lines.length) return null;

  // Anchor on the question. Claude phrases tool-permission prompts as "Do you want to…".
  // Scan bottom-up so that, if anything ever stacks, the live prompt (lowest) wins.
  let qIdx = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/do you want to/i.test(lines[i])) { qIdx = i; break; }
  }
  if (qIdx < 0) return null;

  // Numbered options below the question. ❯ marks the live selection. The options are
  // contiguous — the first non-option line ends the list (this is what keeps the TUI
  // footer hint, "Esc to cancel · Tab to amend", out of the last option's label).
  const options = [];
  let selected = 0;
  let hasMarker = false;
  let i = qIdx + 1;
  while (i < lines.length && !lines[i].trim()) i++;          // skip blank rows after the question
  for (; i < lines.length; i++) {
    const sel = lines[i].match(OPTION);
    const plain = sel ? null : lines[i].match(OPTION_PLAIN);
    if (!sel && !plain) break;
    const m = sel || plain;
    if (sel) { selected = options.length; hasMarker = true; }
    options.push({
      n: Number(sel ? m[2] : m[1]),
      label: (sel ? m[3] : m[2]).replace(BORDER, '').replace(/\s+/g, ' ').trim(),
    });
  }
  // A real interactive menu has ≥2 numbered options and a live selection marker; this
  // gate stops prose that merely mentions "do you want to" from masquerading as a prompt.
  if (options.length < 2 || !hasMarker) return null;

  // Body = the dialog's own content above the question (tool name + the actual input).
  // Climb from the question and stop at the first real boundary — a ╭ box top, a truly
  // blank separator row (a ╭╮ box's inner blanks keep their │, so `raw.trim()` is not
  // empty for them), the user-prompt line (>), or a tool-marker line (●). The 14-row cap
  // means a boundary-less screen can never swallow the whole transcript.
  let top = qIdx;
  for (let j = qIdx - 1; j >= 0 && j >= qIdx - 14; j--) {
    const raw = lines[j];
    if (/╭/.test(raw)) { top = j + 1; break; }
    if (!raw.trim()) { top = j + 1; break; }
    const lead = raw.trimStart();
    if (lead.startsWith('>') || lead.startsWith('●')) { top = j + 1; break; }
    top = j;
  }
  const body = lines.slice(top, qIdx)
    .map((l) => l.replace(BORDER, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 12);

  return { question: lines[qIdx].replace(BORDER, '').replace(/\s+/g, ' ').trim(), body, options, selected };
}
