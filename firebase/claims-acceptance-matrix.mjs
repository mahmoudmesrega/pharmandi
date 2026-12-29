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
// the mailed confirmation the approval rule requires
await seed('claimConfirmations/' + TOKEN, { confirmedAt: { timestampValue: '2026-12-29T00:00:00Z' } });
check('admin approves the claim', await commit([{
  update: { name: `${NAME}/companyClaims/uidA__acme`, fields: { status: s('approved'), reviewedBy: s('uidAdmin'), reviewNote: s('ok') } }, updateMask: { fieldPaths: ['status','reviewedBy','reviewNote'] },
  updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
}], ADMIN), 200);
// --- rejection, then the claimant's own resubmission (NEW-03, 29 Dec 2026)
check('claimant files a second claim', await commit(claimWrite('uidA__beta', 'uidA', 'pending', 'beta'), A), 200);
check('admin rejects the second claim', await commit([{
  update: { name: `${NAME}/companyClaims/uidA__beta`, fields: { status: s('rejected'), reviewedBy: s('uidAdmin'), reviewNote: s('not on the company domain') } },
  updateMask: { fieldPaths: ['status','reviewedBy','reviewNote'] },
  updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
}], ADMIN), 200);
check('claimant resubmits their rejected claim', await commit([{
  update: { name: `${NAME}/companyClaims/uidA__beta`, fields: { ...claimFields('uidA','pending','beta'), reviewedAt: { nullValue: null } } },
  updateMask: { fieldPaths: ['status','reviewedBy','reviewNote','workEmail','workEmailDomain','companyDomain','domainMatch','confirmToken','companyName','name','role','reviewedAt'] },
  updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
}], A), 200);
// --- the approval's badge half: card binding, page badge, owner row, in the same batch
await seed('companies/acme', { name: s('Acme'), verified: { booleanValue: true } });
await seed('companyCards/uidA', { name: s('Acme card'), listed: { booleanValue: false } });
check('a claimant cannot give itself the badge', await commit([{
  update: { name: `${NAME}/companies/acme`, fields: { name: s('Acme'), verified: { booleanValue: true }, badge: s('yellow') } },
  updateMask: { fieldPaths: ['badge'] },
}], A), 403);
check('the admin approval writes claim, card, page badge and owner in one batch', await commit([
  { update: { name: `${NAME}/companyClaims/uidA__acme`, fields: { status: s('approved'), reviewedBy: s('uidAdmin'), reviewNote: s('ok') } },
    updateMask: { fieldPaths: ['status','reviewedBy','reviewNote'] },
    updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] },
  { update: { name: `${NAME}/companyCards/uidA`, fields: { name: s('Acme card'), claimState: s('approved'), claimCompany: s('acme'), listed: { booleanValue: true } } },
    updateMask: { fieldPaths: ['claimState','claimCompany','listed'] } },
  { update: { name: `${NAME}/companies/acme`, fields: { name: s('Acme'), verified: { booleanValue: true }, badge: s('yellow') } },
    updateMask: { fieldPaths: ['badge'] } },
  { update: { name: `${NAME}/companyOwners/acme`, fields: { approvedUid: s('uidA') } } },
], ADMIN), 200);
check('the page badge is public to read', await get('companies/acme', null), 200);
check('a stranger cannot read the owner row', await get('companyOwners/acme', B), 403);
check('the claimant cannot bind its own card to a page', await commit([{
  update: { name: `${NAME}/companyCards/uidA`, fields: { name: s('Acme card'), claimState: s('approved'), claimCompany: s('acme'), listed: { booleanValue: true } } },
  updateMask: { fieldPaths: ['claimState','claimCompany','listed'] },
}], A), 403);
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
