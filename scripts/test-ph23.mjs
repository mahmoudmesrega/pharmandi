// PH-23 / PH-25: the CV access matrix, including a grant being revoked and coming back.
//   node /tmp/ph23.mjs <rules file> <port> <label>
import { spawn } from 'node:child_process';
/* 31 Dec 2026: /tmp/rep was a scratch copy on one machine; the rules are the repo's own. */
const RULES = process.argv[2] || new URL('../firebase/firestore.rules', import.meta.url).pathname;
const PORT = process.argv[3] || '8091';
const LABEL = process.argv[4] || 'rules';
const PROJ = 'pharmandi', FS = 'http://127.0.0.1:' + PORT;
const BASE = `${FS}/v1/projects/${PROJ}/databases/(default)/documents`;
const doc = `projects/${PROJ}/databases/(default)/documents`;
const emu = spawn('/usr/bin/java', ['-jar', process.env.HOME + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar', '--rules=' + RULES, '--port=' + PORT, '--host=127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function ready() { for (let i = 0; i < 90; i++) { try { const r = await fetch(`${BASE}/zz`); if (r.status < 500) return true; } catch (e) { } await sleep(500); } return false; }
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
function token(uid) { const now = Math.floor(Date.now() / 1000); return b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/' + PROJ, aud: PROJ, sub: uid, user_id: uid, email: uid.toLowerCase() + '@example.test', email_verified: true, iat: now - 60, exp: now + 3600 }) + '.'; }
const OWNER = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const H = t => ({ authorization: 'Bearer ' + t, 'content-type': 'application/json' });
const val = v => typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v };
async function seed(path, fields) { const body = { fields: {} }; for (const [k, v] of Object.entries(fields)) body.fields[k] = val(v); const r = await fetch(`${BASE}/${path}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify(body) }); if (!r.ok) throw new Error('seed ' + path + ' ' + r.status + ' ' + await r.text()); }
async function get(path, uid) { const r = await fetch(`${BASE}/${path}`, { headers: uid ? H(token(uid)) : {} }); return r.status; }
async function setField(path, field, value) { const r = await fetch(`${BASE}/${path}?updateMask.fieldPaths=${field}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { [field]: val(value) } }) }); if (!r.ok) throw new Error('patch ' + path + ' ' + r.status); }
async function list(path, uid) { const r = await fetch(`${BASE}/${path}`, { headers: uid ? H(token(uid)) : {} }); return r.status; }

await ready();
/* 31 Dec 2026: this matrix was written for the model before the seal became the only key. It seeded a
   grant and a paid plan and expected both to open a CV; the rules have not had a grant path since
   809f140f ("cvGrant removed") and cvAccess() is signedIn() && notSuspended() && goldSealed(). The
   fixtures now build the seal the way the site writes it - a card claiming a slug, the owner row for
   that slug, and the yellow badge on the company document - and the matrix asserts what the rules say
   today, including that the old grant and the plan open nothing at all. */
await seed('admins/ADM', {});
const seal = async (uid, slug, extra = {}) => {
  await seed('accounts/' + uid, { plan: 'basic', verified: true, suspended: false, company: slug, ...extra });
  await seed('companyCards/' + uid, { claimCompany: slug });
  await seed('companyOwners/' + slug, { approvedUid: uid });
  await seed('companies/' + slug, { name: slug, badge: 'yellow' });
};
await seal('SEALED', 'sealed-co');
await seal('SUS', 'sus-co', { suspended: true, suspendReason: 'x' });
/* the old shapes, kept on purpose: they must open nothing */
await seed('accounts/GRANTED', { plan: 'basic', verified: true, suspended: false, cvGrant: true, company: 'Granted Co' });
await seed('accounts/PREM', { plan: 'premium', verified: true, suspended: false, company: 'Premium Co' });
await seed('accounts/UNV', { plan: 'premium', verified: false, suspended: false, company: 'Unverified Co' });
await seed('accounts/CAND', { plan: 'free', verified: true, suspended: false, company: '' });
await seed('cvs/C1', { applicantUid: 'CAND', name: 'Candidate One', status: 'approved', cvUrl: '', qual: 'pharmacy', gov: 'cairo', exp: '3', role: 'r', expText: 'e', day: '2026-12-31', dayStart: '2026-12-31T00:00:00Z', ts: '2026-12-31T00:00:00Z' });
await seed('cvs/C2', { applicantUid: 'CAND', name: 'Candidate Two', status: 'pending', cvUrl: '', qual: 'pharmacy', gov: 'cairo', exp: '3', role: 'r', expText: 'e', day: '2026-12-31', dayStart: '2026-12-31T00:00:00Z', ts: '2026-12-31T00:00:00Z' });
await seed('cvs/C3', { applicantUid: 'CAND', name: 'Candidate Three', status: 'hidden', cvUrl: '', qual: 'pharmacy', gov: 'cairo', exp: '3', role: 'r', expText: 'e', day: '2026-12-31', dayStart: '2026-12-31T00:00:00Z', ts: '2026-12-31T00:00:00Z' });
await seed('cvs_private/C1', { applicantUid: 'CAND', email: 'c@example.test', phone: '+201000000000', cvName: 'cv.pdf', cvUrl: '' });
await seed('applications/A1', { applicantUid: 'CAND', applicantName: 'Candidate One', job: 'Pharmacist', co: 'sealed-co', cv: 'cv.pdf', cvUrl: '', ts: 'x' });

const rows = [];
const rec = (n, s, e) => rows.push({ n, s, e, g: s === 200 ? 'ALLOW' : 'DENY' });

// --- the seal is the key, and it is the only one
rec('a sealed company reads an approved CV', await get('cvs/C1', 'SEALED'), 'ALLOW');
rec('a sealed company reads a CV that is still pending', await get('cvs/C2', 'SEALED'), 'ALLOW');
rec('a sealed company does not read a hidden CV', await get('cvs/C3', 'SEALED'), 'DENY');
rec('a sealed company reads the contact record of a live CV', await get('cvs_private/C1', 'SEALED'), 'ALLOW');
/* a list is refused even to a sealed company: the read rule tests resource.data.status, and Firestore
   cannot prove an unfiltered query against a per-document condition. The page asks for the rows it
   needs instead of sweeping the collection, which is the behaviour worth keeping. */
rec('a sealed company cannot sweep the whole CV collection', await list('cvs', 'SEALED'), 'DENY');
rec('a company holding the old grant and no seal reads nothing', await get('cvs/C1', 'GRANTED'), 'DENY');
rec('a Premium plan with no seal reads nothing', await get('cvs/C1', 'PREM'), 'DENY');
rec('a company Pharmandi never verified reads nothing', await get('cvs/C1', 'UNV'), 'DENY');
rec('a suspended company carrying the seal reads nothing', await get('cvs/C1', 'SUS'), 'DENY');
rec('a signed-out visitor reads nothing', await get('cvs/C1', null), 'DENY');
rec('the candidate reads their own contact record', await get('cvs_private/C1', 'CAND'), 'ALLOW');
rec('a sealed company does not read an application record', await get('applications/A1', 'SEALED'), 'DENY');
rec('a sealed company does not list applications', await list('applications', 'SEALED'), 'DENY');

// --- the seal goes away, and the very next read is refused; and it comes back
await setField('companies/sealed-co', 'badge', '');
rec('after the seal is removed the approved CV is refused', await get('cvs/C1', 'SEALED'), 'DENY');
await setField('companies/sealed-co', 'badge', 'yellow');
rec('when the seal returns the approved CV opens again', await get('cvs/C1', 'SEALED'), 'ALLOW');

// --- suspension and reinstatement, with the seal held throughout
await setField('accounts/SUS', 'suspended', false);
rec('a company reinstated after suspension opens the CV', await get('cvs/C1', 'SUS'), 'ALLOW');

emu.kill('SIGKILL');
let pass = 0;
console.log('== ' + LABEL);
for (const r of rows) { const ok = r.g === r.e; if (ok) pass++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.n}  expected ${r.e}  actual ${r.g} (${r.s})`); }
console.log(`${pass}/${rows.length} passed`);
process.exit(pass === rows.length ? 0 : 1);
