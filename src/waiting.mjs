// Read the "is this session blocked on the user" state that the Claude Code Notification hook
// writes (see hooks/liedown-status.mjs). One file per claude session uuid in the state dir.
// The session knows its transcript path; the uuid is the transcript filename.
import { readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { homedir } from 'node:os';

const STATE_DIR = process.env.LIEDOWN_STATE_DIR || join(homedir(), '.liedown', 'sessions');
const STALE_MS = 30 * 60 * 1000;          // ignore hook state older than 30 min (process probably gone)

export function claudeIdFromTranscript(p) {
  return p ? basename(String(p)).replace(/\.jsonl$/i, '') : null;
}

// → { state: 'waiting'|'running'|'idle', ts, message } or null if no/stale/bad file.
export function readWaitState(claudeId) {
  if (!claudeId || /[\\/:]/.test(claudeId)) return null;
  let j;
  try { j = JSON.parse(readFileSync(join(STATE_DIR, claudeId + '.json'), 'utf8')); } catch { return null; }
  if (!j || typeof j.ts !== 'number' || Date.now() - j.ts > STALE_MS) return null;
  const state = j.state === 'waiting' || j.state === 'running' ? j.state : 'idle';
  return { state, ts: j.ts, message: typeof j.message === 'string' ? j.message : '' };
}
