// PH-33: what a company card may carry, and who may read one.
//   node /tmp/ph33.mjs <rules file> <port> <label>
//
// PH-07 (12 Dec 2026): run with no arguments this test passed --rules=undefined to the emulator, so
// nothing started, every request failed to connect, and the test still exited 0. It now defaults to
// the repository's ruleset, takes the jar from PM_FS_JAR, and fails when a row is wrong.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
const RULES = process.argv[2] || new URL('../firebase/firestore.rules', import.meta.url).pathname;
const PORT = process.argv[3] || '8086';
const LABEL = process.argv[4] || 'rules';
const PROJ = 'pharmandi', FS = 'http://127.0.0.1:' + PORT;
const BASE = `${FS}/v1/projects/${PROJ}/databases/(default)/documents`;
const doc = `projects/${PROJ}/databases/(default)/documents`;
const JAR = process.env.PM_FS_JAR || process.env.HOME + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar';
if (!existsSync(RULES)) { console.error('no rules file at ' + RULES); process.exit(2); }
if (!existsSync(JAR)) { console.error('no Firestore emulator jar at ' + JAR + ' (set PM_FS_JAR)'); process.exit(2); }
const emu = spawn('/usr/bin/java', ['-jar', JAR, '--rules=' + RULES, '--port=' + PORT, '--host=127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'] });
process.on('exit', () => { try { emu.kill('SIGKILL'); } catch (e) { } });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function ready() { for (let i = 0; i < 90; i++) { try { const r = await fetch(`${BASE}/zz`); if (r.status < 500) return true; } catch (e) { } await sleep(500); } return false; }
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
function token(uid) { const now = Math.floor(Date.now() / 1000); return b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/' + PROJ, aud: PROJ, sub: uid, user_id: uid, email: uid.toLowerCase() + '@example.test', email_verified: true, iat: now - 60, exp: now + 3600 }) + '.'; }
const OWNER = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const H = t => ({ authorization: 'Bearer ' + t, 'content-type': 'application/json' });
const val = v => typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v };
async function seed(path, fields) { const body = { fields: {} }; for (const [k, v] of Object.entries(fields)) body.fields[k] = val(v); const r = await fetch(`${BASE}/${path}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify(body) }); if (!r.ok) throw new Error('seed ' + path + ' ' + r.status); }
async function get(path, uid) { const r = await fetch(`${BASE}/${path}`, { headers: uid ? H(token(uid)) : {} }); return r.status; }
async function put(path, fields, uid, mask) { const body = { fields: {} }; for (const [k, v] of Object.entries(fields)) body.fields[k] = val(v); const url = mask ? `${BASE}/${path}?updateMask.fieldPaths=${mask}` : `${BASE}/${path}`; const r = await fetch(url, { method: 'PATCH', headers: H(token(uid)), body: JSON.stringify(body) }); return r.status; }
async function query(uid, filterField, filterValue) {
  const q = { structuredQuery: { from: [{ collectionId: 'companyCards' }], limit: 10 } };
  if (filterField) q.structuredQuery.where = { fieldFilter: { field: { fieldPath: filterField }, op: 'EQUAL', value: { booleanValue: filterValue } } };
  const r = await fetch(`${BASE}:runQuery`, { method: 'POST', headers: uid ? H(token(uid)) : { 'content-type': 'application/json' }, body: JSON.stringify(q) });
  return r.status;
}

if (!(await ready())) { console.error('the emulator did not come up on ' + FS); emu.kill('SIGKILL'); process.exit(2); }
await seed('admins/ADM', {});
await seed('accounts/CO', { plan: 'basic', verified: true, suspended: false, company: 'Listed Co' });
await seed('accounts/CO2', { plan: 'basic', verified: false, suspended: false, company: 'Unlisted Co' });
await seed('companyCards/CO', { name: 'Listed Co', country: 'Egypt', city: 'Cairo', ts: 1, listed: true, plan: 'basic' });
await seed('companyCards/CO2', { name: 'Unlisted Co', country: 'Egypt', city: 'Giza', ts: 2, listed: false, plan: 'basic' });

const rows = [];
const rec = (n, s, e) => rows.push({ n, s, e, g: s === 200 ? 'ALLOW' : 'DENY' });

rec('a signed-out visitor opens a listed company card', await get('companyCards/CO', null), 'ALLOW');
rec('a signed-out visitor opens a card nobody listed', await get('companyCards/CO2', null), 'DENY');
rec('a company opens its own card while it is unlisted', await get('companyCards/CO2', 'CO2'), 'ALLOW');
rec('a company opens another company\'s unlisted card', await get('companyCards/CO2', 'CO'), 'DENY');
rec('the admin opens a card nobody listed', await get('companyCards/CO2', 'ADM'), 'ALLOW');
rec('a signed-out visitor queries the listed cards', await query(null, 'listed', true), 'ALLOW');
rec('a signed-out visitor queries every card', await query(null, null), 'DENY');
rec('a company queries the listed cards', await query('CO', 'listed', true), 'ALLOW');

// field by field: what a company may put on its own card
rec('a company writes its own name and city', await put('companyCards/CO', { city: 'Alexandria' }, 'CO', 'city'), 'ALLOW');
rec('a company writes an email onto its own card', await put('companyCards/CO', { email: 'sales@listed.test' }, 'CO', 'email'), 'DENY');
rec('a company marks its own card as listed', await put('companyCards/CO2', { listed: true }, 'CO2', 'listed'), 'DENY');
rec('a company writes a plan onto its own card', await put('companyCards/CO2', { plan: 'premium' }, 'CO2', 'plan'), 'DENY');
rec('a company writes to another company\'s card', await put('companyCards/CO2', { name: 'Hijacked' }, 'CO', 'name'), 'DENY');
rec('the admin lists a card', await put('companyCards/CO2', { listed: true }, 'ADM', 'listed'), 'ALLOW');
rec('after the admin lists it, a signed-out visitor opens it', await get('companyCards/CO2', null), 'ALLOW');

emu.kill('SIGKILL');
let pass = 0;
console.log('== ' + LABEL);
for (const r of rows) { const ok = r.g === r.e; if (ok) pass++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.n}  expected ${r.e}  actual ${r.g} (${r.s})`); }
console.log(`${pass}/${rows.length} passed`);
process.exit(pass === rows.length ? 0 : 1);
