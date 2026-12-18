// Tests for the backup receiver Worker (workers/pharmandi-backup/worker.js).
//
// R2 is faked in memory and the GitHub OIDC token is real: the test mints an RSA key, serves its
// public half as a JWKS through a stubbed fetch, and signs a token the Worker must accept. So the
// auth path under test is the deployed one, not a bypass.
//
// What is proven here:
//   - no token, a plain string token (the removed static BACKUP_TOKEN), and a token for another
//     repository are all refused;
//   - an upload must carry the hash it claims and the bytes must match it, so a corrupted or
//     tampered upload is rejected before it is stored;
//   - a stored dump cannot be overwritten without x-allow-overwrite: true, and the overwrite is
//     logged;
//   - the hash is stored and handed back on read, so a verifier can compare it instead of trusting;
//   - deleting a dump needs an explicit confirmation, and the ops log records every mutation.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import worker from '../workers/pharmandi-backup/worker.js';

const ORIGIN = 'https://backup.example.workers.dev';
const REPO = 'mahmoudmesrega/pharmandi';

// ---- fake R2 -----------------------------------------------------------------------------------
function fakeBucket() {
  const store = new Map();
  return {
    store,
    async put(key, body, opts = {}) {
      const bytes = typeof body === 'string' ? Buffer.from(body) : Buffer.from(body);
      store.set(key, {
        body: bytes,
        size: bytes.byteLength,
        uploaded: new Date(),
        httpMetadata: opts.httpMetadata || {},
        customMetadata: opts.customMetadata || {},
      });
      return { key };
    },
    async get(key) {
      const o = store.get(key);
      if (!o) return null;
      return {
        body: o.body,
        size: o.size,
        uploaded: o.uploaded,
        httpMetadata: o.httpMetadata,
        customMetadata: o.customMetadata,
        async text() {
          return o.body.toString('utf8');
        },
      };
    },
    async head(key) {
      const o = store.get(key);
      return o ? { key, size: o.size, uploaded: o.uploaded, customMetadata: o.customMetadata } : null;
    },
    async delete(key) {
      store.delete(key);
    },
    async list({ prefix = '' } = {}) {
      const objects = [...store.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, o]) => ({ key: k, size: o.size, uploaded: o.uploaded }));
      return { objects, truncated: false };
    },
  };
}

// ---- real OIDC token ---------------------------------------------------------------------------
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = publicKey.export({ format: 'jwk' });
const KID = 'test-key-1';

globalThis.fetch = async (url) => {
  const u = String(url);
  if (u === 'https://token.actions.githubusercontent.com/.well-known/jwks') {
    return Response.json({ keys: [{ ...jwk, kid: KID, use: 'sig', alg: 'RS256' }] });
  }
  /* a Google service account's published keys, faked with the same test key: the point of these
     cases is which ACCOUNT is allowed in, not how the signature is computed */
  if (u.startsWith('https://www.googleapis.com/service_accounts/v1/jwk/')) {
    return Response.json({ keys: [{ ...jwk, kid: KID, use: 'sig', alg: 'RS256' }] });
  }
  throw new Error(`unexpected fetch in test: ${url}`);
};

const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function mintToken({
  repository = REPO,
  iss = 'https://token.actions.githubusercontent.com',
  aud = ORIGIN,
  expSkew = 300,
  ref = 'refs/heads/main',
  eventName = 'schedule',
  jobWorkflowRef = REPO + '/.github/workflows/firestore-backup.yml@refs/heads/main',
} = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid: KID };
  const payload = { iss, aud, exp: now + expSkew, iat: now, repository, ref, sha: 'abc123', run_id: '42', event_name: eventName, job_workflow_ref: jobWorkflowRef };
  const unsigned = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(privateKey);
  return `${unsigned}.${b64u(sig)}`;
}

/* 18 Dec 2026, audit CRITICAL: a Google service-account token. The key here is the test's own, served
   through the faked JWKS, so the signature verifies exactly as a stranger's would against Google. */
function mintSaToken(saEmail, { sub = saEmail, aud = ORIGIN } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid: KID };
  const payload = { iss: saEmail, sub, aud, iat: now, exp: now + 300 };
  const unsigned = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(privateKey);
  return `${unsigned}.${b64u(sig)}`;
}
const OUR_SA = 'pharmandi-backup-reader@pharmandi.iam.gserviceaccount.com';
const FOREIGN_SA = 'someone-else@their-own-project.iam.gserviceaccount.com';

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

async function call(env, path, { method = 'GET', token, headers = {}, body } = {}) {
  const h = new Headers(headers);
  if (token !== undefined) h.set('authorization', `Bearer ${token}`);
  return worker.fetch(new Request(`${ORIGIN}${path}`, { method, headers: h, body }), env);
}

const NAME = 'firestore-2026-12-10T10-39-36-922Z.json.gz';

function envWithBucket() {
  return { BUCKET: fakeBucket(), RETENTION_DAYS: '30' };
}

// ---- auth --------------------------------------------------------------------------------------
test('no token is refused', async () => {
  const env = envWithBucket();
  const res = await call(env, '/list');
  assert.equal(res.status, 401);
  assert.equal(env.BUCKET.store.size, 1, 'the refusal is logged');
});

test('the removed static BACKUP_TOKEN is refused', async () => {
  const env = envWithBucket();
  env.BACKUP_TOKEN = 'legacy-static-token';
  const res = await call(env, '/list', { token: 'legacy-static-token' });
  assert.equal(res.status, 401, 'a plain shared secret must not open the bucket any more');
});

test('a token minted for another repository is refused', async () => {
  const env = envWithBucket();
  const res = await call(env, '/list', { token: mintToken({ repository: 'someone/else' }) });
  assert.equal(res.status, 401);
});

test('a valid GitHub OIDC token is accepted', async () => {
  const env = envWithBucket();
  const res = await call(env, '/list', { token: mintToken() });
  assert.equal(res.status, 200);
});

/* ---- the CRITICAL the 18 Dec audit found: any Google service account was let in ---------------- */
test('a service account outside our pipeline is refused even with a valid signature', async () => {
  const env = envWithBucket();
  const res = await call(env, '/list', { token: mintSaToken(FOREIGN_SA) });
  assert.equal(res.status, 401, 'a stranger signing with their own Google key must not open the bucket');
});

test('our backup service account is still accepted', async () => {
  const env = envWithBucket();
  const res = await call(env, '/list', { token: mintSaToken(OUR_SA) });
  assert.equal(res.status, 200);
});

test('a service-account token whose subject is not the issuer is refused', async () => {
  const env = envWithBucket();
  const res = await call(env, '/list', { token: mintSaToken(OUR_SA, { sub: FOREIGN_SA }) });
  assert.equal(res.status, 401);
});

test('a service-account token for another audience is refused', async () => {
  const env = envWithBucket();
  const res = await call(env, '/list', { token: mintSaToken(OUR_SA, { aud: 'https://somewhere.else' }) });
  assert.equal(res.status, 401);
});

test('a refusal records the issuer the caller claimed, unverified and labelled', async () => {
  const env = envWithBucket();
  await call(env, '/list', { token: mintSaToken(FOREIGN_SA) });
  const entries = [...env.BUCKET.store.entries()].filter(([k]) => k.startsWith('ops/')).map(([, v]) => JSON.parse(v.body.toString()));
  const failed = entries.find((e) => e.op === 'auth-failed');
  assert.ok(failed, 'an auth failure is logged');
  assert.equal(failed.claimed_iss, FOREIGN_SA);
});

test('a GitHub token minted for a branch is refused', async () => {
  const env = envWithBucket();
  const res = await call(env, '/list', { token: mintToken({ ref: 'refs/heads/some-feature' }) });
  assert.equal(res.status, 401);
});

test('a GitHub token from the wrong kind of event is refused', async () => {
  const env = envWithBucket();
  const res = await call(env, '/list', { token: mintToken({ eventName: 'pull_request' }) });
  assert.equal(res.status, 401);
});

test('a GitHub token that carries no event claim is still accepted', async () => {
  const env = envWithBucket();
  const res = await call(env, '/list', { token: mintToken({ eventName: '' }) });
  assert.equal(res.status, 200);
});

test('a GitHub token from a workflow outside this repository is refused', async () => {
  const env = envWithBucket();
  const res = await call(env, '/list', { token: mintToken({ jobWorkflowRef: 'someone/else/.github/workflows/x.yml@refs/heads/main' }) });
  assert.equal(res.status, 401);
});

// ---- upload integrity --------------------------------------------------------------------------
test('an upload with no claimed hash is refused', async () => {
  const env = envWithBucket();
  const body = Buffer.from('dump');
  const res = await call(env, `/backup/${NAME}`, {
    method: 'PUT',
    token: mintToken(),
    headers: { 'content-type': 'application/gzip' },
    body,
  });
  assert.equal(res.status, 400);
  assert.equal(env.BUCKET.store.has(`firestore/${NAME}`), false);
});

test('an upload whose bytes do not match the claimed hash is refused', async () => {
  const env = envWithBucket();
  const body = Buffer.from('real dump bytes');
  const res = await call(env, `/backup/${NAME}`, {
    method: 'PUT',
    token: mintToken(),
    headers: { 'content-type': 'application/gzip', 'x-content-sha256': sha('different bytes') },
    body,
  });
  assert.equal(res.status, 400);
  const parsed = await res.json();
  assert.match(parsed.error, /do not match/);
  assert.equal(env.BUCKET.store.has(`firestore/${NAME}`), false, 'nothing was stored');
});

test('a matching upload is stored with its hash, metadata and an ops entry', async () => {
  const env = envWithBucket();
  const body = Buffer.from('real dump bytes');
  const res = await call(env, `/backup/${NAME}`, {
    method: 'PUT',
    token: mintToken(),
    headers: { 'content-type': 'application/gzip', 'x-content-sha256': sha(body) },
    body,
  });
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.equal(out.sha256, sha(body));
  assert.equal(out.overwrite, false);

  const stored = env.BUCKET.store.get(`firestore/${NAME}`);
  assert.ok(stored, 'the object exists');
  assert.equal(stored.customMetadata.sha256, sha(body));
  assert.equal(stored.customMetadata.uploaded_by, REPO);

  const meta = JSON.parse(env.BUCKET.store.get(`meta/${NAME}.json`).body.toString('utf8'));
  assert.equal(meta.sha256, sha(body));
  assert.equal(meta.size, body.byteLength);

  const ops = [...env.BUCKET.store.keys()].filter((k) => k.startsWith('ops/'));
  assert.equal(ops.length, 1);
  assert.equal(JSON.parse(env.BUCKET.store.get(ops[0]).body.toString('utf8')).result, 'stored');
});

test('a second upload to the same name is refused, and allowed only when asked for explicitly', async () => {
  const env = envWithBucket();
  const body = Buffer.from('first');
  const put = (extra = {}) =>
    call(env, `/backup/${NAME}`, {
      method: 'PUT',
      token: mintToken(),
      headers: { 'content-type': 'application/gzip', 'x-content-sha256': sha(body), ...extra },
      body,
    });

  assert.equal((await put()).status, 200);
  const refused = await put();
  assert.equal(refused.status, 409, 'a stored dump cannot be replaced silently');

  const replacement = Buffer.from('second, different bytes');
  const allowed = await call(env, `/backup/${NAME}`, {
    method: 'PUT',
    token: mintToken(),
    headers: {
      'content-type': 'application/gzip',
      'x-content-sha256': sha(replacement),
      'x-allow-overwrite': 'true',
    },
    body: replacement,
  });
  assert.equal(allowed.status, 200);
  assert.equal((await allowed.json()).overwrite, true);
  assert.equal(env.BUCKET.store.get(`firestore/${NAME}`).customMetadata.sha256, sha(replacement));

  const ops = [...env.BUCKET.store.keys()]
    .filter((k) => k.startsWith('ops/'))
    .map((k) => JSON.parse(env.BUCKET.store.get(k).body.toString('utf8')))
    .map((e) => e.result)
    .sort();
  assert.deepEqual(ops, ['overwritten', 'refused-existing', 'stored']);
});

// ---- read back ---------------------------------------------------------------------------------
test('reading a dump hands back the hash that was stored', async () => {
  const env = envWithBucket();
  const body = Buffer.from('dump bytes');
  await call(env, `/backup/${NAME}`, {
    method: 'PUT',
    token: mintToken(),
    headers: { 'content-type': 'application/gzip', 'x-content-sha256': sha(body) },
    body,
  });
  const res = await call(env, `/backup/${NAME}`, { token: mintToken() });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-stored-sha256'), sha(body));
  assert.equal(Buffer.from(await res.arrayBuffer()).toString('utf8'), 'dump bytes');
});

test('the listing does not leak metadata or ops objects', async () => {
  const env = envWithBucket();
  const body = Buffer.from('dump bytes');
  await call(env, `/backup/${NAME}`, {
    method: 'PUT',
    token: mintToken(),
    headers: { 'content-type': 'application/gzip', 'x-content-sha256': sha(body) },
    body,
  });
  const res = await call(env, '/list', { token: mintToken() });
  const out = await res.json();
  assert.equal(out.objects.length, 1);
  assert.equal(out.objects[0].key, `firestore/${NAME}`);
});

// ---- delete ------------------------------------------------------------------------------------
test('deleting a dump needs an explicit confirmation', async () => {
  const env = envWithBucket();
  const body = Buffer.from('dump bytes');
  await call(env, `/backup/${NAME}`, {
    method: 'PUT',
    token: mintToken(),
    headers: { 'content-type': 'application/gzip', 'x-content-sha256': sha(body) },
    body,
  });

  const refused = await call(env, `/backup/${NAME}`, { method: 'DELETE', token: mintToken() });
  assert.equal(refused.status, 400);
  assert.ok(env.BUCKET.store.has(`firestore/${NAME}`), 'still there');

  const done = await call(env, `/backup/${NAME}`, {
    method: 'DELETE',
    token: mintToken(),
    headers: { 'x-confirm-delete': NAME },
  });
  assert.equal(done.status, 200);
  assert.equal(env.BUCKET.store.has(`firestore/${NAME}`), false);
});

// ---- ops log -----------------------------------------------------------------------------------
test('the ops log reads back newest first', async () => {
  const env = envWithBucket();
  const body = Buffer.from('dump bytes');
  await call(env, `/backup/${NAME}`, {
    method: 'PUT',
    token: mintToken(),
    headers: { 'content-type': 'application/gzip', 'x-content-sha256': sha(body) },
    body,
  });
  await new Promise((r) => setTimeout(r, 5)); // two writes in the same millisecond are concurrent, not ordered
  await call(env, '/list', { token: 'not-a-token' }); // a refusal is logged too

  const res = await call(env, '/ops?limit=10', { token: mintToken() });
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.equal(out.count, 2);
  assert.equal(out.entries[0].op, 'auth-failed', 'newest entry first');
  assert.equal(out.entries[1].result, 'stored');
});
