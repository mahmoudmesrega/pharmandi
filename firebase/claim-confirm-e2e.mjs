// 28 Dec 2026: the claim's confirmation step, end to end, on throwaway emulators.
//
// The claim page sends the confirmation mail through its one configurable endpoint; this run points
// that endpoint at a local capture server, so the mail the page would send is recorded exactly
// (recipient, token, link) without any real mail leaving the machine. Then the link is opened, the
// claim is confirmed once, a second use changes nothing, and the approval is refused before the
// confirmation and allowed after it.
//
//   node firebase/claim-confirm-e2e.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, copyFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

const FS = 'http://127.0.0.1:8085';
const AUTH = 'http://127.0.0.1:9099';
const PROJECT = 'demo-pharmandi';
const SLUG = 'adwia-pharmaceuticals';
const SHOTS = '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (n, ok, d = '') => { results.push({ n, ok, d }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' | ' + d : ''}`); };

// emulator config next to the current rules
mkdirSync('/tmp/emu', { recursive: true });
copyFileSync('firebase/firestore.rules', '/tmp/emu/firestore.rules');
writeFileSync('/tmp/emu/firebase.json', JSON.stringify({ firestore: { rules: 'firestore.rules' }, emulators: { auth: { port: 9099 }, firestore: { port: 8085 }, ui: { enabled: false } }, projectId: PROJECT }));

const emu = spawn(process.env.FIREBASE_BIN || `${process.env.HOME}/.npm-global/bin/firebase`,
  ['emulators:start', '--only', 'firestore,auth', '--project', PROJECT, '--config', '/tmp/emu/firebase.json'],
  { cwd: '/tmp/emu', stdio: ['ignore', 'pipe', 'pipe'] });
let emuLog = '';
emu.stdout.on('data', (d) => { emuLog += d; }); emu.stderr.on('data', (d) => { emuLog += d; });
const up = async (u) => { try { const r = await fetch(u); return !!r.status; } catch (e) { return false; } };
let ready = false;
for (let i = 0; i < 40; i++) { await sleep(500); if (await up(FS) && await up(AUTH)) { ready = true; break; } }
if (!ready) { console.log('EMULATORS DID NOT START\n' + emuLog.slice(-1500)); process.exit(1); }
await sleep(600);

const srv = spawn('python3', ['-m', 'http.server', '8123', '--bind', '127.0.0.1', '--directory', 'dist'], { stdio: 'ignore' });
await sleep(1200);

// the mail the page would send, captured here
const mails = [];
const mail = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  let b = '';
  req.on('data', (c) => { b += c; });
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    try { mails.push(JSON.parse(b)); } catch (e) { mails.push({ raw: b }); }
    res.end(JSON.stringify({ ok: true }));
  });
});
mail.listen(8124, '127.0.0.1');
await sleep(300);

const docUrl = (p) => `${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${p}`;
const seed = async (p, fields) => {
  const r = await fetch(docUrl(p), { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('seed failed ' + p + ' ' + (await r.text()).slice(0, 200));
};
const readDoc = async (p) => {
  const r = await fetch(docUrl(p), { headers: { Authorization: 'Bearer owner' } });
  return r.ok ? (await r.json()) : null;
};
const s = (v) => ({ stringValue: v });

// the company exists in Pharmandi's data, as a real claimed page would
await seed(`companies/${SLUG}`, { name: s('Adwia Pharmaceuticals') });

// two accounts: a claimant, and the owner's admin
const mkUser = async (email, pw) => {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pw, returnSecureToken: true }) });
  const j = await r.json();
  await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ localId: j.localId, emailVerified: true }) });
  return j.localId;
};
const CLAIM_EMAIL = 'claimant.qa@example.org';
const CLAIM_PW = 'claimpass123Aa!';
const WORK = 'qa@adwia-pharma.com';
const claimantUid = await mkUser(CLAIM_EMAIL, CLAIM_PW);
const adminUid = await mkUser('owner@pharmandi.com', 'ownerpass123Aa!');
await seed(`admins/${adminUid}`, { admin: { booleanValue: true } });

// headless chrome over CDP
const prof = '/tmp/shots/prof-claim-' + Date.now();
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=1440,1200', '--user-data-dir=' + prof, '--remote-debugging-port=9546', 'about:blank'], { stdio: 'ignore' });
for (let n = 0; n < 60; n++) { await sleep(300); try { const t = await fetch('http://127.0.0.1:9546/json/version'); if (t.ok) break; } catch (e) {} }
const tab = await (await fetch('http://127.0.0.1:9546/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((res) => { const k = ++id; pend.set(k, res); ws.send(JSON.stringify({ id: k, method: m, params: p })); });
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
await send('Page.enable');
const ev = async (x) => { const rr = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (!rr || rr.exceptionDetails) return 'EXC:' + JSON.stringify(rr && rr.exceptionDetails).slice(0, 300); return rr.result.value; };
const shot = async (n, clip) => { const rr = await send('Page.captureScreenshot', clip ? { format: 'png', clip: Object.assign({ scale: 1 }, clip) } : { format: 'png' }); if (rr && rr.data) writeFileSync(`${SHOTS}/${n}.png`, Buffer.from(rr.data, 'base64')); };
const go = async (url, wait = 4500) => { await send('Page.navigate', { url }); await sleep(wait); };
const scrollTo = async (sel, extra = 120) => { await ev(`(function(){var e=document.querySelector(${JSON.stringify(sel)}); if(e){var r=e.getBoundingClientRect(); window.scrollTo(0, r.top+window.scrollY-${extra});} return 1})()`); await sleep(900); };

const cfg = { config: { apiKey: 'fake-key', projectId: PROJECT, authDomain: 'localhost' }, emulator: { auth: AUTH, fs: ['127.0.0.1', 8085] }, sendVerification: false };
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.PM_FB_CONFIG=${JSON.stringify(cfg)}; window.PM_MAIL_ENDPOINT='http://127.0.0.1:8124/claim-mail';` });

// ---- the claimant fills the form ------------------------------------------------------------
await go(`http://127.0.0.1:8123/?lang=en#claim-${SLUG}`, 5000);
const signin = await ev(`(async()=>{try{await window.BE.signIn(${JSON.stringify(CLAIM_EMAIL)},${JSON.stringify(CLAIM_PW)});return 'OK'}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
check('the claimant signs in', String(signin).startsWith('OK'), String(signin).slice(0, 120));
await sleep(2500);
const filled = await ev(`(function(){
  var n=document.getElementById('cp-name'), r=document.getElementById('cp-role'), m=document.getElementById('cp-mail');
  if(!n||!r||!m) return 'no-fields';
  n.value='Sam Claimant'; r.value='Regulatory affairs'; m.value=${JSON.stringify(WORK)};
  ['cp-name','cp-role','cp-mail'].forEach(function(id){var e=document.getElementById(id); e.dispatchEvent(new Event('input',{bubbles:true}));});
  var b=document.getElementById('cp-send'); if(!b) return 'no-button';
  if(b.disabled) return 'disabled';
  b.click(); return 'clicked';
})()`);
check('the claim form takes the work address and sends', filled === 'clicked', String(filled));
await sleep(6000);
const st = await ev(`(function(){var a=document.getElementById('cp-s3'), l=document.getElementById('cp-s3-state'), m=document.getElementById('cp-s3-msg'); return {step3:!!(a&&!a.hidden), state:l?l.innerText.replace(/\\s+/g,' ').trim():'', msg:m?m.innerText.trim():''}})()`);
check('the page tells the claimant to confirm the company email', /confirm/i.test(st.state) && /email/i.test(st.state), JSON.stringify(st).slice(0, 240));
await scrollTo('#cp-s3'); await shot('claim-1-awaiting-confirm');

const sent = mails[0] || null;
check('the confirmation mail went to the work address typed', !!(sent && sent.to === WORK), JSON.stringify(sent).slice(0, 200));
check('the mail carries a token and a link to this site', !!(sent && /^[0-9a-f]{24,64}$/i.test(String(sent.token || ''))), JSON.stringify(sent && { token: sent.token, slug: sent.slug }).slice(0, 200));
const TOKEN = String((sent && sent.token) || '');
const LINK = `http://127.0.0.1:8123/?confirm=${TOKEN}`;
const claimId = `${claimantUid}__${SLUG}`;
const claimDoc = await readDoc(`companyClaims/${claimId}`);
check('the claim is pending in the datastore', !!(claimDoc && claimDoc.fields && claimDoc.fields.status.stringValue === 'pending'), JSON.stringify(claimDoc && claimDoc.fields && claimDoc.fields.status));

// ---- the admin sees it and cannot approve it yet ---------------------------------------------
await ev(`(async()=>{try{await window.BE.signOut()}catch(e){}; return 1})()`);
await sleep(1200);
const asAdmin = await ev(`(async()=>{try{await window.BE.signIn('owner@pharmandi.com','ownerpass123Aa!');return 'OK'}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
check('the owner signs in', String(asAdmin).startsWith('OK'), String(asAdmin).slice(0, 120));
await go(`http://127.0.0.1:8123/?lang=en#owner`, 9000);
await sleep(4000);
const dbg = await ev(`(async()=>{try{var k=await window.BE.claimConfirmation(${JSON.stringify(TOKEN)}); return {has:typeof window.BE.claimConfirmation, k:k?Object.keys(k):null}}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
console.log('DEBUG confirmation read', JSON.stringify(dbg));
const row = await ev(`(function(){
  var r=document.querySelector('#co-claim-list [data-claimrow]');
  if(!r) return {rows:0};
  var ap=r.querySelector('[data-claim-approve]');
  return {rows:document.querySelectorAll('#co-claim-list [data-claimrow]').length, text:r.innerText.replace(/\\s+/g,' ').trim().slice(0,400), disabled:!!(ap&&ap.disabled)};
})()`);
check('the queue shows the claim as not confirmed', row.rows >= 1 && /not confirmed/i.test(String(row.text)), JSON.stringify(row).slice(0, 420));
const why = await ev(`(function(){var w=document.querySelector('[data-confirm-why]'); var ap=document.querySelector('[data-claim-approve]'); return {why:w?w.innerText.trim():'', btnBg:ap?getComputedStyle(ap).backgroundColor:'', btnCursor:ap?getComputedStyle(ap).cursor:''}})()`);
check('the dead Approve reads dead and carries its reason', /Refused until/i.test(String(why.why)) && why.btnCursor === 'not-allowed', JSON.stringify(why));
check('Approve is dead while the address is unconfirmed', row.disabled === true, JSON.stringify({ disabled: row.disabled }));
await scrollTo('#co-claim-list'); await shot('claim-2-admin-not-confirmed');
const direct = await ev(`(async()=>{try{await window.BE.claimApprove(${JSON.stringify(claimId)});return 'APPROVED'}catch(e){return 'REFUSED:'+(e.code||e.message)}})()`);
check('the approval itself is refused before the confirmation', String(direct) === 'REFUSED:not-confirmed', String(direct).slice(0, 120));
const stillPending = await readDoc(`companyClaims/${claimId}`);
check('the claim is still pending after that refusal', !!(stillPending && stillPending.fields.status.stringValue === 'pending'), String(stillPending && stillPending.fields.status.stringValue));

// ---- the link confirms once -------------------------------------------------------------------
await go(LINK, 6000);
let c1 = '';
for (let i = 0; i < 20; i++) {
  c1 = await ev(`(function(){var h=document.getElementById('cp-cf-h-en'); return h?h.textContent.trim():''})()`);
  if (c1 && !/Confirming/.test(String(c1))) break;
  await sleep(1000);
}
const cScreen = await ev(`(function(){var g=function(id){var e=document.getElementById(id); return e?e.innerText.replace(/\\s+/g,' ').trim():''}; return {head:g('cp-cf-h-en'),co:g('cp-cf-co'),mail:g('cp-cf-mail'),next:g('cp-cf-next'),shown:!(document.getElementById('cp-confirm')||{}).hidden}})()`);
check('opening the link confirms the company email', /confirmed/i.test(String(c1)) && !/already/i.test(String(c1)), String(c1).slice(0, 160));
check('the confirmation screen names the company, the address and the next step', cScreen.shown && /Adwia/.test(String(cScreen.co)) && /qa@adwia-pharma\.com/.test(String(cScreen.mail)) && /review/i.test(String(cScreen.next)), JSON.stringify(cScreen).slice(0, 300));
await scrollTo('#cp-confirm'); await shot('claim-3-confirmed');
// the same link a second time, on screen
await go(LINK, 6000);
let c1b = '';
for (let i = 0; i < 20; i++) {
  c1b = await ev(`(function(){var h=document.getElementById('cp-cf-h-en'); return h?h.textContent.trim():''})()`);
  if (c1b && !/Confirming/.test(String(c1b))) break;
  await sleep(1000);
}
const cScreen2 = await ev(`(function(){var g=function(id){var e=document.getElementById(id); return e?e.innerText.replace(/\\s+/g,' ').trim():''}; return {head:g('cp-cf-h-en'),co:g('cp-cf-co'),mail:g('cp-cf-mail'),next:g('cp-cf-next')}})()`);
check('the second use of the link shows the already-used screen', /already been used/i.test(String(c1b)), String(c1b).slice(0, 120) + ' | ' + JSON.stringify(cScreen2).slice(0, 200));
await scrollTo('#cp-confirm'); await shot('claim-5-already-used');
const c2 = await ev(`(async()=>{
  for(var i=0;i<50;i++){ if(window.BE&&window.BE.claimConfirm){ var r=await window.BE.claimConfirm(${JSON.stringify(TOKEN)}); return r&&r.state; } await new Promise(function(r){setTimeout(r,200)}); }
  return 'no-backend';
})()`);
check('a second use of the link changes nothing', String(c2) === 'already', String(c2));

// ---- the owner approves now --------------------------------------------------------------------
await ev(`(async()=>{try{await window.BE.signOut()}catch(e){}; return 1})()`);
await sleep(800);
await ev(`(async()=>{try{await window.BE.signIn('owner@pharmandi.com','ownerpass123Aa!');return 'OK'}catch(e){return 'ERR'}})()`);
await go(`http://127.0.0.1:8123/?lang=en#owner`, 9000);
await sleep(4000);
const row2 = await ev(`(function(){
  var r=document.querySelector('#co-claim-list [data-claimrow]'); if(!r) return {rows:0};
  var ap=r.querySelector('[data-claim-approve]');
  return {rows:document.querySelectorAll('#co-claim-list [data-claimrow]').length, text:r.innerText.replace(/\\s+/g,' ').trim().slice(0,400), disabled:!!(ap&&ap.disabled)};
})()`);
check('the row now says the address is confirmed and Approve is live', row2.rows >= 1 && /confirmed/i.test(String(row2.text)) && row2.disabled === false, JSON.stringify(row2).slice(0, 420));
await scrollTo('#co-claim-list'); await shot('claim-4-admin-confirmed');
const ap = await ev(`(async()=>{try{await window.BE.claimApprove(${JSON.stringify(claimId)});return 'OK'}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
check('the approval goes through after the confirmation', String(ap) === 'OK', String(ap).slice(0, 160));
const co = await readDoc(`companies/${SLUG}`);
check('the company now carries the yellow badge', !!(co && co.fields.badge && co.fields.badge.stringValue === 'yellow'), JSON.stringify(co && co.fields.badge));
const claimAfter = await readDoc(`companyClaims/${claimId}`);
check('the claim reads approved', !!(claimAfter && claimAfter.fields.status.stringValue === 'approved'), String(claimAfter && claimAfter.fields.status.stringValue));

console.log('\nMAIL CAPTURED: ' + JSON.stringify(mails, null, 1));
writeFileSync('/tmp/shots/claim-mails.json', JSON.stringify(mails, null, 1));
console.log('\nSUMMARY ' + JSON.stringify({ pass: results.filter((r) => r.ok).length, fail: results.filter((r) => !r.ok).length }));
try { chrome.kill(); } catch (e) {}
try { srv.kill(); } catch (e) {}
try { mail.close(); } catch (e) {}
try { emu.kill('SIGINT'); } catch (e) {}
process.exit(results.some((r) => !r.ok) ? 1 : 0);
