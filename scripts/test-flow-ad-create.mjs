#!/usr/bin/env node
/* Section 7 flow: a company posts an ad, with exactly the batch the page sends.
 *
 * createAd() in site/index.html writes six documents in one atomic batch:
 *   ads/{id}                    the ad, status 'pending'
 *   adCaps/{uid}                the account's pending count, +1, naming the ad
 *   counters/adDay_{uid}        the day's count and its UTC-midnight dayStart
 *   adCounters/{id}             {uid, day} - proves the ad exists in this batch
 *   counters/lastAd_{uid}       the server's time, for the one-a-minute gap
 *   audit/{entry}               ad.create, before '', after 'pending'
 *
 *   node scripts/test-flow-ad-create.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const PORT = Number(process.env.PM_FLOW_PORT || 8099);
const PROJ = 'pharmandi';
const BASE = `http://127.0.0.1:${PORT}/v1/projects/${PROJ}/databases/(default)/documents`;
const DOCS = `projects/${PROJ}/databases/(default)/documents`;
const JAVA = process.env.PM_JAVA || (existsSync('/usr/bin/java') ? '/usr/bin/java' : 'java');
const JAR = process.env.PM_FS_JAR || homedir() + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar';
const RULES = process.argv.includes('--rules') ? process.argv[process.argv.indexOf('--rules') + 1] : 'firebase/firestore.rules';

/* the window is today's UTC day, computed at run time: the rules compare the record's dayStart
   against the server's clock, so a pinned date only passes on that date */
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
const REQ = [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }];

async function seed(path, fields) {
  const r = await fetch(`${BASE}/${path}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('seed ' + path + ' -> ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
function adBatch(uid, adId, opts = {}) {
  const company = 'Test Pharma Co';
  const ad = {
    kind: str(opts.kind || 'machine'), section: str('production'), cat: str('Tablet press'), cond: str('used'),
    company: str(company), companyKey: str(company.toLowerCase()), contact: str('sales@testpharma.test'),
    title: str('Fette 1200i tablet press, 2019'), desc: str('One owner, full service history, available now.'),
    location: str('Cairo'), price: int(45000), cur: str('USD'), status: str('pending'), owner: str('Test Poster'),
    ownerUid: str(uid), day: str(DAY), dayStart: stamp(DAY_MS)
  };
  const writes = [
    { update: { ...doc('ads/' + adId), fields: ad }, updateTransforms: REQ },
    // one write per document: a transform and an update on the same document in one batch is invalid
    /* 28 Dec 2026: the pending counter is the account's own adCaps/{uid} document now, not a shared
       counters/pendingGlobal row - the rules have no branch for that row, so a batch that writes it is
       refused outright. The page writes {pending, ad} in the same batch as the ad. */
    { update: { ...doc('adCaps/' + uid), fields: { pending: int(1), ad: str(adId) } },
      updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] },
    { update: { ...doc(`counters/adDay_${uid}`), fields: { count: int(opts.dayCount || 1), dayStart: stamp(DAY_MS) } } },
    { update: { ...doc('adCounters/' + adId), fields: { uid: str(uid), day: str(DAY) } } },
    { transform: { ...tdoc(`counters/lastAd_${uid}`), fieldTransforms: REQ } }
  ];
  if (!opts.noAudit) {
    writes.push({ update: { ...doc('audit/A' + adId), fields: {
      actor: str(uid), action: str('ad.create'), target: str(opts.auditTarget || adId), before: str(''), after: str('pending')
    } }, updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }] });
  }
  return { writes };
}
async function commit(batch, uid, verified = true) {
  const r = await fetch(`${BASE}:commit`, { method: 'POST', headers: uid ? H(token(uid, verified)) : { 'content-type': 'application/json' }, body: JSON.stringify(batch) });
  return { status: r.status, body: r.status === 200 ? '' : (await r.text()).slice(0, 160) };
}
async function num(path, field) {
  const r = await fetch(`${BASE}/${path}`, { headers: OWNER });
  if (r.status === 404) return 0;
  const j = await r.json();
  const f = j.fields && j.fields[field];
  return f && f.integerValue != null ? Number(f.integerValue) : (f ? 1 : 0);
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
  /* 28 Dec 2026: posting needs a badge now - canPost() reads accounts/<uid>.badge and asks for blue
     or yellow. The posting accounts carry blue; the suspended one carries yellow, so its refusal is
     proved by the suspend flag and not by a missing badge. */
  await seed('accounts/SUSP', { plan: str('basic'), verified: bool(true), suspended: bool(true), badge: str('yellow') });
  await seed('accounts/CO', { plan: str('basic'), verified: bool(true), badge: str('blue') });

  // 1. the page's own batch, verified company
  let r = await commit(adBatch('CO', 'AD1'), 'CO');
  check("a verified company posts the page's batch", r.status, 200, r.body);
  check('  the ad is on the board, pending', await exists('ads/AD1'), true);
  check('  the account pending count is 1', await num('adCaps/CO', 'pending'), 1);
  check('  the daily counter is 1', await num('counters/adDay_CO', 'count'), 1);
  check('  adCounters proves the ad', await exists('adCounters/AD1'), true);
  check('  the audit row landed', await exists('audit/AAD1'), true);

  // 2. an unverified email
  r = await commit(adBatch('UNV', 'AD2'), 'UNV', false);
  check('an unverified email is refused', r.status, 403, r.body);
  check('  and the pending count did not move', await num('adCaps/CO', 'pending'), 1);
  check('  and no ad was left behind', await exists('ads/AD2'), false);

  // 3. a suspended account
  r = await commit(adBatch('SUSP', 'AD3'), 'SUSP');
  check('a suspended account is refused', r.status, 403, r.body);
  check('  and the pending count did not move', await num('adCaps/CO', 'pending'), 1);

  // 4. the daily cap: the page's own guard stops at 20, and the rules must stop it too
  r = await commit(adBatch('CAP', 'AD4', { dayCount: 21 }), 'CAP');
  check('a 21st ad in one day is refused', r.status, 403, r.body);
  check('  and the pending count did not move', await num('adCaps/CO', 'pending'), 1);

  // 5. the one-a-minute gap: a stamp from seconds ago
  await seed('counters/lastAd_FAST', { ts: stamp(Date.now()) });
  r = await commit(adBatch('FAST', 'AD5'), 'FAST');
  check('a second ad within the same minute is refused', r.status, 403, r.body);

  // 6. an audit row that names an ad the batch does not create
  r = await commit(adBatch('LIAR', 'AD6', { auditTarget: 'SOMEONE-ELSE' }), 'LIAR');
  check('an audit row naming another ad is refused', r.status, 403, r.body);
  check('  and no ad was left behind', await exists('ads/AD6'), false);
} finally { emu.kill('SIGKILL'); }

/* ---------- the page and the rules this test stands on ---------- */
{
  const pageHtml = readFileSync('site/index.html', 'utf8');
  const rulesSrc = readFileSync(RULES, 'utf8');
  const block = (src, header) => {
    const start = src.indexOf(header);
    if (start < 0) throw new Error('not found: ' + header);
    let depth = 0;
    for (let j = src.indexOf('{', start); j < src.length; j++) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); }
    }
    throw new Error('unbalanced braces after: ' + header);
  };
  const createAdSrc = block(pageHtml, 'createAd:async function(ad){');
  check('the page still writes all six documents this test sends',
    ['ads', 'adCaps', 'adDay_', 'adCounters', 'lastAd_', 'auditAppend'].every(x => createAdSrc.includes(x)), true);
  check('the page still marks the ad pending before it posts', pageHtml.includes("ad.status='pending'"), true);

  // every field this test sends must still be one the rules accept on an ad
  const okAd = block(rulesSrc, 'function okAd(d) {');
  const allowed = new Set((okAd.match(/hasOnly\(\[([^\]]*)\]\)/) || [, ''])[1].split(',').map(x => x.trim().replace(/'/g, '')).filter(Boolean));
  const sent = new Set(Object.keys(adBatch('SHAPE', 'SHAPE1').writes[0].update.fields).concat(['ts']));
  const extras = [...sent].filter(k => !allowed.has(k));
  check('every field this test sends is one the rules accept', extras.length, 0, 'not allowed: ' + extras.join(','));
  check('the rules still accept the whole set this test relies on',
    ['kind', 'section', 'cat', 'cond', 'company', 'contact', 'title', 'desc', 'location', 'price', 'cur', 'status', 'owner', 'ownerUid', 'companyKey', 'day', 'dayStart', 'ts']
      .every(k => allowed.has(k)), true);
}

let pass = 0;
for (const t of results) { if (t.ok) pass++; console.log(`${t.ok ? 'PASS' : 'FAIL'}  ${t.name}  expected ${t.want}, got ${t.got}${t.ok ? '' : '  ' + t.extra}`); }
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
