// PH-05: can a client move the day window and buy extra usage?
//   node scripts/test-ph05.mjs [rules file] [port] [label]
//
// PH-07 (12 Dec 2026): run with no arguments this test used to pass --rules=undefined to the
// emulator, which never started, and every request then failed to connect - a red that said
// nothing about the rules. It now defaults to the repository's ruleset, honours PM_FS_JAR for the
// emulator jar the other suites use, and exits non-zero when a row is wrong instead of always 0.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
const RULES = process.argv[2] || new URL('../firebase/firestore.rules', import.meta.url).pathname;
const PORT = process.argv[3] || '8087';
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
async function commit(uid, writes) { const r = await fetch(`${BASE}:commit`, { method: 'POST', headers: H(token(uid)), body: JSON.stringify({ writes }) }); if (r.status !== 200) await r.text(); return r.status; }
const create = (p, f, t) => { const w = { update: { name: `${doc}/${p}`, fields: f }, currentDocument: { exists: false } }; if (t) w.updateTransforms = t; return w; };
const stamp = f => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' });
const MID = (() => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); })();
const T = ms => ({ timestampValue: new Date(ms).toISOString() });
const DAY = new Date(MID).toISOString().slice(0, 10);

if (!(await ready())) { console.error('the emulator did not come up on ' + FS); emu.kill('SIGKILL'); process.exit(2); }
await seed('admins/ADM', {});
await seed('accounts/CAND', { plan: 'free', verified: true, suspended: false, company: '' });
await seed('accounts/CAND2', { plan: 'free', verified: true, suspended: false, company: '' });

function cvBatch(id, uid, dayStartMs, counterCount, counterMs) {
  const writes = [
    create(`cvs/${id}`, {
      applicantUid: { stringValue: uid }, name: { stringValue: 'Candidate ' + id }, city: { stringValue: 'Cairo' },
      gov: { stringValue: 'cairo' }, qual: { stringValue: 'pharmacy' }, qualOther: { stringValue: '' },
      exp: { stringValue: '3' }, role: { stringValue: 'QC analyst' }, expText: { stringValue: 'Three years on the line.' },
      hasCv: { booleanValue: true },
      cvUrl: { stringValue: 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/' + uid + '/cv.pdf' },
      status: { stringValue: 'approved' }, consentVersion: { stringValue: 'privacy-2026-12-31' },
      day: { stringValue: DAY }, dayStart: T(dayStartMs),
    }, [stamp('ts'), stamp('consentAt')]),
    create(`cvs_private/${id}`, {
      applicantUid: { stringValue: uid }, email: { stringValue: 'c@example.test' }, phone: { stringValue: '+201000000000' },
      cvName: { stringValue: 'cv.pdf' }, cvUrl: { stringValue: 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/' + uid + '/cv.pdf' },
    }, [stamp('ts')]),
    { update: { name: `${doc}/counters/cvDay_${uid}_${counterMs}`, fields: { count: { integerValue: String(counterCount) } } }, currentDocument: { exists: counterCount !== 1 } },
  ];
  return writes;
}

const rows = [];
const rec = (n, s, e) => rows.push({ n, s, e, g: s === 200 ? 'ALLOW' : 'DENY' });

rec('a CV written into today\'s window', await commit('CAND', cvBatch('K1', 'CAND', MID, 1, MID)), 'ALLOW');
rec('a CV written into yesterday\'s window', await commit('CAND', cvBatch('K2', 'CAND', MID - 86400000, 1, MID - 86400000)), 'DENY');
rec('a CV written into tomorrow\'s window', await commit('CAND', cvBatch('CAND2', 'CAND2', MID + 86400000, 1, MID + 86400000)), 'DENY');
rec('a CV whose window starts mid-day', await commit('CAND2', cvBatch('K4', 'CAND2', MID + 3600000, 1, MID + 3600000)), 'DENY');
rec('a CV that names a counter for a different window than its own', await commit('CAND2', cvBatch('K5', 'CAND2', MID, 1, MID - 86400000)), 'DENY');
// a counter that already stands at 3 for today: writing 1 back would be a reset, writing 4 is the
// honest next step. The write is an update, so the fixture asks for an existing document.
await seed(`counters/cvDay_CAND2_${MID}`, { count: 3 });
rec('a CV that resets its own counter instead of adding one', await commit('CAND2', cvBatch('K6', 'CAND2', MID, 1, MID)), 'DENY');
rec('a CV that adds exactly one to its own counter', await commit('CAND2', cvBatch('K7', 'CAND2', MID, 4, MID)), 'ALLOW');
await seed('accounts/CAND3', { plan: 'free', verified: true, suspended: false, company: '' });
await seed(`counters/cvDay_CAND3_${MID}`, { count: 5 });
rec('a CV past the daily cap of five', await commit('CAND3', cvBatch('K8', 'CAND3', MID, 6, MID)), 'DENY');
// the day STRING is cosmetic: what the cap is bound to is the window in dayStart. A batch that types
// yesterday's date but proves today's window is counted in today, and the reverse is refused.
await seed('accounts/CAND4', { plan: 'free', verified: true, suspended: false, company: '' });
{
  const w = cvBatch('K9', 'CAND4', MID, 1, MID);
  w[0].update.fields.day = { stringValue: new Date(MID - 86400000).toISOString().slice(0, 10) };
  rec('a CV that types yesterday but proves today\'s window is counted today', await commit('CAND4', w), 'ALLOW');
}
await seed('accounts/CAND5', { plan: 'free', verified: true, suspended: false, company: '' });
{
  const w = cvBatch('K10', 'CAND5', MID - 86400000, 1, MID - 86400000);
  w[0].update.fields.day = { stringValue: DAY };
  rec('a CV that types today but proves yesterday\'s window', await commit('CAND5', w), 'DENY');
}

emu.kill('SIGKILL');
let pass = 0;
console.log('== ' + LABEL);
for (const r of rows) { const ok = r.g === r.e; if (ok) pass++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.n}  expected ${r.e}  actual ${r.g} (${r.s})`); }
console.log(`${pass}/${rows.length} passed`);
process.exit(pass === rows.length ? 0 : 1);
