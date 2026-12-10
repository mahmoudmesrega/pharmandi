// Proves the CV file endpoint against the real Worker code, not a picture of it.
//
//   node workers/pharmandi-upload/cv-file-access.test.mjs
//
// The module under test is workers/pharmandi-upload/worker.js exactly as deployed. Everything it
// talks to is stubbed: the Google JWKS, the token lookup, Firestore's admins/accounts documents and
// the runQuery behind cvApprovedFor. Tokens are real RS256 JWTs signed with a key generated here, so
// authUser's verification path runs for real.
//
// The stubs are deliberately generous in one direction: runQuery always answers "yes, an approved CV
// points at this file", and accounts always answer "verified: true". So every DENY below is the
// Worker refusing on its own authority, not the Firestore rules refusing on its behalf. That is the
// point of the test: before the fix the route asked only whether the caller was verified, and the
// rules were doing all the work.
import { generateKeyPairSync, createSign } from 'node:crypto';
import worker from './worker.js';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };

const b64url = (buf) => Buffer.from(buf).toString('base64url');
function token(uid, { verified = true } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', kid: 'test-key', typ: 'JWT' }));
  const body = b64url(JSON.stringify({
    aud: 'pharmandi', iss: 'https://securetoken.google.com/pharmandi',
    sub: uid, user_id: uid, email_verified: verified, iat: now - 5, exp: now + 3600,
  }));
  const s = createSign('RSA-SHA256'); s.update(head + '.' + body);
  return head + '.' + body + '.' + b64url(s.sign(privateKey));
}

// The account rows each case runs against. `verified: true` everywhere, on purpose.
const ACCOUNTS = {
  plususer: { plan: 'plus', verified: true },
  granteduser: { plan: 'premium', cvGrant: true, verified: true },
  ungranteduser: { plan: 'premium', verified: true },
  basicuser: { plan: 'basic', verified: true },
  basicgranted: { plan: 'basic', cvGrant: true, verified: true },
};

function accountFields(uid) {
  const a = ACCOUNTS[uid] || {};
  const f = {};
  if (a.plan) f.plan = { stringValue: a.plan };
  if (a.verified !== undefined) f.verified = { booleanValue: a.verified };
  if (a.cvGrant !== undefined) f.cvGrant = { booleanValue: a.cvGrant };
  return f;
}

const realFetch = globalThis.fetch;
let approvedQuery = true;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  const ok = (obj, status = 200) => ({ ok: status < 400, status, json: async () => obj, text: async () => JSON.stringify(obj) });
  if (url.startsWith('https://www.googleapis.com/robot/v1/metadata/jwk')) return ok({ keys: [jwk] });
  if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) return ok({ users: [{ disabled: false }] });
  const admins = url.match(/documents\/admins\/([^/?]+)/);
  if (admins) return ok({ error: 'not found' }, 404);
  const accounts = url.match(/documents\/accounts\/([^/?]+)/);
  if (accounts) return ok({ fields: accountFields(accounts[1]) });
  if (url.endsWith(':runQuery')) {
    return ok(approvedQuery ? [{ document: { name: 'projects/pharmandi/databases/(default)/documents/cvs/cv1' } }] : []);
  }
  return ok({ error: 'unstubbed ' + url }, 500);
};

const env = {
  BUCKET: {
    async get() { return { body: new Uint8Array([37, 80, 68, 70]), size: 4, httpMetadata: { contentType: 'application/pdf' } }; },
  },
};
const ORIGIN = 'https://pharmandi-upload.pharmandi9.workers.dev';
const FILE = '/file/cv/cand1/abc123.pdf';

async function hit(who, extra = {}) {
  const headers = {};
  if (who) headers.Authorization = 'Bearer ' + token(who);
  const res = await worker.fetch(new Request(ORIGIN + FILE, { headers }), env);
  return { status: res.status, body: await res.text() };
}

let pass = 0, fail = 0;
async function expect(name, who, want, opts = {}) {
  approvedQuery = opts.approved !== false;
  const r = await hit(who);
  const got = r.status;
  const ok = got === want;
  if (ok) pass++; else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}\n      GET ${FILE}${who ? '  as ' + who : '  signed out'} -> ${got} ${r.body.slice(0, 60)}`);
}

await expect('Premium Plus reads an approved CV file', 'plususer', 200);
await expect('Premium with the grant reads an approved CV file', 'granteduser', 200);
// Owner rule of 10 Dec, the current one: Premium and Premium Plus open the CVs by themselves, and a
// grant counts on any row. These three lines are the matrix the deployed Firestore rules enforce.
await expect('Premium without the grant reads an approved CV file', 'ungranteduser', 200);
await expect('Basic with the grant reads an approved CV file', 'basicgranted', 200);
await expect('Basic without the grant is refused', 'basicuser', 403);
await expect('a signed-out request is refused', null, 403);
await expect('a granted company is refused when the CV is not approved', 'granteduser', 403, { approved: false });

globalThis.fetch = realFetch;
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
