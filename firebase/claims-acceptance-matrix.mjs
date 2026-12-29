/* Phase Two acceptance matrix (AUD-08, NEW-02, AUD-22), run against the real firestore.rules in the
   Firestore emulator. 28 Dec 2026. Synthetic records only.
   Run: node firebase/claims-acceptance-matrix.mjs   (java + the cached emulator jar; FIREBASE_JAR / EMU_PORT)
   Covers companyClaims, adCaps and capRequests: who may create, who may read, who may moderate, and the
   AUD-08 hole where an account could reset its own pending counter. */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const JAR = process.env.FIREBASE_JAR || (process.env.HOME + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar');
const PORT = Number(process.env.EMU_PORT || 8094), PROJECT = 'demo-pharmandi';
const FS = `http://127.0.0.1:${PORT}`;
const NAME = `projects/${PROJECT}/databases/(default)/documents`;
const BASE = `${FS}/v1/${NAME}`;
const RULES = new URL('../firebase/firestore.rules', import.meta.url).pathname;

const emu = spawn('java', ['-jar', JAR, '--port', String(PORT), '--project_id', PROJECT, '--rules', RULES], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; emu.stdout.on('data', (d) => log += d); emu.stderr.on('data', (d) => log += d);
const up = async () => { try { return !!(await fetch(`${FS}/`)).status; } catch { return false; } };
for (let i = 0; i < 80; i++) { await sleep(400); if (await up()) break; }
if (!await up()) { console.log('EMULATOR NOT UP\n' + log.slice(-600)); process.exit(1); }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (uid, extra = {}) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, iat: 1, exp: 9999999999, ...extra })}.`;
const A = token('uidA', { email_verified: true });
const B = token('uidB', { email_verified: true });
const ADMIN = token('uidAdmin', { email_verified: true });

const results = [];
const check = (name, got, want) => { const ok = got === want; results.push({ ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} (got ${got}, want ${want})`); };
const seed = async (p, fields) => (await fetch(`${BASE}/${p}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) })).status;
const get = async (p, tok) => (await fetch(`${BASE}/${p}`, { headers: tok ? { Authorization: 'Bearer ' + tok } : {} })).status;
const list = async (p, tok) => (await fetch(`${BASE}/${p}`, { headers: tok ? { Authorization: 'Bearer ' + tok } : {} })).status;
const commit = async (writes, tok) => {
  const r = await fetch(`${FS}/v1/${NAME}:commit`, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }) });
  if (r.status >= 400 && process.env.SHOW_ERRORS) console.log('   body:', (await r.text()).slice(0, 400).replace(/\s+/g, ' '));
  return r.status;
};
const s = (v) => ({ stringValue: v });
const i = (v) => ({ integerValue: String(v) });
const SERVER_TIME = { setToServerValue: 'REQUEST_TIME' };

await seed('admins/uidAdmin', { ts: i(1) });
await seed('accounts/uidA', { verified: { booleanValue: true }, suspended: { booleanValue: false } });
await seed('accounts/uidB', { verified: { booleanValue: true }, suspended: { booleanValue: false } });
await seed('adCaps/uidA', { pending: i(3), cap: i(20) });

// --- companyClaims
/* 29 Dec 2026: the claim gained the confirmed-work-address fields (confirmToken, companyDomain,
   domainMatch) after this matrix was written, so a payload without them is refused by the field
   whitelist and the required-field checks. The matrix now carries what a real claim carries. */
const TOKEN = 'c'.repeat(32);
const claimFields = (uid, status = 'pending', slug = 'acme') => ({
  slug: s(slug), companyName: s('Acme'), uid: s(uid), googleEmail: s('a@example.com'),
  workEmail: s('a@acme.example'), workEmailDomain: s('acme.example'), name: s('A'), role: s('manager'),
  status: s(status), reviewedBy: s(''), reviewNote: s(''),
  confirmToken: s(TOKEN), companyDomain: s('acme.example'), domainMatch: { booleanValue: true },
});
const claimWrite = (cid, uid, status, slug = 'acme') => ([{
  update: { name: `${NAME}/companyClaims/${cid}`, fields: claimFields(uid, status, slug) },
  updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
}]);
check('claimant creates their own pending claim', await commit(claimWrite('uidA__acme', 'uidA'), A), 200);
check('claimant cannot create a claim in another account name', await commit(claimWrite('uidB__acme', 'uidB'), A), 403);
check('claimant cannot create a claim already marked approved', await commit(claimWrite('uidA__other', 'uidA', 'approved'), A), 403);
check('claimant cannot approve their own claim', await commit([{
  update: { name: `${NAME}/companyClaims/uidA__acme`, fields: { status: s('approved'), reviewedBy: s('uidA'), reviewNote: s('') } }, updateMask: { fieldPaths: ['status','reviewedBy','reviewNote'] },
  updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
}], A), 403);
/* 29 Dec 2026, his design: the mail carries a six digit code, not a link. The record is written by
   the worker (service account) and is the thing that makes a short code safe: unreadable by the
   claimant, expiring, five tries. */
const CODE = '482913';
const FUTURE = { timestampValue: '2099-01-01T00:00:00Z' };
const PAST = { timestampValue: '2020-01-01T00:00:00Z' };
const codeDoc = (claimId, extra = {}) => ({ claimId: s(claimId), uid: s('uidA'), code: s(CODE),
  expiresAt: FUTURE, attempts: i(0), confirmedAt: { nullValue: null }, ...extra });
const now = [{ fieldPath: 'lastTryAt', setToServerValue: 'REQUEST_TIME' }];
const confNow = [{ fieldPath: 'confirmedAt', setToServerValue: 'REQUEST_TIME' }];

// uidA__beta walks the code path: one try, a wrong code, a stranger, then the right code
await seed('claimConfirmations/uidA__beta', codeDoc('uidA__beta'));
check('the claimant cannot read the mailed code', await get('claimConfirmations/uidA__beta', A), 403);
check('the claimant records an attempt', await commit([{
  update: { name: `${NAME}/claimConfirmations/uidA__beta`, fields: { attempts: i(1) } },
  updateMask: { fieldPaths: ['attempts'] }, updateTransforms: now,
}], A), 200);
check('a wrong code is refused', await commit([{
  update: { name: `${NAME}/claimConfirmations/uidA__beta`, fields: { code: s('000000') } },
  updateMask: { fieldPaths: ['code'] }, updateTransforms: confNow,
}], A), 403);
check('a stranger cannot confirm the claim', await commit([{
  update: { name: `${NAME}/claimConfirmations/uidA__beta`, fields: { code: s(CODE) } },
  updateMask: { fieldPaths: ['code'] }, updateTransforms: confNow,
}], B), 403);
check('the right code confirms the claim', await commit([{
  update: { name: `${NAME}/claimConfirmations/uidA__beta`, fields: { code: s(CODE) } },
  updateMask: { fieldPaths: ['code'] }, updateTransforms: confNow,
}], A), 200);
check('a confirmed code cannot be confirmed again', await commit([{
  update: { name: `${NAME}/claimConfirmations/uidA__beta`, fields: { code: s(CODE) } },
  updateMask: { fieldPaths: ['code'] }, updateTransforms: confNow,
}], A), 403);

await seed('claimConfirmations/uidA__delta', codeDoc('uidA__delta', { expiresAt: PAST }));
check('an expired code is refused', await commit([{
  update: { name: `${NAME}/claimConfirmations/uidA__delta`, fields: { code: s(CODE) } },
  updateMask: { fieldPaths: ['code'] }, updateTransforms: confNow,
}], A), 403);

await seed('claimConfirmations/uidA__gamma', codeDoc('uidA__gamma', { attempts: i(5) }));
check('a claim with five tries spent refuses the right code', await commit([{
  update: { name: `${NAME}/claimConfirmations/uidA__gamma`, fields: { code: s(CODE) } },
  updateMask: { fieldPaths: ['code'] }, updateTransforms: confNow,
}], A), 403);
check('a claim with five tries spent cannot record another attempt', await commit([{
  update: { name: `${NAME}/claimConfirmations/uidA__gamma`, fields: { attempts: i(6) } },
  updateMask: { fieldPaths: ['attempts'] }, updateTransforms: now,
}], A), 403);

// the approval needs a confirmed record: uidA__zeta has a claim and an unconfirmed code
await commit(claimWrite('uidA__zeta', 'uidA', 'pending', 'zeta'), A);
await seed('claimConfirmations/uidA__zeta', codeDoc('uidA__zeta'));
check('the admin cannot approve a claim with no confirmed record', await commit([{
  update: { name: `${NAME}/companyClaims/uidA__zeta`, fields: { status: s('approved'), reviewedBy: s('uidAdmin'), reviewNote: s('ok') } },
  updateMask: { fieldPaths: ['status','reviewedBy','reviewNote'] },
  updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
}], ADMIN), 403);

// the approval the rest of the matrix uses, on a claim whose code was confirmed
await seed('claimConfirmations/uidA__acme', codeDoc('uidA__acme', { confirmedAt: { timestampValue: '2026-12-29T00:00:00Z' } }));
check('a stranger cannot read the claim', await get('companyClaims/uidA__acme', B), 403);
check('the claimant reads their own claim', await get('companyClaims/uidA__acme', A), 200);
check('a stranger cannot list claims', await list('companyClaims', B), 403);
check('the admin lists claims', await list('companyClaims', ADMIN), 200);

// --- adCaps (AUD-08)
check('an account reads its own caps', await get('adCaps/uidA', A), 200);
check('another account cannot read those caps', await get('adCaps/uidA', B), 403);
check('an account cannot reset its own pending counter', await commit([{
  update: { name: `${NAME}/adCaps/uidA`, fields: { pending: i(0), cap: i(20), ad: s('ad1') } },
}], A), 403);
check('an account cannot raise its own cap', await commit([{
  update: { name: `${NAME}/adCaps/uidA`, fields: { pending: i(3), cap: i(999), ad: s('ad1') } },
}], A), 403);
check('the admin sets a cap', await commit([{
  update: { name: `${NAME}/adCaps/uidA`, fields: { pending: i(3), cap: i(40) } }, updateMask: { fieldPaths: ['pending','cap'] },
  updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }],
}], ADMIN), 200);

// --- capRequests
check('a company asks for a higher cap in its own name', await commit([{
  update: { name: `${NAME}/capRequests/uidA`, fields: { company: s('Acme'), uid: s('uidA'), want: i(10), status: s('new') } },
  updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }],
}], A), 200);
check('a company cannot ask in another account name', await commit([{
  update: { name: `${NAME}/capRequests/uidB`, fields: { company: s('Beta'), uid: s('uidB'), want: i(10), status: s('new') } },
  updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }],
}], A), 403);
check('a company cannot approve its own request', await commit([{
  update: { name: `${NAME}/capRequests/uidA`, fields: { status: s('approved'), decidedBy: s('uidA') } }, updateMask: { fieldPaths: ['status','decidedBy'] },
  updateTransforms: [{ fieldPath: 'decidedAt', setToServerValue: 'REQUEST_TIME' }],
}], A), 403);
check('the admin approves the request', await commit([{
  update: { name: `${NAME}/capRequests/uidA`, fields: { status: s('approved'), decidedBy: s('uidAdmin') } }, updateMask: { fieldPaths: ['status','decidedBy'] },
  updateTransforms: [{ fieldPath: 'decidedAt', setToServerValue: 'REQUEST_TIME' }],
}], ADMIN), 200);
check('another company cannot read that request', await get('capRequests/uidA', B), 403);

emu.kill('SIGTERM');
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} cases pass`);
process.exit(failed ? 1 : 0);
