// PH-24: can the first ad be posted on a database whose counters have never been written?
//   node /tmp/ph24.mjs <rules file> <port> <label>
import { spawn } from 'node:child_process';
const RULES = process.argv[2];
const PORT = process.argv[3] || '8094';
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
async function commit(uid, writes) { const r = await fetch(`${BASE}:commit`, { method: 'POST', headers: H(token(uid)), body: JSON.stringify({ writes }) }); const body = r.status === 200 ? '' : await r.text(); if (body) console.log('   ', body.slice(0, 160)); return r.status; }
const create = (p, f, transforms) => { const w = { update: { name: `${doc}/${p}`, fields: f }, currentDocument: { exists: false } }; if (transforms) w.updateTransforms = transforms; return w; };
const stamp = f => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' });
const midnight = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
const day = () => new Date(midnight()).toISOString().slice(0, 10);
const T = ms => ({ timestampValue: new Date(ms).toISOString() });

await ready();
await seed('admins/ADM', {});
await seed('accounts/POSTER', { plan: 'basic', verified: true, suspended: false, company: 'Poster Co' });
await seed('accounts/UNV', { plan: 'basic', verified: false, suspended: false, company: 'Unverified Co' });
await seed('accounts/POSTER2', { plan: 'basic', verified: true, suspended: false, company: 'Poster Two' });
await seed('accounts/POSTER3', { plan: 'basic', verified: true, suspended: false, company: 'Poster Three' });
await seed('accounts/POSTER4', { plan: 'basic', verified: true, suspended: false, company: 'Poster Four' });

function adBatch(adId, uid, opts = {}) {
  const count = opts.count === undefined ? 1 : opts.count;
  const writes = [
    create(`ads/${adId}`, {
      kind: { stringValue: 'job' }, company: { stringValue: 'Poster Co' }, title: { stringValue: 'Production pharmacist' },
      desc: { stringValue: 'Full time on a solid dosage line.' }, location: { stringValue: 'Cairo, Egypt' },
      status: { stringValue: 'pending' }, contact: { stringValue: 'hr@poster.test' }, owner: { stringValue: uid + '@example.test' }, ownerUid: { stringValue: uid },
      companyKey: { stringValue: 'poster co' }, day: { stringValue: day() }, dayStart: T(midnight()),
    }, [stamp('ts')]),
    opts.incCounter
      ? { update: { name: `${doc}/counters/pendingGlobal`, fields: { count: { integerValue: '0' }, ad: { stringValue: adId } } },
          updateMask: { fieldPaths: ['ad'] },
          updateTransforms: [{ fieldPath: 'count', increment: { integerValue: '1' } }],
          currentDocument: { exists: true } }
      : create('counters/pendingGlobal', { count: { integerValue: String(count) }, ad: { stringValue: opts.adName || adId } }),
    create(`counters/adDay_${uid}`, { count: { integerValue: '1' }, dayStart: T(midnight()) }),
    create(`adCounters/${adId}`, { uid: { stringValue: uid }, day: { stringValue: day() } }),
    create(`counters/lastAd_${uid}`, {}, [stamp('ts')]),
    create(`audit/${adId}-create`, {
      actor: { stringValue: uid }, action: { stringValue: 'ad.create' }, target: { stringValue: adId },
      before: { stringValue: '' }, after: { stringValue: 'pending' },
    }, [stamp('at')]),
  ];
  return writes;
}

const rows = [];
const rec = (n, s, e) => rows.push({ n, s, e, g: s === 200 ? 'ALLOW' : 'DENY' });

rec('a verified company posts the first ad on an empty database', await commit('POSTER', adBatch('A1', 'POSTER')), 'ALLOW');
rec('the same company posts a second ad inside the minute', await commit('POSTER', adBatch('A2', 'POSTER')), 'DENY');
rec('a company that is not verified posts an ad', await commit('UNV', adBatch('A3', 'UNV')), 'DENY');
// a second verified account, so the next two results cannot be explained by the 60 second gap
rec('a second verified company posts its first ad once the counter exists', await commit('POSTER2', adBatch('A4', 'POSTER2', { incCounter: true })), 'ALLOW');
rec('a first ad that starts the pending counter above one', await commit('POSTER3', adBatch('A5', 'POSTER3', { count: 2 })), 'DENY');
rec('a first ad that names a counter ad it does not create', await commit('POSTER4', adBatch('A6', 'POSTER4', { adName: 'A9' })), 'DENY');

emu.kill('SIGKILL');
let pass = 0;
console.log('== ' + LABEL);
for (const r of rows) { const ok = r.g === r.e; if (ok) pass++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.n}  expected ${r.e}  actual ${r.g} (${r.s})`); }
console.log(`${pass}/${rows.length} passed`);
process.exit(0);
