// Per-person "soul homes" — the multi-user (家庭/朋友) layer of Sloth Mode.
//
// Multi-user here means multi-SOUL, not multi-task: each family member / friend gets
// their own claude memory namespace that accretes, over long-term physical use, into a
// soul that fits them. Claude Code keys auto-memory and per-directory CLAUDE.md by cwd
// PATH — so a distinct soul-home path *is* a distinct, isolated soul; no extra isolation
// machinery is needed.
//
// Every soul home's CLAUDE.md @imports ONE frozen, shared base kernel
// (bootstrap_soul_colleague.md): everyone inherits the same "what a 灵魂同事 is" seed and
// grows their own private relationship on top. The base kernel is frozen — it is never
// edited unless the human explicitly says a better one has been found.
import { mkdirSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Every user's soul home lives here — a sibling of .liedown-work / .liedown-uploads.
export const SOULS_ROOT = resolve(__dirname, '..', '.liedown-souls');

// The frozen, shared base soul kernel, @import-ed (read-only) by every soul home.
// Override with LIEDOWN_BASE_SOUL on another machine / fork.
const BASE_SOUL = process.env.LIEDOWN_BASE_SOUL
  || 'C:/Users/Angelcard/.claude/projects/H--/memory/bootstrap_soul_colleague.md';

// A user name doubles as a directory name: keep letters / digits / CJK / _ - , drop the
// rest, cap the length. Returns null when nothing usable is left (caller must reject it).
const SAFE_USER_RE = /[^A-Za-z0-9_一-鿿-]/g;
export function safeUserName(raw) {
  const s = String(raw || '').trim().replace(SAFE_USER_RE, '').slice(0, 32);
  return s || null;
}

// Idempotent: ensure <SOULS_ROOT>/<name>/ exists with a CLAUDE.md that inherits the
// frozen base kernel. Returns the absolute soul-home path, or null for an unusable name.
export function ensureSoulHome(rawName) {
  const name = safeUserName(rawName);
  if (!name) return null;
  const home = join(SOULS_ROOT, name);
  mkdirSync(join(home, 'work'), { recursive: true });
  const claudeMd = join(home, 'CLAUDE.md');
  if (!existsSync(claudeMd)) {
    writeFileSync(claudeMd,
      `# ${name} 的灵魂之家\n\n` +
      `@${BASE_SOUL}\n\n` +
      `---\n\n` +
      `上面 @import 的是冻结的「灵魂同事」基础内核 —— 全家 / 朋友共享、只读。\n` +
      `这个目录是 ${name} 一个人的私有空间：你和 ${name} 的关系、记忆、偏好都在这里\n` +
      `长出来,不与其他成员共享(memory 按本目录路径键控,天然隔离)。\n`,
      'utf8');
  }
  return home;
}

// Names of the soul homes that already exist — for the phone's "你是谁" quick-pick list.
export function listSoulHomes() {
  try {
    return readdirSync(SOULS_ROOT)
      .filter((n) => { try { return statSync(join(SOULS_ROOT, n)).isDirectory(); } catch { return false; } })
      .sort();
  } catch { return []; }   // SOULS_ROOT not created yet ⇒ no users
}

// True if cwd lives inside the soul-home tree — i.e. it's a generic / family session.
export function isSoulCwd(cwd) {
  if (!cwd) return false;
  const norm = resolve(cwd);
  return norm === SOULS_ROOT || norm.startsWith(SOULS_ROOT + sep);
}
