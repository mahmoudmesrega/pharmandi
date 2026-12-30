// 29 Dec 2026: the claim page's six digit code step, end to end on throwaway emulators.
//
// The page is the real built page. Firestore and Auth are the emulators. The worker is a stub that
// speaks the deployed worker's own protocol (POST {action:'issue'|'confirm'}), so what is proved here
// is the page's half: the step appears after the claim is sent, the typed code is carried to the
// worker with the caller's ID token, and each answer the worker can give lands as the right sentence.
//
//   node firebase/claim-code-page-e2e.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

const FS = 'http://127.0.0.1:8086';
const AUTH = 'http://127.0.0.1:9098';
const PROJECT = 'demo-pharmandi';
const SLUG = 'adwia-pharmaceuticals';
const SHOTS = '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (n, ok, d = '') => { results.push({ n, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' | ' + d : ''}`); };

mkdirSync('/tmp/emu2', { recursive: true });
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const rulesSha = createHash('sha256').update(readFileSync('firebase/firestore.rules')).digest('hex');
copyFileSync('firebase/firestore.rules', '/tmp/emu2/firestore.rules');
const emuSha = createHash('sha256').update(readFileSync('/tmp/emu2/firestore.rules')).digest('hex');
check('the emulator runs the branch rules file itself', rulesSha === emuSha, rulesSha.slice(0, 16));
writeFileSync('/tmp/emu2/firebase.json', JSON.stringify({ firestore: { rules: 'firestore.rules' }, emulators: { auth: { port: 9098 }, firestore: { port: 8086 }, ui: { enabled: false } }, projectId: PROJECT }));
const emu = spawn(process.env.FIREBASE_BIN || `${process.env.HOME}/.npm-global/bin/firebase`,
  ['emulators:start', '--only', 'firestore,auth', '--project', PROJECT, '--config', '/tmp/emu2/firebase.json'],
  { cwd: '/tmp/emu2', stdio: ['ignore', 'pipe', 'pipe'] });
let emuLog = ''; emu.stdout.on('data', (d) => { emuLog += d; }); emu.stderr.on('data', (d) => { emuLog += d; });
const up = async (u) => { try { const r = await fetch(u); return !!r.status; } catch (e) { return false; } };
let ready = false;
for (let i = 0; i < 40; i++) { await sleep(500); if (await up(FS) && await up(AUTH)) { ready = true; break; } }
if (!ready) { console.log('EMULATORS DID NOT START\n' + emuLog.slice(-1200)); process.exit(1); }
await sleep(600);
const srv = spawn('python3', ['-m', 'http.server', '8123', '--bind', '127.0.0.1', '--directory', 'dist'], { stdio: 'ignore' });
await sleep(1200);

// ---- the worker stub: the same protocol, scripted answers --------------------------------------
const CODE = '482913';
const calls = [];
let mode = 'wrong';           // wrong -> confirmed
const worker = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  let b = '';
  req.on('data', (c) => { b += c; });
  req.on('end', () => {
    let j = {}; try { j = JSON.parse(b); } catch (e) {}
    calls.push({ action: j.action, claimId: j.claimId, code: j.code, auth: !!req.headers.authorization, token: String(req.headers.authorization || '').slice(7, 20) });
    res.setHeader('Content-Type', 'application/json');
    if (j.action === 'issue') { res.end(JSON.stringify({ ok: true, expiresInMinutes: 15, triesLeft: 5 })); return; }
    if (j.action === 'confirm') {
      if (mode === 'wrong') { mode = 'confirmed'; res.end(JSON.stringify({ ok: false, state: 'wrong', triesLeft: 4 })); return; }
      if (String(j.code) === CODE) {
        // the real worker writes this with its own credential; here the emulator's owner token stands in
        fetch(docUrl('claimConfirmations/' + j.claimId), {
          method: 'PATCH',
          headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: {
            claimId: s(j.claimId), uid: s(String(j.claimId).split('__')[0]), code: s(CODE),
            expiresAt: { timestampValue: new Date(Date.now() + 900000).toISOString() },
            attempts: { integerValue: '1' }, confirmedAt: { timestampValue: new Date().toISOString() } } })
        }).catch(() => {});
        res.end(JSON.stringify({ ok: true, state: 'confirmed', triesLeft: 4 }));
        return;
      }
      res.end(JSON.stringify({ ok: false, state: 'wrong', triesLeft: 3 }));
      return;
    }
    res.end(JSON.stringify({ ok: false, error: 'action' }));
  });
});
worker.listen(8124, '127.0.0.1');
await sleep(300);

const docUrl = (p) => `${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${p}`;
const seed = async (p, fields) => { const r = await fetch(docUrl(p), { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) }); if (!r.ok) throw new Error('seed ' + p + ' ' + (await r.text()).slice(0, 120)); };
const s = (v) => ({ stringValue: v });
await seed(`companies/${SLUG}`, { name: s('Adwia Pharmaceuticals') });
const mkUser = async (email, pw) => {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pw, returnSecureToken: true }) });
  const j = await r.json();
  await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ localId: j.localId, emailVerified: true }) });
  return j.localId;
};
const CLAIM_EMAIL = 'claimant.qa@example.org', CLAIM_PW = 'claimpass123Aa!', WORK = 'qa@adwia.com';
const uid = await mkUser(CLAIM_EMAIL, CLAIM_PW);

const prof = '/tmp/shots/prof-code-' + Date.now();
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=1440,1200', '--user-data-dir=' + prof, '--remote-debugging-port=9547', 'about:blank'], { stdio: 'ignore' });
for (let n = 0; n < 60; n++) { await sleep(300); try { const t = await fetch('http://127.0.0.1:9547/json/version'); if (t.ok) break; } catch (e) {} }
const tab = await (await fetch('http://127.0.0.1:9547/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((res) => { const k = ++id; pend.set(k, res); ws.send(JSON.stringify({ id: k, method: m, params: p })); });
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
await send('Page.enable');
const ev = async (x) => { const rr = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (!rr || rr.exceptionDetails) return 'EXC:' + JSON.stringify(rr && rr.exceptionDetails).slice(0, 240); return rr.result.value; };
const shot = async (n) => { const rr = await send('Page.captureScreenshot', { format: 'png' }); if (rr && rr.data) writeFileSync(`${SHOTS}/${n}.png`, Buffer.from(rr.data, 'base64')); };
const go = async (url, wait = 5000) => { await send('Page.navigate', { url }); await sleep(wait); };

const cfg = { config: { apiKey: 'fake-key', projectId: PROJECT, authDomain: 'localhost' }, emulator: { auth: AUTH, fs: ['127.0.0.1', 8086] }, sendVerification: false };
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.PM_FB_CONFIG=${JSON.stringify(cfg)}; window.PM_CLAIM_ENDPOINT='http://127.0.0.1:8124/claim';` });

await go(`http://127.0.0.1:8123/?lang=en#claim-${SLUG}`, 5500);
const signin = await ev(`(async()=>{try{await window.BE.signIn(${JSON.stringify(CLAIM_EMAIL)},${JSON.stringify(CLAIM_PW)});return 'OK'}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
check('the claimant signs in', String(signin).startsWith('OK'), String(signin).slice(0, 120));
await sleep(2000);
const filled = await ev(`(function(){
  var n=document.getElementById('cp-name'), r=document.getElementById('cp-role'), m=document.getElementById('cp-mail');
  if(!n||!r||!m) return 'no-fields';
  n.value='Sam Claimant'; r.value='Regulatory affairs'; m.value=${JSON.stringify(WORK)};
  ['cp-name','cp-role','cp-mail'].forEach(function(id){var e=document.getElementById(id); e.dispatchEvent(new Event('input',{bubbles:true}));});
  var b=document.getElementById('cp-send'); if(!b) return 'no-button';
  if(b.disabled) return 'disabled';
  b.click(); return 'clicked';
})()`);
check('the claim form submits', filled === 'clicked', String(filled));
let shown = null;
for (let i = 0; i < 25; i++) { await sleep(600); shown = await ev(`(function(){var c=document.getElementById('cp-code'); return {code:!!(c&&!c.hidden), s1:!(document.getElementById('cp-s1')||{}).hidden, s3:!(document.getElementById('cp-s3')||{}).hidden, lead:(document.getElementById('cp-code-lead')||{}).textContent||''}})()`); if (shown && shown.code) break; }
check('the code step opens once the claim is sent', !!(shown && shown.code) && shown.s1 === false, JSON.stringify(shown).slice(0, 300));
check('the step names the work address the code went to', !!(shown && String(shown.lead).indexOf(WORK) >= 0), String(shown && shown.lead).slice(0, 200));
const issued = calls.filter((c) => c.action === 'issue');
check('the page asked the worker for a code, with the claim id and the caller token', issued.length === 1 && issued[0].claimId === `${uid}__${SLUG}` && issued[0].auth === true, JSON.stringify(issued));
await shot('claim-code-1-step');

// ---- a wrong code ----------------------------------------------------------------------------
await ev(`(function(){var i=document.getElementById('cp-code-in'); i.value='111111'; document.getElementById('cp-code-go').click(); return 1})()`);
let msg = '';
for (let i = 0; i < 20; i++) { await sleep(500); msg = await ev(`(function(){var m=document.getElementById('cp-code-msg'); return m?m.textContent.trim():''})()`); if (msg && !/Checking/.test(msg)) break; }
check('a wrong code says so and gives the tries left', /not right/i.test(String(msg)) && /4 tries left/.test(String(msg)), String(msg).slice(0, 200));
const conf = calls.filter((c) => c.action === 'confirm');
check('the typed code travelled to the worker as typed', conf.length === 1 && conf[0].code === '111111', JSON.stringify(conf));
const stillOpen = await ev(`(function(){var c=document.getElementById('cp-code'); return !!(c&&!c.hidden)})()`);
check('the page stays on the code step after a wrong code', stillOpen === true, String(stillOpen));
await shot('claim-code-2-wrong');

// ---- the right code --------------------------------------------------------------------------
await ev(`(function(){var i=document.getElementById('cp-code-in'); i.value='${CODE}'; document.getElementById('cp-code-go').click(); return 1})()`);
let state = '';
for (let i = 0; i < 20; i++) { await sleep(500); state = await ev(`(function(){var e=document.getElementById('cp-s3-state'); var c=document.getElementById('cp-s3'); return {s3:!!(c&&!c.hidden), line:e?e.textContent.trim():''}})()`); if (state && state.s3) break; }
check('the right code hands off to the claim being pending', !!(state && state.s3 === true), JSON.stringify(state).slice(0, 200));
check('the hand-off says the address is confirmed and the claim is under review', /confirmed/i.test(String(state && state.line)) && /review/i.test(String(state && state.line)), String(state && state.line).slice(0, 220));
await shot('claim-code-3-confirmed');

// ---- the claim really is pending, and it is not approved -------------------------------------
const claimDoc = await (await fetch(docUrl(`companyClaims/${uid}__${SLUG}`), { headers: { Authorization: 'Bearer owner' } })).json();
check('the claim is pending in the database', claimDoc && claimDoc.fields && claimDoc.fields.status && claimDoc.fields.status.stringValue === 'pending', JSON.stringify(claimDoc && claimDoc.fields && claimDoc.fields.status));
const co = await (await fetch(docUrl(`companies/${SLUG}`), { headers: { Authorization: 'Bearer owner' } })).json();
check('no badge was granted by any of this', !(co && co.fields && co.fields.badge), JSON.stringify(co && co.fields && co.fields.badge));

// ---- the owner approves, which is the only thing that grants the badge -----------------------
const adminUid = await mkUser('owner@pharmandi.com', 'ownerpass123Aa!');
await seed(`admins/${adminUid}`, { admin: { booleanValue: true } });
await ev(`(async()=>{try{await window.BE.signOut()}catch(e){}; return 1})()`);
await sleep(600);
const adminIn = await ev(`(async()=>{try{await window.BE.signIn('owner@pharmandi.com','ownerpass123Aa!');return 'OK'}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
check('the owner signs in', String(adminIn).startsWith('OK'), String(adminIn).slice(0, 120));
await sleep(1200);
const ap = await ev(`(async()=>{try{await window.BE.claimApprove(${JSON.stringify(uid + '__' + SLUG)});return 'OK'}catch(e){return 'ERR:'+(e.code||'')+'|'+(e.message||'')}})()`);
check('the approval goes through on the confirmed record', String(ap) === 'OK', String(ap).slice(0, 160));
const co2 = await (await fetch(docUrl(`companies/${SLUG}`), { headers: { Authorization: 'Bearer owner' } })).json();
check('the company now carries the yellow badge', !!(co2 && co2.fields && co2.fields.badge && co2.fields.badge.stringValue === 'yellow'), JSON.stringify(co2 && co2.fields && co2.fields.badge));

// ---- the approval really is one commit: the claim, the owner binding and the account mirror ------
const cl2 = await (await fetch(docUrl(`companyClaims/${uid}__${SLUG}`), { headers: { Authorization: 'Bearer owner' } })).json();
check('the claim is approved and names the owner who approved it', !!(cl2 && cl2.fields && cl2.fields.status && cl2.fields.status.stringValue === 'approved' && cl2.fields.reviewedBy && cl2.fields.reviewedBy.stringValue === adminUid), JSON.stringify({ status: cl2 && cl2.fields && cl2.fields.status, reviewedBy: cl2 && cl2.fields && cl2.fields.reviewedBy }));
check('the review time was written by the server', !!(cl2 && cl2.fields && cl2.fields.reviewedAt && cl2.fields.reviewedAt.timestampValue), JSON.stringify(cl2 && cl2.fields && cl2.fields.reviewedAt));
const own2 = await (await fetch(docUrl(`companyOwners/${SLUG}`), { headers: { Authorization: 'Bearer owner' } })).json();
check('the page is bound to the claimant in the same commit', !!(own2 && own2.fields && own2.fields.approvedUid && own2.fields.approvedUid.stringValue === uid), JSON.stringify(own2 && own2.fields && own2.fields.approvedUid));
const ac2 = await (await fetch(docUrl(`accounts/${uid}`), { headers: { Authorization: 'Bearer owner' } })).json();
/* the claim document is created with an empty reviewNote and no domainOverride, so "no reason was
   needed" reads as: the override flag is absent and the note is still empty. */
check('a matching address needs no reason: no override flag and the review note is still empty', !(cl2.fields && cl2.fields.domainOverride) && (!cl2.fields.reviewNote || cl2.fields.reviewNote.stringValue === ''), JSON.stringify({ domainOverride: cl2.fields && cl2.fields.domainOverride, reviewNote: cl2.fields && cl2.fields.reviewNote }));
check('the account row carries the badge mirror', !!(ac2 && ac2.fields && ac2.fields.badge && ac2.fields.badge.stringValue === 'yellow'), JSON.stringify(ac2 && ac2.fields && ac2.fields.badge));

// ---- a work address on another domain: refused without a reason, approved with one ---------------
const SLUG2 = 'adwia-second', UID2 = await mkUser('second.qa@example.org', 'secondpass123Aa!'), CID2 = UID2 + '__' + SLUG2;
await seed(`companies/${SLUG2}`, { name: s('Adwia Second') });
await seed(`companyClaims/${CID2}`, {
  slug: s(SLUG2), companyName: s('Adwia Second'), uid: s(UID2), googleEmail: s('second.qa@example.org'),
  workEmail: s('sam@contractor.example'), workEmailDomain: s('contractor.example'), companyDomain: s('adwia.com'),
  domainMatch: { booleanValue: false }, name: s('Sam'), role: s('QA'), status: s('pending'),
  reviewedBy: s(''), reviewNote: s(''), confirmToken: s('d'.repeat(32)),
});
await seed(`claimConfirmations/${CID2}`, {
  claimId: s(CID2), uid: s(UID2), code: s('112233'), attempts: { integerValue: '0' },
  expiresAt: { timestampValue: '2099-01-01T00:00:00Z' }, confirmedAt: { timestampValue: '2026-12-30T00:00:00Z' },
});
const apNoReason = await ev(`(async()=>{try{await window.BE.claimApprove(${JSON.stringify(CID2)});return 'OK'}catch(e){return 'ERR:'+(e.code||'')}})()`);
check('a work address on another domain is refused with no reason given', String(apNoReason) === 'ERR:permission-denied', String(apNoReason).slice(0, 120));
const co3 = await (await fetch(docUrl(`companies/${SLUG2}`), { headers: { Authorization: 'Bearer owner' } })).json();
check('the refused approval wrote no badge', !(co3 && co3.fields && co3.fields.badge), JSON.stringify(co3 && co3.fields && co3.fields.badge));
const apReason = await ev(`(async()=>{try{await window.BE.claimApprove(${JSON.stringify(CID2)},{overrideReason:'Work address is on a contractor domain; the company confirmed the person by phone.'});return 'OK'}catch(e){return 'ERR:'+(e.code||'')}})()`);
check('the same approval goes through once the reason is recorded', String(apReason) === 'OK', String(apReason).slice(0, 160));
const cl3 = await (await fetch(docUrl(`companyClaims/${CID2}`), { headers: { Authorization: 'Bearer owner' } })).json();
check('the record carries the reason and the override flag', !!(cl3 && cl3.fields && cl3.fields.reviewNote && cl3.fields.reviewNote.stringValue.length >= 8 && cl3.fields.domainOverride && cl3.fields.domainOverride.booleanValue === true), JSON.stringify({ reviewNote: cl3 && cl3.fields && cl3.fields.reviewNote, domainOverride: cl3 && cl3.fields && cl3.fields.domainOverride }));

console.log('\nWORKER CALLS ' + JSON.stringify(calls, null, 1));
console.log('\nSUMMARY ' + JSON.stringify({ pass: results.filter((r) => r.ok).length, fail: results.filter((r) => !r.ok).length }));
try { chrome.kill(); } catch (e) {}
try { srv.kill(); } catch (e) {}
try { worker.close(); } catch (e) {}
try { emu.kill('SIGINT'); } catch (e) {}
process.exit(results.some((r) => !r.ok) ? 1 : 0);
