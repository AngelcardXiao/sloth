// Parse a Claude Code permission dialog out of the live TUI screen.
//
// The controller spawns `claude` as a plain interactive TUI inside a PTY (see
// sessions.mjs) — there is no "auto" classifier in the loop. When `claude` wants a
// tool it is not pre-authorised for, the TUI draws a bordered prompt:
//
//   ╭───────────────────────────────────────────────╮
//   │ Bash command                                   │
//   │ ssh root@prod 'systemctl restart app'           │
//   │ Restart the prod app service                    │
//   │                                                 │
//   │ Do you want to proceed?                          │
//   │ ❯ 1. Yes                                         │
//   │   2. Yes, and don't ask again for ssh commands   │
//   │   3. No, and tell Claude what to do differently  │
//   ╰───────────────────────────────────────────────╯
//
// This prompt lives ONLY in the PTY byte stream — it is never written to the
// transcript .jsonl, which is why the phone never saw it before v0.3.0. The
// controller mirrors the PTY into a headless terminal (sessions.mjs) and runs this
// parser over that screen, so the operator can see the tool + input and approve or
// deny it remotely.
//
// Pure + line-oriented so it can be unit-tested without a PTY — see test-permission.mjs.

const BORDER = /[╭╮╰╯─│|]/g;
// One numbered menu row. Leading box border + spaces, an optional selection marker
// (❯ / > / ＞), the number, then the label (trailing border tolerated).
const OPTION = /^[\s│|]*([❯>＞])\s*(\d+)[.)]\s+(\S.*?)\s*[│|]?\s*$/;
const OPTION_NOMARK = /^[\s│|]*(\d+)[.)]\s+(\S.*?)\s*[│|]?\s*$/;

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

  // Numbered options below the question. ❯ marks the live selection; a wrapped label
  // continues onto the next line. The list ends at the box bottom or trailing junk.
  const options = [];
  let selected = 0;
  let hasMarker = false;
  let i = qIdx + 1;
  while (i < lines.length && !lines[i].replace(BORDER, '').trim()) i++;   // skip blank rows
  for (; i < lines.length; i++) {
    const sel = lines[i].match(OPTION);
    const plain = sel ? null : lines[i].match(OPTION_NOMARK);
    if (sel || plain) {
      const m = sel || plain;
      if (sel) { selected = options.length; hasMarker = true; }
      const n = Number(sel ? m[2] : m[1]);
      const label = (sel ? m[3] : m[2]).replace(BORDER, '').trim();
      options.push({ n, label });
      continue;
    }
    if (!options.length) break;                       // junk right after the question
    if (/[╰╯╭]/.test(lines[i])) break;                // box edge — menu done
    const cont = lines[i].replace(BORDER, '').trim();
    if (cont) options[options.length - 1].label += ' ' + cont;   // wrapped option label
  }
  // A real interactive menu has ≥2 numbered options and a live selection marker; this
  // gate stops prose that merely mentions "do you want to" from masquerading as a prompt.
  if (options.length < 2 || !hasMarker) return null;

  // Body = the box rows above the question: the tool name + the actual input/command.
  let top = 0;
  for (let j = qIdx - 1; j >= 0; j--) { if (/╭/.test(lines[j])) { top = j + 1; break; } }
  const body = lines.slice(top, qIdx)
    .map((l) => l.replace(BORDER, '').trim())
    .filter(Boolean);

  return { question: lines[qIdx].replace(BORDER, '').trim(), body, options, selected };
}
