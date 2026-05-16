// Generic ("通用") sessions — Sloth Mode's "one chat → any task" path, now per-user.
// Each runs in its own workspace under the requesting user's soul home:
//     <soul home>/work/<id>/   — in/ out/ scratch/ + INTENT.md + AGENT.md
// cwd = that workspace, so attachments / deliverables never collide between tasks; the
// user's soul-home CLAUDE.md (frozen base kernel + their private growth) is still picked
// up by Claude Code walking up from the workspace. The first PTY message is a one-liner
// pointing claude at AGENT.md + INTENT.md; multi-line prompts can't go through the PTY
// directly because Session.send() strips newlines (see sessions.mjs).
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { newSession } from './sessions.mjs';
import { ensureSoulHome, isSoulCwd } from './souls.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROMPT_PATH = resolve(__dirname, '..', 'prompts', 'generic.txt');

// A session whose cwd lives under a soul home is a generic task — uploads go into in/
// (any mime, large limit) instead of .liedown-uploads/ (image-only).
export function isGenericCwd(cwd) { return isSoulCwd(cwd); }

// Create a per-task workspace under the requesting user's soul home, then spawn claude
// in it. `owner` is required — a generic session always belongs to someone.
export function newGenericSession(intent, owner) {
  const home = ensureSoulHome(owner);
  if (!home) throw new Error('A user name is required for a generic session');
  const taskId = randomUUID().slice(0, 8);
  const workspace = join(home, 'work', taskId);
  mkdirSync(join(workspace, 'in'), { recursive: true });
  mkdirSync(join(workspace, 'out'), { recursive: true });
  mkdirSync(join(workspace, 'scratch'), { recursive: true });
  writeFileSync(join(workspace, 'INTENT.md'), String(intent || '').trim() + '\n', 'utf8');
  // Snapshot the prompt template into the workspace as AGENT.md. Iteration on the
  // template (prompts/generic.txt) only affects new sessions — existing ones keep
  // the version they were spawned with, which makes "what did this run actually see"
  // answerable months later.
  writeFileSync(join(workspace, 'AGENT.md'), readFileSync(PROMPT_PATH, 'utf8'), 'utf8');
  return newSession(workspace, owner);
}

// Send the bootstrap message — kept short on purpose so it survives the PTY's
// newline-to-space squash. Once claude reads AGENT.md it has the full system brief.
export function startGenericSession(sess) {
  if (!sess || !sess.alive) return;
  sess.send('Read AGENT.md (your role and conventions) + INTENT.md (the user instruction), then get to work. in/ holds the user attachments; put final deliverables in out/.');
}

// File-naming for generic uploads: keep the user's original name (so AI references
// attachments naturally), allow Chinese chars, only sanitize what would break the
// shell. Collisions get a numeric suffix.
const SAFE_NAME_RE = /[^A-Za-z0-9._一-鿿-]/g;
const EXT_FROM_MIME = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp',
  'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm',
  'audio/mpeg': '.mp3', 'audio/mp4': '.m4a', 'audio/wav': '.wav',
  'application/pdf': '.pdf', 'text/plain': '.txt',
};
export function safeAttachmentName(rawName, mime, dirAbs) {
  let base = basename(String(rawName || '').replace(/\\/g, '/'))
    .replace(SAFE_NAME_RE, '_').replace(/^\.+/, '').slice(-128);
  if (!base) base = 'file' + (EXT_FROM_MIME[(mime || '').toLowerCase()] || '.bin');
  let target = base;
  if (dirAbs) {
    let i = 1;
    while (existsSync(join(dirAbs, target))) {
      const ext = extname(base);
      const stem = base.slice(0, base.length - ext.length) || 'file';
      target = `${stem}-${i}${ext}`;
      i++;
    }
  }
  return target;
}
