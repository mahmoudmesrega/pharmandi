#!/usr/bin/env node
/* Section 7 flow: a company asks for a quote, with the batch the page sends.
 *
 * addRequest() writes requests/{id} and bumps counters/reqDay_{uid}_{dayStart} by one, in
 * one batch. The rules cap that counter at ten a day and bound the item list.
 *
 *   node scripts/test-flow-quote-request.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const PORT = Number(process.env.PM_FLOW_PORT || 8101);
const PROJ = 'pharmandi';
const BASE = `http://127.0.0.1:${PORT}/v1/projects/${PROJ}/databases/(default)/documents`;
const DOCS = `projects/${PROJ}/databases/(default)/documents`;
const JAVA = process.env.PM_JAVA || (existsSync('/usr/bin/java') ? '/usr/bin/java' : 'java');
const JAR = process.env.PM_FS_JAR || homedir() + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar';
const RULES = process.argv.includes('--rules') ? process.argv[process.argv.indexOf('--rules') + 1] : 'firebase/firestore.rules';

/* The window is today's UTC day, computed when the test runs. The rules compare a record's
   dayStart against the server's own clock, so a pinned date only ever passes on that date - this
   suite was pinned to 12 Dec 2026 and had been red since the 13th. */
const DAY_MS = (() => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); })();
const DAY = new Date(DAY_MS).toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const token = (uid, verified = true) => {
  const now = Math.floor(Date.now() / 1000);
  return b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/' + PROJ, aud: PROJ, sub: uid, user_id: uid,
    email: uid.toLowerCase() + '@example.test', email_verified: verified, iat: now - 60, exp: now + 3600 }) + '.';
};
const OWNER = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const H = t => ({ authorization: 'Bearer ' + t, 'content-type': 'application/json' });
const str = v => ({ stringValue: v });
const int = v => ({ integerValue: String(v) });
const bool = v => ({ booleanValue: v });
const stamp = ms => ({ timestampValue: new Date(ms).toISOString() });
const doc = p => ({ name: `${DOCS}/${p}` });
const tdoc = p => ({ document: `${DOCS}/${p}` });

async function seed(path, fields) {
  const r = await fetch(`${BASE}/${path}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('seed ' + path + ' -> ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
function reqBatch(uid, reqId, opts = {}) {
  const items = Array.from({ length: opts.items || 3 }, (_, i) => str('Machine ' + (i + 1)));
  const rec = {
    requesterUid: str(uid), requesterName: str('Test Buyer'), requesterEmail: str('buyer@testpharma.test'),
    items: { arrayValue: { values: items } }, day: str(DAY), dayStart: stamp(DAY_MS)
  };
  return { writes: [
    { update: { ...doc('requests/' + reqId), fields: rec }, updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] },
    { transform: { ...tdoc(`counters/reqDay_${uid}_${DAY_MS}`), fieldTransforms: [{ fieldPath: 'count', increment: int(opts.step || 1) }] } }
  ] };
}
async function commit(batch, uid, verified = true) {
  const r = await fetch(`${BASE}:commit`, { method: 'POST', headers: uid ? H(token(uid, verified)) : { 'content-type': 'application/json' }, body: JSON.stringify(batch) });
  return { status: r.status, body: r.status === 200 ? '' : (await r.text()).slice(0, 160) };
}
async function count(uid) {
  const r = await fetch(`${BASE}/counters/reqDay_${uid}_${DAY_MS}`, { headers: OWNER });
  if (r.status === 404) return 0;
  const j = await r.json();
  return Number((j.fields && j.fields.count && j.fields.count.integerValue) || 0);
}
async function exists(path) { const r = await fetch(`${BASE}/${path}`, { headers: OWNER }); return r.status === 200; }

const emu = spawn(JAVA, ['-jar', JAR, '--rules=' + RULES, '--port=' + String(PORT), '--host=127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'] });
let emuErr = '';
emu.stderr.on('data', d => { emuErr += d; });
async function ready() {
  for (let i = 0; i < 90; i++) { try { const r = await fetch(`${BASE}/zz`); if (r.status < 500) return true; } catch { } await sleep(500); }
  return false;
}
const results = [];
const check = (name, got, want, extra = '') => results.push({ name, got, want, ok: got === want, extra });
try {
  if (!(await ready())) throw new Error('emulator did not start' + (emuErr ? ': ' + emuErr.slice(0, 300) : ''));
  await seed('accounts/SUSP', { plan: str('basic'), verified: bool(true), suspended: bool(true) });
  await seed(`counters/reqDay_FULL_${DAY_MS}`, { count: int(10), dayStart: stamp(DAY_MS) });

  let r = await commit(reqBatch('CO', 'RQ1'), 'CO');
  check("a verified buyer sends the page's request", r.status, 200, r.body);
  check('  the request exists', await exists('requests/RQ1'), true);
  check('  the daily counter is 1', await count('CO'), 1);

  r = await commit(reqBatch('UNV', 'RQ2'), 'UNV', false);
  check('an unverified email is refused', r.status, 403, r.body);
  check('  and their counter did not move', await count('UNV'), 0);

  r = await commit(reqBatch('SUSP', 'RQ3'), 'SUSP');
  check('a suspended account is refused', r.status, 403, r.body);
  check('  and their counter did not move', await count('SUSP'), 0);

  r = await commit(reqBatch('BIG', 'RQ4', { items: 51 }), 'BIG');
  check('a request with 51 items is refused', r.status, 403, r.body);
  check('  and their counter did not move', await count('BIG'), 0);

  r = await commit(reqBatch('STEP', 'RQ5', { step: 2 }), 'STEP');
  check('a counter step of two is refused', r.status, 403, r.body);
  check('  and their counter did not move', await count('STEP'), 0);

  r = await commit(reqBatch('FULL', 'RQ6'), 'FULL');
  check('an eleventh request in one day is refused', r.status, 403, r.body);
  check('  and their counter is still 10', await count('FULL'), 10);

  r = await commit(reqBatch('NOBODY', 'RQ7'), null);
  check('a signed-out caller is refused', r.status, 403, r.body);
} finally { emu.kill('SIGKILL'); }

/* ---------- the page and the rules this test stands on ---------- */
{
  const pageHtml = readFileSync('site/index.html', 'utf8');
  const rulesSrc = readFileSync(RULES, 'utf8');
  const block = (src, header) => {
    const start = src.indexOf(header);
    if (start < 0) throw new Error('not found: ' + header);
    let depth = 0;
    // start at the header's own opening brace, not an earlier one inside it (match /requests/{reqId} {)
    for (let j = src.indexOf('{', start + header.length - 1); j < src.length; j++) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); }
    }
    throw new Error('unbalanced braces after: ' + header);
  };
  const addRequestSrc = block(pageHtml, 'addRequest:function(uid,r){');
  check('the page still writes the request and its day counter this test sends',
    ['requests', 'reqDay_', 'increment(1)', 'requesterUid'].every(x => addRequestSrc.includes(x)), true);
  check('the page still sends the item list and the requester name and email',
    ['items', 'requesterName', 'requesterEmail'].every(x => pageHtml.includes(x)), true);
  const reqRule = block(rulesSrc, 'match /requests/{reqId} {');
  const allowed = new Set((reqRule.match(/hasOnly\(\[([^\]]*)\]\)/) || [, ''])[1].split(',').map(x => x.trim().replace(/'/g, '')).filter(Boolean));
  const sent = new Set(Object.keys(reqBatch('SHAPE', 'SHAPE1').writes[0].update.fields).concat(['ts']));
  const extras = [...sent].filter(k => !allowed.has(k));
  check('every field this test sends is one the rules accept', extras.length, 0, 'not allowed: ' + extras.join(','));
  check('the rules still accept the whole set this test relies on',
    ['requesterUid', 'requesterName', 'requesterEmail', 'items', 'day', 'dayStart', 'ts'].every(k => allowed.has(k)), true);
}

let pass = 0;
for (const t of results) { if (t.ok) pass++; console.log(`${t.ok ? 'PASS' : 'FAIL'}  ${t.name}  expected ${t.want}, got ${t.got}${t.ok ? '' : '  ' + t.extra}`); }
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
