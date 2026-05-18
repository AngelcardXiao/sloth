// Regression test for v0.3.0 remote permission approval — parsing a Claude Code
// permission dialog out of the live TUI screen so the phone can show it and the
// operator can approve/deny it remotely.
//
// Run: node test-permission.mjs   (exit 0 = pass, 1 = fail)
import { parsePermissionScreen } from './src/permission.mjs';

let failed = 0;
function check(name, cond) {
  if (cond) { console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name}`); failed++; }
}

// A standard Bash-command permission prompt, as the TUI draws it (box borders intact,
// ❯ on the live selection). Padding lines around it stand in for the rest of the screen.
const bashPrompt = [
  'some earlier transcript line',
  '',
  '╭─────────────────────────────────────────────────╮',
  '│ Bash command                                     │',
  "│ ssh root@prod 'systemctl restart app'             │",
  '│ Restart the prod app service                      │',
  '│                                                   │',
  '│ Do you want to proceed?                           │',
  '│ ❯ 1. Yes                                          │',
  "│   2. Yes, and don't ask again for ssh commands    │",
  '│   3. No, and tell Claude what to do (esc)         │',
  '╰─────────────────────────────────────────────────╯',
];

console.log('1. A screen with no prompt -> null:');
{
  check('empty array', parsePermissionScreen([]) === null);
  check('not an array', parsePermissionScreen(null) === null);
  check('plain transcript text', parsePermissionScreen(['claude ran the tests', 'all 26 passed']) === null);
}

console.log('2. A standard Bash permission prompt parses fully:');
{
  const p = parsePermissionScreen(bashPrompt);
  check('detected', !!p);
  check('question is the proceed line', /do you want to proceed/i.test(p.question));
  check('3 options', p.options.length === 3);
  check('option numbers are 1/2/3', p.options.map(o => o.n).join('') === '123');
  check('option 1 label', p.options[0].label === 'Yes');
  check('option 3 label captured', /^No, and tell Claude/.test(p.options[2].label));
  check('selection is option 1 (index 0)', p.selected === 0);
  check('body has the tool name', p.body[0] === 'Bash command');
  check('body has the actual command', p.body.some(l => l.includes('ssh root@prod')));
  check('body drops the blank box row', p.body.every(l => l.length > 0));
}

console.log('3. The ❯ marker tracks whichever option is live:');
{
  const onThird = bashPrompt.map(l =>
    l.includes('1. Yes') ? l.replace('❯', ' ') :
    l.includes('3. No')  ? l.replace('│   3.', '│ ❯ 3.') : l);
  const p = parsePermissionScreen(onThird);
  check('selection follows ❯ to option 3 (index 2)', p.selected === 2);
}

console.log('4. A numbered list with NO selection marker is not a live menu -> null:');
{
  const noMarker = bashPrompt.map(l => l.replace('❯', ' '));
  check('rejected without a ❯', parsePermissionScreen(noMarker) === null);
}

console.log('5. "do you want to" in prose, with no real menu -> null:');
{
  check('prose only', parsePermissionScreen([
    'I can do that. Do you want to keep the old file around?',
    'Let me know either way.',
  ]) === null);
}

console.log('6. A single-option "menu" is not a real prompt -> null:');
{
  check('one option rejected', parsePermissionScreen([
    '│ Do you want to proceed? │',
    '│ ❯ 1. Yes                │',
  ]) === null);
}

console.log('7. A Write/Edit dialog (── / ╌╌ rules, no ╭╮ box, footer line) parses cleanly:');
{
  // Shape confirmed by the v0.3.0 end-to-end run: this dialog is NOT a ╭╮ box, and it
  // is followed by a "Esc to cancel · Tab to amend" footer. The body must be the dialog
  // content only — not the welcome screen above it — and option 3 must be "No", not
  // "No  Esc to cancel · Tab to amend".
  const writePrompt = [
    '╭─── Claude Code ───╮',
    '│ Welcome back XIN  │',
    '╰───────────────────╯',
    '',
    '> Create a new file named foo.txt',
    '',
    '● Write(foo.txt)',
    '',
    '──────────────────────────────── Create file        foo.txt',
    '╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌',
    ' 1 hello world',
    '╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌',
    'Do you want to create foo.txt?',
    '❯ 1. Yes',
    '  2. Yes, allow all edits during this session (shift+tab)',
    '  3. No',
    '',
    'Esc to cancel · Tab to amend',
  ];
  const p = parsePermissionScreen(writePrompt);
  check('detected the rule-style dialog', !!p);
  check('3 options', p.options.length === 3);
  check('option 3 is "No" — footer line NOT swallowed', p.options[2].label === 'No');
  check('option 2 label intact', /allow all edits/.test(p.options[1].label));
  check('body has the dialog content', p.body.some(l => /Create file/.test(l)) && p.body.some(l => /hello world/.test(l)));
  check('body did NOT swallow the welcome screen', !p.body.some(l => /Welcome back/.test(l)));
}

console.log('8. A protected-path edit prompt parses (acceptance 7.6):');
{
  const editPrompt = [
    '╭────────────────────────────────────────╮',
    '│ Edit file                               │',
    '│ .claude/settings.json                    │',
    '│                                          │',
    '│ Do you want to make this edit?           │',
    '│ ❯ 1. Yes                                 │',
    '│   2. Yes, allow all edits this session   │',
    '│   3. No, and tell Claude (esc)           │',
    '╰────────────────────────────────────────╯',
  ];
  const p = parsePermissionScreen(editPrompt);
  check('detected the edit prompt', !!p);
  check('body names the protected file', p.body.some(l => l.includes('.claude/settings.json')));
  check('3 options', p.options.length === 3);
}

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
