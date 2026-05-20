// Web Push (RFC 8030 + RFC 8291 aes128gcm + RFC 8292 VAPID) — zero-dep self-impl.
//
// Why hand-rolled: the project keeps its prod dep list tiny on purpose (3 packages today;
// xterm is even vendored). The `web-push` npm package pulls 6+ transitive deps for what
// is, fundamentally, one ECDH + one HKDF + one AES-128-GCM + one ECDSA-P256 JWT. Node's
// builtin `crypto` covers all of that. Locating the protocol details here means future-us
// reading this file once is cheaper than chasing a maintained-by-someone-else dep tree.
//
// What this module owns:
//   - VAPID keypair (persisted under .liedown-state/vapid.json so the public key stays
//     stable across restarts — the phone's PushSubscription is bound to that key).
//   - The subscription store (.liedown-state/push-subs.json), keyed by user.
//   - sendNotification({user, payload}) — encrypts, signs a VAPID JWT, POSTs to the push
//     service, and prunes subscriptions the service reports as gone (404/410).

import { createECDH, createHmac, createCipheriv, createSign, generateKeyPairSync, createPrivateKey, createPublicKey, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';

const __dirname = dirname(fileURLToPath(import.meta.url));
const STATE_DIR = join(__dirname, '..', '.liedown-state');
const VAPID_FILE = join(STATE_DIR, 'vapid.json');
const SUBS_FILE  = join(STATE_DIR, 'push-subs.json');

// ---- base64url helpers (RFC 7515 §2) -------------------------------------------------

function b64uEncode(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64uDecode(str) {
  const s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  return Buffer.from(s + pad, 'base64');
}

// ---- VAPID keypair persistence -------------------------------------------------------

// Lazily create + persist a P-256 keypair. The PUBLIC key (raw 65-byte uncompressed
// 0x04‖X‖Y) is what the phone passes to pushManager.subscribe({applicationServerKey}),
// so it MUST stay stable across server restarts — regenerating it invalidates every
// PushSubscription that was issued against the old one.
let _vapid = null;

function loadOrCreateVapid() {
  if (_vapid) return _vapid;
  try { mkdirSync(STATE_DIR, { recursive: true }); } catch {}
  if (existsSync(VAPID_FILE)) {
    try {
      const j = JSON.parse(readFileSync(VAPID_FILE, 'utf8'));
      const privKey = createPrivateKey({ key: j.privatePem, format: 'pem' });
      _vapid = {
        privKey,
        publicRaw: Buffer.from(j.publicRawB64u ? b64uDecode(j.publicRawB64u) : []),
        publicB64u: j.publicRawB64u,
      };
      // Older versions might have stored only the PEM — rebuild the raw form if missing.
      if (!_vapid.publicRaw.length) {
        const pub = createPublicKey({ key: j.publicPem, format: 'pem' });
        _vapid.publicRaw = jwkPubToRaw(pub.export({ format: 'jwk' }));
        _vapid.publicB64u = b64uEncode(_vapid.publicRaw);
        const merged = { ...j, publicRawB64u: _vapid.publicB64u };
        writeFileSync(VAPID_FILE, JSON.stringify(merged, null, 2));
      }
      return _vapid;
    } catch { /* fall through to regenerate */ }
  }
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const publicPem  = publicKey .export({ type: 'spki',  format: 'pem' });
  const publicRaw  = jwkPubToRaw(publicKey.export({ format: 'jwk' }));
  const publicB64u = b64uEncode(publicRaw);
  writeFileSync(VAPID_FILE, JSON.stringify({ privatePem, publicPem, publicRawB64u: publicB64u }, null, 2));
  _vapid = { privKey: privateKey, publicRaw, publicB64u };
  return _vapid;
}

// A P-256 JWK { x, y } → 65-byte uncompressed point (0x04 ‖ X ‖ Y). Both X and Y are
// padded to 32 bytes — base64url-decoded JWK coordinates can be 31 bytes if the high
// byte is zero, which would silently produce an invalid public key.
function jwkPubToRaw(jwk) {
  const x = b64uDecode(jwk.x); const y = b64uDecode(jwk.y);
  const xp = Buffer.concat([Buffer.alloc(32 - x.length), x]);
  const yp = Buffer.concat([Buffer.alloc(32 - y.length), y]);
  return Buffer.concat([Buffer.from([0x04]), xp, yp]);
}

export function vapidPublicKeyB64u() { return loadOrCreateVapid().publicB64u; }

// ---- subscription store --------------------------------------------------------------
//
// Schema on disk: { [user]: [ { endpoint, p256dh, auth, ts } ] }. Endpoint URL is the key
// the W3C Push API hands the page; (user, endpoint) is unique. Stored under user so a
// future multi-soul setup can target one person's devices without leaking to siblings.

function loadSubs() {
  try { return JSON.parse(readFileSync(SUBS_FILE, 'utf8')); } catch { return {}; }
}
function saveSubs(all) {
  try { mkdirSync(STATE_DIR, { recursive: true }); } catch {}
  writeFileSync(SUBS_FILE, JSON.stringify(all, null, 2));
}

// Idempotent add: if the same (user, endpoint) already exists, refresh the keys + ts
// rather than appending — the phone re-subscribes on every PWA launch.
export function addSubscription(user, sub) {
  if (!user || !sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
    return { ok: false, error: 'subscription is missing endpoint or keys' };
  }
  const all = loadSubs();
  const list = all[user] || (all[user] = []);
  const existing = list.findIndex((s) => s.endpoint === sub.endpoint);
  const entry = { endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, ts: Date.now() };
  if (existing >= 0) list[existing] = entry; else list.push(entry);
  saveSubs(all);
  return { ok: true, count: list.length };
}

export function removeSubscription(user, endpoint) {
  const all = loadSubs();
  if (!all[user]) return { ok: true, count: 0 };
  all[user] = all[user].filter((s) => s.endpoint !== endpoint);
  saveSubs(all);
  return { ok: true, count: all[user].length };
}

export function listSubscriptions(user) {
  const all = loadSubs();
  return all[user] || [];
}

// ---- HKDF (RFC 5869) -----------------------------------------------------------------
// Only the single-block (L ≤ HashLen) case is needed for aes128gcm — every derivation in
// RFC 8291 takes ≤ 32 bytes. Keeping it to one HMAC keeps the code obvious.

function hkdf(salt, ikm, info, length) {
  const prk = createHmac('sha256', salt).update(ikm).digest();
  const t = createHmac('sha256', prk).update(Buffer.concat([info, Buffer.from([1])])).digest();
  return t.subarray(0, length);
}

// ---- aes128gcm content encoding (RFC 8188 + RFC 8291) --------------------------------
//
// Body layout for a single record (we never split — payloads here are short):
//   salt(16) || rs(uint32 BE = 4096) || idlen(1) = 65 || as_public(65) || ciphertext+tag
//
// Plaintext padding (RFC 8188 §2): data || 0x02 || zero-pad up to rs - 17 bytes.
// The 0x02 byte marks "last record"; AES-GCM adds a 16-byte tag — together that's the 17.

export function _encryptPayload(payload, p256dhB64u, authB64u) { return encryptPayload(payload, p256dhB64u, authB64u); }
export const _b64u = { encode: b64uEncode, decode: b64uDecode };
function encryptPayload(payload, p256dhB64u, authB64u) {
  const ua_public = b64uDecode(p256dhB64u);     // 65 raw
  const auth_secret = b64uDecode(authB64u);     // 16 raw

  // Per-message ephemeral ECDH keypair on the server side.
  const ecdh = createECDH('prime256v1');
  const as_public = ecdh.generateKeys();        // 65 raw uncompressed (Node default)
  const shared_secret = ecdh.computeSecret(ua_public);    // 32 bytes

  // RFC 8291 §3.3 — pseudo-random key bound to the auth secret, then to the two pub keys.
  const key_info = Buffer.concat([
    Buffer.from('WebPush: info\0'),
    ua_public,
    as_public,
  ]);
  const ikm = hkdf(auth_secret, shared_secret, key_info, 32);

  const salt = randomBytes(16);
  const cek_info   = Buffer.from('Content-Encoding: aes128gcm\0');
  const nonce_info = Buffer.from('Content-Encoding: nonce\0');
  const cek   = hkdf(salt, ikm, cek_info,   16);
  const nonce = hkdf(salt, ikm, nonce_info, 12);

  const rs = 4096;
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  if (data.length > rs - 17) throw new Error('payload too large for single-record aes128gcm (max ' + (rs - 17) + ')');
  // Single-record path: no inter-record padding needed; just data ‖ 0x02.
  const plaintext = Buffer.concat([data, Buffer.from([0x02])]);

  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(16 + 4 + 1 + 65);
  salt.copy(header, 0);
  header.writeUInt32BE(rs, 16);
  header.writeUInt8(65, 20);
  as_public.copy(header, 21);
  return Buffer.concat([header, ct]);
}

// ---- VAPID JWT (RFC 8292) ------------------------------------------------------------
//
// ES256 over { aud = origin of the push service, exp = now + ttl, sub = mailto:… }.
// Node's createSign emits DER-encoded ECDSA by default; JWT requires raw r‖s (IEEE P-1363),
// so we pass {dsaEncoding:'ieee-p1363'} to skip the manual ASN.1 unpacking. (Available
// since Node 13.2.)

function vapidAuthHeader(audience, contactEmail) {
  const v = loadOrCreateVapid();
  const header = b64uEncode(JSON.stringify({ alg: 'ES256', typ: 'JWT' }));
  const payload = b64uEncode(JSON.stringify({
    aud: audience,
    exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,   // RFC 8292: ≤ 24h
    sub: contactEmail || 'mailto:liedown@example.com',
  }));
  const signingInput = header + '.' + payload;
  const sig = createSign('SHA256')
    .update(signingInput)
    .sign({ key: v.privKey, dsaEncoding: 'ieee-p1363' });
  const jwt = signingInput + '.' + b64uEncode(sig);
  return `vapid t=${jwt}, k=${v.publicB64u}`;
}

// ---- send --------------------------------------------------------------------------

function postBuffer(urlString, headers, body) {
  return new Promise((resolve, reject) => {
    let u; try { u = new URL(urlString); } catch (e) { return reject(e); }
    const reqFn = u.protocol === 'http:' ? httpRequest : httpsRequest;
    const req = reqFn({
      method: 'POST',
      hostname: u.hostname,
      port: u.port || (u.protocol === 'http:' ? 80 : 443),
      path: u.pathname + u.search,
      headers: { ...headers, 'content-length': body.length },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// Send `payload` (a JSON-serializable object or string) to every subscription owned by
// `user`. Auto-prunes subscriptions the push service reports as gone (404/410 — the
// device unsubscribed or revoked). Returns a summary the server can log; never throws.
export async function sendNotification(user, payload, opts = {}) {
  const subs = listSubscriptions(user);
  if (!subs.length) return { ok: true, sent: 0, pruned: 0 };
  const json = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const data = Buffer.from(json, 'utf8');
  const ttl = String(opts.ttl ?? 60);
  const contact = opts.contact || 'mailto:liedown@example.com';

  let sent = 0, pruned = 0;
  const errors = [];
  for (const s of subs) {
    try {
      const body = encryptPayload(data, s.p256dh, s.auth);
      const u = new URL(s.endpoint);
      const aud = u.protocol + '//' + u.host;
      const res = await postBuffer(s.endpoint, {
        'authorization': vapidAuthHeader(aud, contact),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        'ttl': ttl,
        'urgency': opts.urgency || 'high',
      }, body);
      if (res.status === 201 || res.status === 202) {
        sent++;
      } else if (res.status === 404 || res.status === 410) {
        removeSubscription(user, s.endpoint);
        pruned++;
      } else {
        errors.push({ status: res.status, body: res.body.slice(0, 200) });
      }
    } catch (e) {
      errors.push({ error: String((e && e.message) || e) });
    }
  }
  return { ok: errors.length === 0, sent, pruned, errors };
}
