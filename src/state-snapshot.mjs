// Lie-Down Work Mode — automatic session snapshots (hang / crash backstop).
//
// The server drops a snapshot into <cwd>/.liedown-state/session-<id>.md on a fixed
// heartbeat. The point: when a session breaks BEFORE it can wrap up — a hung
// inference, a crash, a closed phone — a fresh `claude`, or the user, can still see
// where things stood plus the one command to resume the whole conversation.
//
// This is the *backstop*, not the main event. The curated, agent-maintained project
// state lives in STATE.md — the "now" doc (one-line status, what's in progress, next
// steps, what's pending deploy), overwritten deliberately at wrap-up. This auto file
// only catches the gap between those deliberate updates — exactly the mid-work hang
// that STATE.md, being updated at wrap-up, would miss. The two never share a file:
// STATE.md is hand-written judgement, this is a machine dump.
//
// Why the *server* writes this and not a Claude Code hook: a Stop / SessionEnd hook
// only fires when a session ends cleanly. A claude frozen mid-inference never "stops",
// so the hook never runs. The server is a separate watchdog process; it keeps writing.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SNAPSHOT_DIR = '.liedown-state';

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
    case 'stuck': {
      const aw = summ.autoWake;
      if (aw && aw.escalated) {
        return `**🆘 STUCK — auto-wake gave up** — sent Esc + 继续 ${aw.max}× over ~${summ.stuckMinutes} min and claude never answered. Needs you: \`claude --resume\`.`;
      }
      if (aw && aw.count > 0) {
        return `**⚠️ STUCK — auto-woke ${aw.count}×** — gone quiet ~${summ.stuckMinutes} min; the server sent Esc + 继续 to recover it. Watching for a reply.`;
      }
      return `**⚠️ STUCK** — gone quiet ~${summ.stuckMinutes} min. Likely a hung inference; auto-wake will nudge it.`;
    }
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

// Pure: render a session's auto snapshot as markdown. Exported so it can be tested
// without a running server.
//   s     — session: { id, cwd, owner?, startedAt, transcriptPath? }
//   summ  — refined summary: { status, stuckMinutes?, waitMessage? }
//   turns — recent conversational turns from readRecentTurns(): [{ role, ts, text, tools? }]
export function renderState(s, summ, turns) {
  turns = Array.isArray(turns) ? turns : [];
  const lastTs = turns.length ? (Date.parse(turns[turns.length - 1].ts) || 0) : 0;
  const L = [];
  L.push('# Session snapshot — Lie-Down (auto / hang backstop)');
  L.push('');
  L.push('<!-- Auto-written by the Lie-Down server every ~20s: the last known state of');
  L.push('     this session, including the moment it may have hung. Read-only.');
  L.push('     The CURATED project state is STATE.md in the working dir — not this file.');
  L.push('     This is only the machine backstop for a break before the next wrap-up. -->');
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
  L.push('_Lie-Down Work Mode · auto session snapshot · curated state → STATE.md · durable facts → MEMORY.md._');
  return L.join('\n') + '\n';
}

// Write <cwd>/.liedown-state/session-<id>.md. Never throws — a snapshot failure (a
// project dir went away, a disk hiccup) must not disturb the server heartbeat.
// Returns true on success. NOTE: deliberately NOT <cwd>/STATE.md — that name is
// reserved for the curated, agent-maintained project state, which a 20s heartbeat
// must never clobber.
export function writeSessionState(s, summ, turns) {
  try {
    const dir = join(s.cwd, SNAPSHOT_DIR);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `session-${s.id}.md`), renderState(s, summ, turns));
    return true;
  } catch {
    return false;
  }
}
