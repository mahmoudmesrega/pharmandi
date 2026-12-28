// 29 Dec 2026: NEW-03. A claimant whose claim was rejected can resubmit it; nobody else can.
//
// Runs on throwaway emulators with the repo's rules and the exact claim object the page writes.
//   1. the first claim is accepted (create)
//   2. the admin rejects it
//   3. the same claimant resubmits it and the write is accepted, back to pending
//   4. another account's attempt to resubmit it is refused
//   5. a claimant cannot move a pending claim this way (only a rejected one)
//   6. the admin approval path still works afterwards
//
//   node firebase/claim-resubmit-e2e.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const FS = 'http://127.0.0.1:8085';
const AUTH = 'http://127.0.0.1:9099';
const PROJECT = 'demo-pharmandi';
const SLUG = 'adwia-pharmaceuticals';
const results = [];
const check = (n, ok, d = '') => { results.push({ n, ok, d }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' | ' + d : ''}`); };

mkdirSync('/tmp/emu', { recursive: true });
copyFileSync('firebase/firestore.rules', '/tmp/emu/firestore.rules');
writeFileSync('/tmp/emu/firebase.json', JSON.stringify({ firestore: { rules: 'firestore.rules' }, emulators: { auth: { port: 9099 }, firestore: { port: 8085 }, ui: { enabled: false } }, projectId: PROJECT }));

const emu = spawn(process.env.FIREBASE_BIN || `${process.env.HOME}/.npm-global/bin/firebase`,
  ['emulators:start', '--only', 'firestore,auth', '--project', PROJECT, '--config', '/tmp/emu/firebase.json'],
  { cwd: '/tmp/emu', stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
emu.stdout.on('data', (d) => { log += d; }); emu.stderr.on('data', (d) => { log += d; });
const up = async (u) => { try { const r = await fetch(u); return !!r.status; } catch (e) { return false; } };
let ready = false;
for (let i = 0; i < 40; i++) { await sleep(500); if (await up(FS) && await up(AUTH)) { ready = true; break; } }
if (!ready) { console.log('EMULATORS DID NOT START\n' + log.slice(-1200)); process.exit(1); }
await sleep(500);

// --- helpers: exactly what the page sends, and a signed-in REST client like the SDK makes
const signUp = async (email, pw) => {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pw, returnSecureToken: true }) });
  const j = await r.json();
  await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ localId: j.localId, emailVerified: true }) });
  // a fresh token after the verification, because the sign-up token was minted before it
  const si = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pw, returnSecureToken: true }) });
  const sj = await si.json();
  return { uid: j.localId, idToken: sj.idToken || j.idToken, email };
};
const signIn = async (email, pw) => {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pw, returnSecureToken: true }) });
  const j = await r.json();
  return { uid: j.localId, idToken: j.idToken, email };
};
const owner = { Authorization: 'Bearer owner' };
const docName = (path) => `projects/${PROJECT}/databases/(default)/documents/${path}`;
const token = () => Array.from({ length: 16 }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0')).join('');
const commit = async (writes, idTok) => {
  const r = await fetch(`${FS}/v1/projects/${PROJECT}/databases/(default)/documents:commit`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + idTok, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes }),
  });
  return { status: r.status, body: (await r.text()).slice(0, 220) };
};
// the claim object exactly as BE.claimSubmit builds it, with server timestamps as the SDK sends them
const claimFields = (uid, email, work, tok) => ({
  slug: { stringValue: SLUG },
  companyName: { stringValue: 'Adwia Pharmaceuticals' },
  confirmToken: { stringValue: tok },
  companyDomain: { stringValue: 'adwia.com' },
  domainMatch: { booleanValue: true },
  uid: { stringValue: uid },
  googleEmail: { stringValue: email.toLowerCase() },
  workEmail: { stringValue: work },
  workEmailDomain: { stringValue: work.split('@')[1] },
  name: { stringValue: 'Sam Claimant' },
  role: { stringValue: 'Regulatory affairs' },
  status: { stringValue: 'pending' },
  reviewedAt: { nullValue: null },
  reviewedBy: { stringValue: '' },
  reviewNote: { stringValue: '' },
});
const TS = [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }];
const create = (uid, tok, idTok) => commit([{
  update: { name: docName(`companyClaims/${uid}__${SLUG}`), fields: claimFields(uid, uid === undefined ? '' : '', '', tok) },
  currentDocument: { exists: false }, updateTransforms: TS,
}], idTok);
const createClaim = (u, tok) => commit([{
  update: { name: docName(`companyClaims/${u.uid}__${SLUG}`), fields: claimFields(u.uid, u.email, u.work, tok) },
  currentDocument: { exists: false }, updateTransforms: TS,
}], u.idToken);
const resubmit = (u, tok, asUser) => commit([{
  update: { name: docName(`companyClaims/${u.uid}__${SLUG}`), fields: claimFields(u.uid, u.email, u.work, tok) },
  updateMask: { fieldPaths: ['slug','companyName','confirmToken','companyDomain','domainMatch','uid','googleEmail','workEmail','workEmailDomain','name','role','status','reviewedAt','reviewedBy','reviewNote'] },
  updateTransforms: TS,
}], (asUser || u).idToken);
const reject = (uid, idTok) => commit([{
  update: { name: docName(`companyClaims/${uid}__${SLUG}`), fields: { status: { stringValue: 'rejected' }, reviewedBy: { stringValue: 'admin' }, reviewNote: { stringValue: 'Not enough evidence' } } },
  updateMask: { fieldPaths: ['status','reviewedBy','reviewNote'] },
  updateTransforms: [{ fieldPath: 'reviewedAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
}], idTok);
const approve = (uid, idTok) => commit([{
  update: { name: docName(`companyClaims/${uid}__${SLUG}`), fields: { status: { stringValue: 'approved' }, reviewedBy: { stringValue: 'admin' } } },
  updateMask: { fieldPaths: ['status','reviewedBy'] },
  updateTransforms: [{ fieldPath: 'reviewedAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
}], idTok);
const setOwner = async (path, fields) => {
  const r = await fetch(`${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, { method: 'PATCH', headers: { ...owner, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  return { status: r.status, body: (await r.text()).slice(0, 160) };
};
const readDoc = async (path) => {
  const r = await fetch(`${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, { headers: owner });
  return r.ok ? (await r.json()) : null;
};
const field = (d, k) => (d && d.fields && d.fields[k]) ? Object.values(d.fields[k])[0] : undefined;

await setOwner(`companies/${SLUG}`, { name: { stringValue: 'Adwia Pharmaceuticals' } });
const A = await signUp('claimant.a@example.org', 'claimpass123Aa!');
const B = await signUp('claimant.b@example.org', 'claimpass123Aa!');
const admin = await signUp('owner@pharmandi.com', 'ownerpass123Aa!');
await setOwner(`admins/${admin.uid}`, { admin: { booleanValue: true } });
const claimId = `companyClaims/${A.uid}__${SLUG}`;

// 1. the first claim is accepted
const tok1 = token();
A.work = 'qa@adwia.com';
const c1 = await createClaim(A, tok1);
check('1. the first claim is accepted', c1.status === 200, c1.status + ' ' + c1.body.slice(0, 140));
const d1 = await readDoc(claimId);
check('1. it reads pending', field(d1, 'status') === 'pending', String(field(d1, 'status')));

// 2. the admin rejects it
const rj = await reject(A.uid, admin.idToken);
check('2. the admin rejects it', rj.status === 200, rj.status + ' ' + rj.body.slice(0, 140));
const d2 = await readDoc(claimId);
check('2. it reads rejected', field(d2, 'status') === 'rejected', String(field(d2, 'status')));

// 3. the same claimant resubmits, with the object a fresh claim carries
const tok2 = token();
const rs = await resubmit(A, tok2);
check('3. the claimant resubmits their own rejected claim', rs.status === 200, rs.status + ' ' + rs.body.slice(0, 160));
const d3 = await readDoc(claimId);
check('3. it is pending again with a new token', field(d3, 'status') === 'pending' && field(d3, 'confirmToken') === tok2, JSON.stringify({ status: field(d3, 'status'), newToken: field(d3, 'confirmToken') === tok2 }).slice(0, 120));
check('3. the review fields are cleared', field(d3, 'reviewedBy') === '' && field(d3, 'reviewNote') === '', JSON.stringify({ by: field(d3, 'reviewedBy'), note: field(d3, 'reviewNote') }).slice(0, 120));

// 4. another account cannot resubmit it
await reject(A.uid, admin.idToken);
B.work = 'qa@other-pharma.com';
const rb = await commit([{
  update: { name: docName(`companyClaims/${A.uid}__${SLUG}`), fields: claimFields(B.uid, B.email, B.work, token()) },
  updateMask: { fieldPaths: ['slug','companyName','confirmToken','companyDomain','domainMatch','uid','googleEmail','workEmail','workEmailDomain','name','role','status','reviewedAt','reviewedBy','reviewNote'] },
  updateTransforms: TS,
}], B.idToken);
check("4. another account's resubmit is refused", rb.status === 403, rb.status + ' ' + rb.body.slice(0, 200));
const d4 = await readDoc(claimId);
check('4. the claim is untouched by that attempt', field(d4, 'status') === 'rejected' && field(d4, 'uid') === A.uid, JSON.stringify({ status: field(d4, 'status'), uid: field(d4, 'uid') === A.uid }).slice(0, 140));

// 5. a pending claim cannot be moved this way
await resubmit(A, token());
const tok3 = token();
const rp = await resubmit(A, tok3);
check('5. a claimant cannot rewrite a pending claim', rp.status === 403, rp.status + ' ' + rp.body.slice(0, 200));
const d5 = await readDoc(claimId);
check('5. the pending claim keeps its token', field(d5, 'status') === 'pending' && field(d5, 'confirmToken') !== tok3, JSON.stringify({ status: field(d5, 'status'), tokenUnchanged: field(d5, 'confirmToken') !== tok3 }).slice(0, 140));

// 6. the admin approval path still works on a resubmitted claim
await reject(A.uid, admin.idToken);
const tokG = token();
const r3 = await resubmit(A, tokG);
check('6. a second rejection can be resubmitted again', r3.status === 200, r3.status + ' ' + r3.body.slice(0, 140));
await commit([{
  update: { name: docName(`claimConfirmations/${tokG}`), fields: { claimId: { stringValue: `${A.uid}__${SLUG}` }, slug: { stringValue: SLUG }, uid: { stringValue: A.uid }, email: { stringValue: A.work }, confirmedAt: { nullValue: null } } },
  currentDocument: { exists: false }, updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
}], A.idToken);
await commit([{
  update: { name: docName(`claimConfirmations/${tokG}`), fields: { confirmedAt: { timestampValue: new Date().toISOString() } } },
  updateMask: { fieldPaths: ['confirmedAt'] },
}], A.idToken);
const ap = await approve(A.uid, admin.idToken);
check('6. the admin approval still works on the resubmitted claim', ap.status === 200, ap.status + ' ' + ap.body.slice(0, 160));
const d6 = await readDoc(claimId);
check('6. it reads approved', field(d6, 'status') === 'approved', String(field(d6, 'status')));

console.log('\nSUMMARY ' + JSON.stringify({ pass: results.filter((r) => r.ok).length, fail: results.filter((r) => !r.ok).length }));
try { emu.kill('SIGINT'); } catch (e) {}
process.exit(results.some((r) => !r.ok) ? 1 : 0);
