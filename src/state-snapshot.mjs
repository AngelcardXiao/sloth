// Lie-Down Work Mode — STATE.md session snapshots.
//
// The server drops a STATE.md into every tracked session's working dir on a fixed
// heartbeat. The point: when a session breaks — a hung inference, a crash, a closed
// phone — a fresh `claude`, or the user, opens STATE.md and sees where things stood
// plus the one command to resume the whole conversation.
//
// Why the *server* writes this and not a Claude Code hook: a Stop / SessionEnd hook
// only fires when a session ends *cleanly*. The failure we most need to survive — a
// claude frozen mid-inference — never "stops", so the hook never runs. The server is
// a separate process and a watchdog; it keeps writing while the session is dead.
//
// Inspired by claude-mem, but server-side and dependency-free: plain markdown, no
// SQLite, no vector DB, no background worker. It pairs with the auto-memory MEMORY.md
// (durable facts) — STATE.md is the *in-progress working state*.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

function fmtTime(ts) {
  const n = Number(ts) || 0;
  if (!n) return '—';
  const d = new Date(n);
  if (Number.isNaN(d.getTime())) return '—';
  // sv-SE renders ISO-like "2026-05-16 13:41:07"; keep the date + HH:MM.
  return d.toLocaleString('sv-SE').slice(0, 16);
}
function agoText(ts) {
  if (!ts) return '';
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 1) return 'just now';
  if (min === 1) return '1 min ago';
  if (min < 90) return min + ' min ago';
  return Math.round(min / 60) + ' h ago';
}
function statusLine(summ) {
  switch (summ && summ.status) {
    case 'stuck':
      return `**⚠️ STUCK** — gone quiet ~${summ.stuckMinutes} min. Likely a hung inference; resume to recover the thread.`;
    case 'waiting':
      return `**⏳ WAITING** — blocked on a prompt (permission or input).${summ.waitMessage ? ' ' + summ.waitMessage : ''}`;
    case 'exited':
      return `**■ EXITED** — this session's process has ended.`;
    case 'running':
      return `**▶ RUNNING** — claude is actively working.`;
    default:
      return `**● IDLE** — claude finished its last turn, or is between turns.`;
  }
}
function oneLine(str, max) {
  const t = String(str || '').replace(/\r?\n+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

// Pure: render a session's state as STATE.md markdown. Exported so it can be tested
// without a running server.
//   s     — session: { id, cwd, owner?, startedAt, transcriptPath? }
//   summ  — refined summary: { status, stuckMinutes?, waitMessage? }
//   turns — recent conversational turns from readRecentTurns(): [{ role, ts, text, tools? }]
export function renderState(s, summ, turns) {
  turns = Array.isArray(turns) ? turns : [];
  const lastTs = turns.length ? (Date.parse(turns[turns.length - 1].ts) || 0) : 0;
  const L = [];
  L.push('# STATE — Lie-Down session snapshot');
  L.push('');
  L.push('<!-- Auto-written by the Lie-Down server every ~20s. Always reflects the last');
  L.push('     known state of this session, including the moment it may have hung.');
  L.push('     Read-only — hand edits are overwritten on the next heartbeat. -->');
  L.push('');
  L.push(statusLine(summ));
  L.push('');
  L.push('| field | value |');
  L.push('|---|---|');
  L.push(`| Session | \`${s.id}\`${s.owner ? ` · owner \`${s.owner}\`` : ''} |`);
  L.push(`| Working dir | \`${s.cwd}\` |`);
  L.push(`| Started | ${fmtTime(s.startedAt)} |`);
  L.push(`| Last activity | ${lastTs ? fmtTime(lastTs) + ' · ' + agoText(lastTs) : '—'} |`);
  L.push(`| Snapshot taken | ${fmtTime(Date.now())} |`);
  if (s.transcriptPath) L.push(`| Transcript | \`${s.transcriptPath}\` |`);
  L.push('');
  L.push('## Pick up where this left off');
  L.push('');
  L.push('The full conversation is preserved in the transcript above — nothing is lost.');
  L.push(`To resume it exactly, run this in \`${s.cwd}\`:`);
  L.push('');
  L.push('```');
  L.push('claude --resume');
  L.push('```');
  L.push('');
  L.push('then pick the transcript listed above. The recent turns below are the gist.');
  L.push('');
  L.push('## Recent turns');
  L.push('');
  if (!turns.length) {
    L.push('_No conversational turns recorded yet._');
  } else {
    for (const t of turns) {
      const who = t.role === 'user' ? 'You' : 'Claude';
      const time = t.ts ? fmtTime(Date.parse(t.ts)).slice(11) : '';
      const text = oneLine(t.text, 300) || '_(no text — tool call only)_';
      L.push(`**[${time}] ${who}:** ${text}`);
      for (const tool of t.tools || []) {
        L.push(`  - ⚙ \`${tool.name}\`${tool.brief ? ' — ' + oneLine(tool.brief, 80) : ''}`);
      }
      L.push('');
    }
  }
  L.push('---');
  L.push('_Lie-Down Work Mode · STATE.md auto-snapshot · pairs with the MEMORY.md auto-memory._');
  return L.join('\n') + '\n';
}

// Write <cwd>/STATE.md. Never throws — a snapshot failure (a project dir went away, a
// disk hiccup) must not disturb the server heartbeat. Returns true on success.
export function writeSessionState(s, summ, turns) {
  try {
    writeFileSync(join(s.cwd, 'STATE.md'), renderState(s, summ, turns));
    return true;
  } catch {
    return false;
  }
}
