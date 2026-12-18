// PH-07 / okPlan: the caps on a plan request are one set of numbers in three places - the rules, the
// dialog's maxlength, and the script that fills the two fields the dialog cannot cap. This pins them
// together, so a later edit to one of them cannot quietly turn a long display name into a refusal
// with no explanation.
//   node scripts/test-okplan-caps.mjs
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const REPO = import.meta.dirname.replace(/\/scripts$/, '');
const RULES = process.argv[2] || REPO + '/firebase/firestore.rules';
const PORT = process.argv[3] || '8087';
const PROJ = 'pharmandi';
const BASE = `http://127.0.0.1:${PORT}/v1/projects/${PROJ}/databases/(default)/documents`;
const JAR = process.env.PM_FS_JAR || process.env.HOME + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar';
if (!existsSync(RULES)) { console.error('no rules file at ' + RULES); process.exit(2); }
if (!existsSync(JAR)) { console.error('no Firestore emulator jar at ' + JAR); process.exit(2); }

const rulesSrc = readFileSync(RULES, 'utf8');
const pageSrc = readFileSync(REPO + '/site/index.html', 'utf8');
const rows = [];
const rec = (n, ok, extra = '') => rows.push({ n, ok, extra });

/* ---- 1. the caps the rules enforce ---- */
const at = rulesSrc.indexOf('function okPlan');
if (at < 0) { console.error('okPlan is not in the ruleset'); process.exit(2); }
const body = rulesSrc.slice(at, rulesSrc.indexOf('}', at));
const ruleCaps = {};
for (const m of body.matchAll(/d\.(\w+) is string && d\.\w+\.size\(\) <= (\d+)/g)) ruleCaps[m[1]] = Number(m[2]);
rec('the rules cap six plan fields', Object.keys(ruleCaps).length === 6, JSON.stringify(ruleCaps));

/* ---- 2. the script that fills the two fields maxlength cannot cap ---- */
const segAt = pageSrc.indexOf('addPlanRequest:function');
const seg = pageSrc.slice(segAt, segAt + 3000);
const pageCaps = {};
for (const m of seg.matchAll(/(\w+):cut\(r\.\w+,\s*(\d+)\)/g)) pageCaps[m[1]] = Number(m[2]);
for (const m of seg.matchAll(/over\(\s*(\w+)\s*,\s*(\d+)\s*\)/g)) pageCaps[m[1]] = Number(m[2]);
for (const f of Object.keys(ruleCaps)) {
  rec(`the page holds ${f} to the rule's ${ruleCaps[f]}`, pageCaps[f] === ruleCaps[f], `page ${pageCaps[f]}`);
}

/* ---- 3. the dialog never lets a person type past a cap ---- */
const dlg = {};
for (const m of pageSrc.matchAll(/id="plan-(\w+)"[^>]*maxlength="(\d+)"/g)) dlg[m[1]] = Number(m[2]);
const map = { name: 'name', co: 'company', email: 'email', phone: 'phone', note: 'note' };
for (const [id, field] of Object.entries(map)) {
  if (dlg[id] == null) { rec(`the dialog caps ${id}`, false, 'no maxlength'); continue; }
  rec(`the dialog's ${id} does not allow more than the rule's ${ruleCaps[field]}`, dlg[id] <= ruleCaps[field], `${dlg[id]} vs ${ruleCaps[field]}`);
}

/* ---- 4. and the caps are real: at the cap allowed, one over refused ---- */
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
function token(uid) { const n = Math.floor(Date.now() / 1000); return b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/' + PROJ, aud: PROJ, sub: uid, user_id: uid, email: uid.toLowerCase() + '@example.test', email_verified: true, iat: n - 60, exp: n + 3600 }) + '.'; }
const H = t => ({ authorization: 'Bearer ' + t, 'content-type': 'application/json' });
const OWNER = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const emu = spawn('/usr/bin/java', ['-jar', JAR, '--rules=' + RULES, '--port=' + PORT, '--host=127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'] });
process.on('exit', () => { try { emu.kill('SIGKILL'); } catch (e) { } });
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 90; i++) { try { const r = await fetch(`${BASE}/zz`); if (r.status < 500) break; } catch (e) { } await sleep(500); }
await fetch(`${BASE}/accounts/CAP1`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { verified: { booleanValue: true }, suspended: { booleanValue: false }, plan: { stringValue: 'basic' } } }) });
const DAY = new Date(); const dayStart = new Date(Date.UTC(DAY.getUTCFullYear(), DAY.getUTCMonth(), DAY.getUTCDate()));
const day = dayStart.toISOString().slice(0, 10);
function plan(fields) {
  const f = {
    plan: { stringValue: 'premium' }, planName: { stringValue: 'Premium' },
    name: { stringValue: 'A'.repeat(10) }, company: { stringValue: 'Co' }, email: { stringValue: 'a@b.test' },
    phone: { stringValue: '+201000000000' }, note: { stringValue: 'n' }, status: { stringValue: 'new' },
    requesterUid: { stringValue: 'CAP1' }, day: { stringValue: day }, dayStart: { timestampValue: dayStart.toISOString() },
    ...fields
  };
  delete f.ts; // the rule requires the server's own time, so ts is a transform
  const w = [{ update: { name: `projects/${PROJ}/databases/(default)/documents/plan_requests/R${Math.random().toString(36).slice(2, 8)}`, fields: f },
    updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] },
    { update: { name: `projects/${PROJ}/databases/(default)/documents/counters/planDay_CAP1_${dayStart.getTime()}`, fields: { count: { integerValue: '1' } } } }];
  return fetch(`${BASE}:commit`, { method: 'POST', headers: H(token('CAP1')), body: JSON.stringify({ writes: w }) }).then(r => r.status);
}
rec('a request at the caps is accepted', (await plan({ name: { stringValue: 'A'.repeat(80) }, company: { stringValue: 'C'.repeat(160) }, note: { stringValue: 'n'.repeat(1000) } })) === 200);
rec('a name one over its cap is refused', (await plan({ name: { stringValue: 'A'.repeat(81) } })) === 403);
rec('a company one over its cap is refused', (await plan({ company: { stringValue: 'C'.repeat(161) } })) === 403);
emu.kill('SIGKILL');

let bad = 0;
for (const r of rows) { if (!r.ok) bad++; console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.n + (r.extra ? '  [' + r.extra + ']' : '')); }
console.log(bad ? `\n${bad} check(s) failed` : '\nall okPlan cap checks passed');
process.exit(bad ? 1 : 0);
