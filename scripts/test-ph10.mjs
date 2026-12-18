// PH-10: who may write the visit counter, and for which day.
//   node /tmp/ph10.mjs <rules file> <port> <label>
//
// PH-07 (12 Dec 2026): run with no arguments this test passed --rules=undefined to the emulator, so
// nothing started, every request failed to connect, and the test still exited 0. It now defaults to
// the repository's ruleset, takes the jar from PM_FS_JAR, and fails when a row is wrong.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
const RULES = process.argv[2] || new URL('../firebase/firestore.rules', import.meta.url).pathname;
const PORT = process.argv[3] || '8089';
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
async function put(path, fields, uid) { const body = { fields: {} }; for (const [k, v] of Object.entries(fields)) body.fields[k] = val(v); const r = await fetch(`${BASE}/${path}`, { method: 'PATCH', headers: H(token(uid)), body: JSON.stringify(body) }); return r.status; }
async function get(path, uid) { const r = await fetch(`${BASE}/${path}`, { headers: uid ? H(token(uid)) : {} }); return r.status; }

if (!(await ready())) { console.error('the emulator did not come up on ' + FS); emu.kill('SIGKILL'); process.exit(2); }
await seed('admins/ADM', {});
await seed('accounts/ANY', { plan: 'basic', verified: true, suspended: false, company: 'Any Co' });

const day = new Date().toISOString().slice(0, 10);
const statsDoc = d => ({ day: d, views: 1, visits: 1 });
// the counter row carries a map of pages, and okShape reads its keys, so the fixture has one
// 18 Dec 2026: okShape requires a dayStart that is an exact UTC midnight, so the fixture carries one.
const raw = (d, dd) => {
  const iso = dd === undefined ? d : dd;
  const ms = Date.parse(iso + 'T00:00:00Z');
  return { day: { stringValue: iso }, views: { integerValue: '1' }, visits: { integerValue: '1' },
    pages: { mapValue: { fields: {} } },
    dayStart: Number.isFinite(ms) ? { timestampValue: new Date(ms).toISOString() } : { timestampValue: new Date(0).toISOString() } };
};
async function putRaw(path, fields, uid) { const r = await fetch(`${BASE}/${path}`, { method: 'PATCH', headers: H(token(uid)), body: JSON.stringify({ fields }) }); return r.status; }

const rows = [];
const rec = (n, s, e) => rows.push({ n, s, e, g: s === 200 ? 'ALLOW' : 'DENY' });

rec('a signed-in company writes today\'s visit counter', await putRaw('stats/' + day, raw(day), 'ANY'), 'DENY');
rec('a signed-in company invents a day in the past', await putRaw('stats/2026-01-01', raw('2026-01-01'), 'ANY'), 'DENY');
rec('a signed-in company invents a day in the future', await putRaw('stats/2027-01-01', raw('2027-01-01'), 'ANY'), 'DENY');
rec('a signed-in company reads the counter', await get('stats/' + day, 'ANY'), 'DENY');
// 18 Dec 2026: the rule accepts a row only inside its own UTC day (inItsDay), so a pinned past date
// can never pass. The window here is today's, which is what the rule actually says.
const today = new Date().toISOString().slice(0, 10);
rec('the admin writes a well-formed counter row', await putRaw('stats/' + today, raw(today), 'ADM'), 'ALLOW');
rec('the admin reads it', await get('stats/' + today, 'ADM'), 'ALLOW');
rec('the admin cannot backdate a row outside its own day', await putRaw('stats/2026-12-05', raw('2026-12-05'), 'ADM'), 'DENY');
rec('the admin writes a row whose id is not a date', await putRaw('stats/not-a-day', raw('not-a-day'), 'ADM'), 'DENY');
rec('the admin writes a row whose day disagrees with its id', await putRaw('stats/2026-02-02', raw('2026-02-02', '2026-02-03'), 'ADM'), 'DENY');
rec('a signed-in company deletes a counter row', await fetch(`${BASE}/stats/${day}`, { method: 'DELETE', headers: H(token('ANY')) }).then(r => r.status), 'DENY');

emu.kill('SIGKILL');
let pass = 0;
console.log('== ' + LABEL);
for (const r of rows) { const ok = r.g === r.e; if (ok) pass++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.n}  expected ${r.e}  actual ${r.g} (${r.s})`); }
console.log(`${pass}/${rows.length} passed`);
process.exit(pass === rows.length ? 0 : 1);
