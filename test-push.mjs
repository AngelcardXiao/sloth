// Round-trip test for src/push.mjs's aes128gcm Web Push encryption.
//
// Stand in for the browser side: generate a P-256 keypair + a 16-byte auth secret,
// hand the corresponding p256dh + auth to encryptPayload(), then decrypt the resulting
// body using the spec's reverse derivation (RFC 8291 + RFC 8188). If the cleartext we
// recover equals what we encrypted, the protocol bytes match what Chrome / Firefox / Safari
// would feed their own decoders. No network call needed.
//
// Run: node test-push.mjs
import { createECDH, createHmac, createDecipheriv, randomBytes } from 'node:crypto';
import { _encryptPayload, _b64u } from './src/push.mjs';

let passed = 0, failed = 0;
function ok(name, cond, detail) {
  if (cond) { passed++; console.log('  ✓', name); }
  else { failed++; console.log('  ✗', name, detail || ''); }
}

function hkdf(salt, ikm, info, length) {
  const prk = createHmac('sha256', salt).update(ikm).digest();
  const t = createHmac('sha256', prk).update(Buffer.concat([info, Buffer.from([1])])).digest();
  return t.subarray(0, length);
}

// Make a fake browser-side subscription: a P-256 keypair + a fresh auth secret.
function fakeClient() {
  const ecdh = createECDH('prime256v1');
  const pubRaw = ecdh.generateKeys();          // 65 bytes uncompressed
  const auth = randomBytes(16);
  return {
    privEcdh: ecdh,
    pubRaw,
    auth,
    p256dhB64u: _b64u.encode(pubRaw),
    authB64u: _b64u.encode(auth),
  };
}

function decrypt(body, client) {
  // Parse header (RFC 8188 §2.1 fields).
  const salt = body.subarray(0, 16);
  const rs = body.readUInt32BE(16);
  const idlen = body.readUInt8(20);
  const as_public = body.subarray(21, 21 + idlen);
  const ct = body.subarray(21 + idlen);
  // RFC 8291 derives the IKM using the client's auth secret + the ECDH shared secret.
  const shared = client.privEcdh.computeSecret(as_public);
  const key_info = Buffer.concat([Buffer.from('WebPush: info\0'), client.pubRaw, as_public]);
  const ikm = hkdf(client.auth, shared, key_info, 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  // Last 16 bytes of ciphertext = AES-GCM authentication tag.
  const tag = ct.subarray(ct.length - 16);
  const data = ct.subarray(0, ct.length - 16);
  const d = createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(tag);
  const pt = Buffer.concat([d.update(data), d.final()]);
  // Strip the RFC 8188 record-delimiter byte (0x02 for last record).
  return { plaintext: pt.subarray(0, pt.length - 1), delim: pt[pt.length - 1], rs };
}

console.log('Test 1: short ASCII payload round-trip');
{
  const client = fakeClient();
  const payload = Buffer.from(JSON.stringify({ title: 'hi', body: 'world' }), 'utf8');
  const body = _encryptPayload(payload, client.p256dhB64u, client.authB64u);
  const { plaintext, delim, rs } = decrypt(body, client);
  ok('header rs == 4096', rs === 4096);
  ok('delimiter byte == 0x02', delim === 0x02);
  ok('decrypted plaintext matches original', Buffer.compare(plaintext, payload) === 0,
     `got "${plaintext.toString('utf8')}"`);
}

console.log('\nTest 2: UTF-8 multibyte payload (Chinese)');
{
  const client = fakeClient();
  const payload = Buffer.from('claude 等你审批 · 工具调用 · 跑命令', 'utf8');
  const body = _encryptPayload(payload, client.p256dhB64u, client.authB64u);
  const { plaintext } = decrypt(body, client);
  ok('decrypted matches', plaintext.toString('utf8') === payload.toString('utf8'),
     `got "${plaintext.toString('utf8')}"`);
}

console.log('\nTest 3: each call uses a fresh ephemeral key (no salt reuse)');
{
  const client = fakeClient();
  const payload = Buffer.from('x', 'utf8');
  const a = _encryptPayload(payload, client.p256dhB64u, client.authB64u);
  const b = _encryptPayload(payload, client.p256dhB64u, client.authB64u);
  ok('two encryptions of the same payload differ', Buffer.compare(a, b) !== 0);
  ok('salts (first 16 bytes) differ', Buffer.compare(a.subarray(0,16), b.subarray(0,16)) !== 0);
  ok('as_public (bytes 21..86) differ', Buffer.compare(a.subarray(21,86), b.subarray(21,86)) !== 0);
}

console.log('\nTest 4: payload near single-record max');
{
  const client = fakeClient();
  // Max single-record body = rs(4096) - 17 (1 byte delimiter + 16 byte tag)
  const payload = Buffer.alloc(4079, 0x41);   // 4079 bytes of 'A'
  const body = _encryptPayload(payload, client.p256dhB64u, client.authB64u);
  const { plaintext } = decrypt(body, client);
  ok('decrypted full-size payload matches', Buffer.compare(plaintext, payload) === 0);
}

console.log('\nTest 5: oversize payload is rejected, not silently truncated');
{
  const client = fakeClient();
  const payload = Buffer.alloc(4080, 0x42);
  let threw = false;
  try { _encryptPayload(payload, client.p256dhB64u, client.authB64u); }
  catch { threw = true; }
  ok('oversize payload throws', threw);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
