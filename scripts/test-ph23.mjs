// PH-23 / PH-25: the CV access matrix, including a grant being revoked and coming back.
//   node /tmp/ph23.mjs <rules file> <port> <label>
const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
import { spawn } from 'node:child_process';
const RULES = process.argv[2] || REPO + '/firebase/firestore.rules';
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
await seed('admins/ADM', {});
await seed('accounts/GRANTED', { plan: 'basic', verified: true, suspended: false, cvGrant: true, company: 'Granted Co' });
await seed('accounts/PLAIN', { plan: 'basic', verified: true, suspended: false, company: 'Plain Co' });
await seed('accounts/PREM', { plan: 'premium', verified: true, suspended: false, company: 'Premium Co' });
await seed('accounts/UNV', { plan: 'premium', verified: false, suspended: false, company: 'Unverified Co' });
await seed('accounts/SUS', { plan: 'premium', verified: true, suspended: true, suspendReason: 'x', company: 'Suspended Co' });
await seed('accounts/CAND', { plan: 'free', verified: true, suspended: false, company: '' });
await seed('cvs/C1', { applicantUid: 'CAND', name: 'Candidate One', status: 'approved', cvUrl: '', qual: 'pharmacy', gov: 'cairo', exp: '3', role: 'r', expText: 'e', day: '2026-12-12', ts: 'x' });
await seed('cvs/C2', { applicantUid: 'CAND', name: 'Candidate Two', status: 'pending', cvUrl: '', qual: 'pharmacy', gov: 'cairo', exp: '3', role: 'r', expText: 'e', day: '2026-12-12', ts: 'x' });
await seed('cvs_private/C1', { applicantUid: 'CAND', email: 'c@example.test', phone: '+201000000000', cvName: 'cv.pdf', cvUrl: '' });
await seed('applications/A1', { applicantUid: 'CAND', applicantName: 'Candidate One', job: 'Pharmacist', co: 'Granted Co', cv: 'cv.pdf', cvUrl: '', ts: 'x' });

const rows = [];
const rec = (n, s, e) => rows.push({ n, s, e, g: s === 200 ? 'ALLOW' : 'DENY' });

// --- the matrix as it stands
rec('a verified company with the owner\'s grant opens an approved CV', await get('cvs/C1', 'GRANTED'), 'ALLOW');
rec('the same company opens the contact record', await get('cvs_private/C1', 'GRANTED'), 'ALLOW');
rec('a verified company with no plan and no grant opens an approved CV', await get('cvs/C1', 'PLAIN'), 'DENY');
rec('a verified Premium company opens an approved CV', await get('cvs/C1', 'PREM'), 'ALLOW');
rec('a Premium company Pharmandi never verified opens it', await get('cvs/C1', 'UNV'), 'DENY');
rec('a suspended company opens it', await get('cvs/C1', 'SUS'), 'DENY');
rec('a signed-out visitor opens it', await get('cvs/C1', null), 'DENY');
rec('a company opens a CV that is still pending', await get('cvs/C2', 'PREM'), 'DENY');
rec('the candidate opens their own contact record', await get('cvs_private/C1', 'CAND'), 'ALLOW');
rec('a company queries the whole CV list', await list('cvs', 'PREM'), 'DENY');
rec('a company queries the whole contact list', await list('cvs_private', 'PREM'), 'DENY');
rec('a company reads an application record that carries a CV address', await get('applications/A1', 'PREM'), 'DENY');
rec('a company reads another candidate\'s application list', await list('applications', 'PREM'), 'DENY');

// --- the grant goes away, and the very next read is refused
await setField('accounts/GRANTED', 'cvGrant', false);
rec('after the grant is revoked, the approved CV is refused', await get('cvs/C1', 'GRANTED'), 'DENY');
rec('after the grant is revoked, the contact record is refused', await get('cvs_private/C1', 'GRANTED'), 'DENY');
// --- and comes back
await setField('accounts/GRANTED', 'cvGrant', true);
rec('when the grant comes back, the approved CV opens again', await get('cvs/C1', 'GRANTED'), 'ALLOW');
rec('when the grant comes back, the contact record opens again', await get('cvs_private/C1', 'GRANTED'), 'ALLOW');

// --- the badge itself is revoked: the plan must not carry the access alone
await setField('accounts/PREM', 'verified', false);
rec('a Premium company whose badge is removed is refused', await get('cvs/C1', 'PREM'), 'DENY');
await setField('accounts/PREM', 'verified', true);
rec('and gets it back when the badge returns', await get('cvs/C1', 'PREM'), 'ALLOW');

// --- suspension and reinstatement
await setField('accounts/SUS', 'suspended', false);
rec('a company reinstated after suspension opens the CV', await get('cvs/C1', 'SUS'), 'ALLOW');

emu.kill('SIGKILL');
let pass = 0;
console.log('== ' + LABEL);
for (const r of rows) { const ok = r.g === r.e; if (ok) pass++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.n}  expected ${r.e}  actual ${r.g} (${r.s})`); }
console.log(`${pass}/${rows.length} passed`);
process.exit(pass === rows.length ? 0 : 1);
