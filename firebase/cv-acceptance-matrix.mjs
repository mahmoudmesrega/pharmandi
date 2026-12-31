/* Section E acceptance matrix, run against the real firestore.rules in the Firestore emulator.
   28 Dec 2026. Synthetic records only; nothing here touches a live project.

   The emulator jar takes the rules file directly (--rules), so this needs java and the emulator jar and
   NOT the Firebase CLI, which this environment does not have:
     java -jar ~/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar --rules firebase/firestore.rules
   Override the jar with FIREBASE_JAR, and the port with EMU_PORT.

   Cases: who may read an approved CV, who may not read a pending one, the blue seal, a suspended company,
   the applicant's own row, a stranger, signed out, the admin; then a cross-account delete (refused), the
   owner's delete with the counter moving in the same batch (allowed, counter -1 exactly), and a replay
   (refused, so the counter cannot move twice).
*/
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
const JAR = process.env.FIREBASE_JAR || (process.env.HOME + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar');
const PORT = Number(process.env.EMU_PORT || 8091), PROJECT = 'demo-pharmandi', FS = `http://127.0.0.1:${PORT}`;
const BASE = `${FS}/v1/projects/${PROJECT}/databases/(default)/documents`;
const NAME = `projects/${PROJECT}/databases/(default)/documents`;
const emu = spawn('java', ['-jar', JAR, '--port', String(PORT), '--project_id', PROJECT, '--rules', new URL('../firebase/firestore.rules', import.meta.url).pathname], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; emu.stdout.on('data', d => log += d); emu.stderr.on('data', d => log += d);
const up = async () => { try { return !!(await fetch(`${FS}/`)).status; } catch { return false; } };
for (let i = 0; i < 80; i++) { await sleep(400); if (await up()) break; }
if (!await up()) { console.log('EMULATOR NOT UP\n' + log.slice(-600)); process.exit(1); }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (uid, extra = {}) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, iat: 1, exp: 9999999999, ...extra })}.`;
const A = token('uidA', { email_verified: true });
const C = token('uidC', { email_verified: true });   // gold sealed, verified
const D = token('uidD', { email_verified: true });   // blue seal
const S = token('uidS', { email_verified: true });   // gold sealed but suspended
const B = token('uidB', { email_verified: true });   // plain account
const ADMIN = token('uidAdmin', { email_verified: true });

const seed = async (p, fields) => (await fetch(`${BASE}/${p}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) })).status;
const get = async (p, tok) => { const h = {}; if (tok) h.Authorization = 'Bearer ' + tok; return (await fetch(`${BASE}/${p}`, { headers: h })).status; };
const commit = async (writes, tok) => { const r = await fetch(`${FS}/v1/projects/${PROJECT}/databases/(default)/documents:commit`, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }) }); if (r.status >= 400) console.log('   commit body:', (await r.text()).slice(0, 300).replace(/\s+/g, ' ')); return r.status; };

const results = [];
const check = (name, got, want) => { const ok = got === want; results.push({ name, ok, got, want }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} (got ${got}, want ${want})`); };

// --- synthetic data
await seed('accounts/uidC', { verified: { booleanValue: true }, suspended: { booleanValue: false } });
await seed('companyCards/uidC', { claimCompany: { stringValue: 'acme' } });
await seed('companies/acme', { badge: { stringValue: 'yellow' }, sealUntil: { integerValue: '0' } });
await seed('companyOwners/acme', { approvedUid: { stringValue: 'uidC' } });
await seed('accounts/uidD', { verified: { booleanValue: true }, suspended: { booleanValue: false } });
await seed('companyCards/uidD', { claimCompany: { stringValue: 'beta' } });
await seed('companies/beta', { badge: { stringValue: 'blue' }, sealUntil: { integerValue: '0' } });
await seed('companyOwners/beta', { approvedUid: { stringValue: 'uidD' } });
await seed('accounts/uidS', { verified: { booleanValue: true }, suspended: { booleanValue: true } });
await seed('companyCards/uidS', { claimCompany: { stringValue: 'acme' } });
await seed('admins/uidAdmin', { ts: { integerValue: '1' } });
await seed('cvs/cvApproved', { applicantUid: { stringValue: 'uidA' }, status: { stringValue: 'approved' }, qual: { stringValue: 'pharmacy' } });
await seed('cvs/cvPending', { applicantUid: { stringValue: 'uidA' }, status: { stringValue: 'pending' }, qual: { stringValue: 'pharmacy' } });
await seed('cvs_private/cvApproved', { applicantUid: { stringValue: 'uidA' }, cvUrl: { stringValue: '' } });
await seed('cv_stats/pharmacy', { n: { integerValue: '5' } });

// --- reads
check('sealed verified company reads another applicant approved CV', await get('cvs/cvApproved', C), 200);
check('sealed verified company cannot read a pending CV', await get('cvs/cvPending', C), 403);
check('blue seal reads nothing', await get('cvs/cvApproved', D), 403);
check('suspended sealed company reads nothing', await get('cvs/cvApproved', S), 403);
check('applicant reads own pending CV', await get('cvs/cvPending', A), 200);
check('another account reads neither', await get('cvs/cvApproved', B), 403);
check('signed out reads nothing', await get('cvs/cvApproved', null), 403);
check('admin reads the pending CV', await get('cvs/cvPending', ADMIN), 200);

// --- deletes
const delBatch = (id) => ([
  { delete: `${BASE}/cvs/${id}` },
  { delete: `${BASE}/cvs_private/${id}` },
  { update: `${BASE}/cv_stats/pharmacy`, updateTransforms: [{ fieldPath: 'n', increment: { integerValue: '-1' } }] },
  { update: `${BASE}/cv_stats_private/pharmacy`, updateTransforms: [{ fieldPath: 'via', setToServerValue: 'REQUEST_TIME' }] },
]);
// the rules want the private doc to carry the CV id in 'via', not a timestamp; write it plainly
const delBatch2 = (id) => ([
  { delete: `${NAME}/cvs/${id}` },
  { delete: `${NAME}/cvs_private/${id}` },
  { transform: { document: `${NAME}/cv_stats/pharmacy`, fieldTransforms: [{ fieldPath: 'n', increment: { integerValue: '-1' } }] } },
  { update: { name: `${NAME}/cv_stats_private/pharmacy`, fields: { via: { stringValue: id } } } },
]);
check('another account cannot delete my CV', await commit(delBatch2('cvApproved'), B), 403);
check('the owner deletes their own CV and the counter moves in the same batch', await commit(delBatch2('cvApproved'), A), 200);
const after = await (await fetch(`${BASE}/cv_stats/pharmacy`, { headers: { Authorization: 'Bearer owner' } })).json();
check('the public counter went down by exactly one', Number(after.fields.n.integerValue), 4);
check('replaying the same delete cannot move the counter again', await commit(delBatch2('cvApproved'), A), 403);

emu.kill('SIGTERM');
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} cases pass`);
process.exit(failed.length ? 1 : 0);
