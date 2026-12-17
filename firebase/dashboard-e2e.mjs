// 17 Dec 2026: the end-to-end proof for the company dashboard and the verification policy.
// Everything here runs against throwaway emulators: the Firestore emulator with the real rules file,
// the Auth emulator, and the built site served from disk. No real project is touched.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const FS = 'http://127.0.0.1:8085';
const AUTH = 'http://127.0.0.1:9099';
const PROJECT = 'demo-pharmandi';
const SLUG = 'aug-pharma';
const OWNER_EMAIL = 'ops@aug-pharma.com';
const OWNER_PW = 'claimtest123Aa!';
const SHOTS = process.env.SHOTS || '/tmp/shots';
const results = [];
const check = (n, ok, d = '') => { results.push({ n, ok, d }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' | ' + d : ''}`); };

// ---- emulators ------------------------------------------------------------------------------
const emu = spawn(process.env.FIREBASE_BIN || 'firebase',
  ['emulators:start', '--only', 'firestore,auth', '--project', PROJECT, '--config', process.env.EMU_CONFIG || 'firebase.e2e.json'],
  { cwd: '/tmp/emu', stdio: ['ignore', 'pipe', 'pipe'] });
let emuLog = '';
emu.stdout.on('data', (d) => { emuLog += d; });
emu.stderr.on('data', (d) => { emuLog += d; });
const up = async (u) => { try { const r = await fetch(u); return !!r.status; } catch (e) { return false; } };
let ready = false;
for (let i = 0; i < 90; i++) {
  await sleep(500);
  if (await up(FS) && await up(AUTH + '/emulator/v1/projects/' + PROJECT + '/config')) { ready = true; break; }
}
if (!ready) { console.log('EMULATORS DID NOT START\n' + emuLog.slice(-1500)); process.exit(1); }
await sleep(800);

const srv = spawn('python3', ['-m', 'http.server', '8123', '--bind', '127.0.0.1', '--directory', process.env.DIST || 'dist'], { stdio: 'ignore' });
await sleep(1200);

const docUrl = (p) => `${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${p}`;
const seed = async (p, fields) => {
  const r = await fetch(docUrl(p), {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!r.ok) throw new Error('seed failed ' + p + ' ' + (await r.text()).slice(0, 200));
};
const s = (v) => ({ stringValue: v });
const i = (v) => ({ integerValue: String(v) });
const l = (arr) => ({ arrayValue: { values: arr.map((x) => ({ stringValue: x })) } });

// ---- the claimant's account, confirmed the way the claim flow confirms it ---------------------
const signUp = async () => {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-key`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: OWNER_EMAIL, password: OWNER_PW, returnSecureToken: true }),
  });
  const j = await r.json();
  if (!j.localId) throw new Error('auth signUp failed ' + JSON.stringify(j).slice(0, 300));
  // the confirmation the claim flow relies on
  await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:update?key=fake-key`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: j.localId, emailVerified: true }),
  });
  return j.localId;
};
const uid = await signUp();
check('a confirmed own-domain account exists on the emulator', !!uid, 'uid=' + uid);

// ---- the documents the admin's approval leaves behind ------------------------------------------
await seed(`companyDomains/${SLUG}`, { domain: s('aug-pharma.com') });
await seed(`companies/${SLUG}`, { name: s('AUG Pharma'), approvedAt: i(Date.now()), approvedBy: s('uid-admin'), approvedUid: s(uid), badge: s('blue') });
await seed(`companyCards/${uid}`, { name: s('AUG Pharma'), claimCompany: s(SLUG), contactEmail: s(OWNER_EMAIL), claimState: s('verified'), ts: i(Date.now()) });
await seed(`companyProfiles/${SLUG}`, {
  nameEn: s('AUG Pharma'), nameAr: s('شركة أوج فارما'), oneLineEn: s('Egyptian pharmaceutical manufacturer.'),
  site: s('https://aug-pharma.com'), updatedAt: i(Date.now()), updatedBy: s(uid),
});
await seed(`companyContacts/${SLUG}`, { phone: l(['+20 2 1234 5678']), email: s(OWNER_EMAIL), updatedAt: i(Date.now()), updatedBy: s(uid) });

// ---- the browser ----------------------------------------------------------------------------
const prof = '/tmp/shots/prof-e2e-' + Date.now();
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  '--hide-scrollbars', '--window-size=1360,1100', '--user-data-dir=' + prof, '--remote-debugging-port=9541', 'about:blank'], { stdio: 'ignore' });
for (let n = 0; n < 60; n++) { await sleep(300); try { const r = await fetch('http://127.0.0.1:9541/json/version'); if (r.ok) break; } catch (e) {} }
const tab = await (await fetch('http://127.0.0.1:9541/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((r) => { const k = ++id; pend.set(k, r); ws.send(JSON.stringify({ id: k, method: m, params: p })); });
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
await send('Page.enable');
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (!r || r.exceptionDetails) return 'EXC:' + JSON.stringify(r && r.exceptionDetails).slice(0, 200); return r.result.value; };
const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); if (r && r.data) writeFileSync(`${SHOTS}/${n}.png`, Buffer.from(r.data, 'base64')); };

const cfg = { config: { apiKey: 'fake-key', projectId: PROJECT, authDomain: 'localhost' }, emulator: { auth: AUTH, fs: ['127.0.0.1', 8085] }, sendVerification: false };
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.PM_FB_CONFIG=${JSON.stringify(cfg)};` });
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#dash-' + SLUG });
await sleep(4000);
check('the app loads against the emulators', await ev('!!window.BE') === true);

// sign in with the approved company's own account
const signin = await ev(`(async()=>{try{await window.BE.signIn(${JSON.stringify(OWNER_EMAIL)},${JSON.stringify(OWNER_PW)});return 'OK'}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
check('the approved company signs in', String(signin).startsWith('OK'), String(signin).slice(0, 120));
await sleep(4000);

const gateState = await ev(`(function(){var g=document.querySelector('#dash .dash-grid');return {grid:g?getComputedStyle(g).display:'none',pending:!document.getElementById('dash-gate-pending').hidden,signin:!document.getElementById('dash-gate-signin').hidden,uid:(window.BE&&BE.uid&&BE.uid())||''}})()`);
check('the dashboard opens for the approved owner (not the gate)', gateState && gateState.grid !== 'none' && !gateState.pending, JSON.stringify(gateState));
const before = await ev(`(function(){var v=function(x){var e=document.getElementById(x);return e?e.value:null};return {nameEn:v('d-nameEn'),oneLineEn:v('d-oneLineEn'),addressEn:v('d-addressEn'),founded:v('d-founded'),site:v('d-site')}})()`);
check('the page loads the record that is already saved', before && before.nameEn === 'AUG Pharma' && /Egyptian/.test(before.oneLineEn || ''), JSON.stringify(before));
await shot('e2e_1_dashboard_before');

// ---- the save ---------------------------------------------------------------------------------
const NEW_LINE = 'Sterile injectables and oral solids, made in Egypt since 1990.';
const save = await ev(`(async()=>{
  var set=function(x,v){var e=document.getElementById(x); if(e) e.value=v;};
  set('d-oneLineEn', ${JSON.stringify(NEW_LINE)});
  set('d-addressEn','Plot 12, Third Industrial Zone, Cairo');
  set('d-founded','1990');
  document.getElementById('d-save-page').click();
  await new Promise(function(r){setTimeout(r,4000)});
  var m=document.getElementById('d-msg-page');
  return {msg:m?m.textContent:'', hidden:m?m.hidden:null};
})()`);
check('the dashboard reports the save', save && /saved|محفوظ|تم/i.test(save.msg || ''), JSON.stringify(save).slice(0, 200));
await shot('e2e_2_dashboard_after_save');

// ---- the reload -------------------------------------------------------------------------------
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#dash-' + SLUG });
await sleep(6000);
const after = await ev(`(function(){var v=function(x){var e=document.getElementById(x);return e?e.value:null};return {nameEn:v('d-nameEn'),oneLineEn:v('d-oneLineEn'),addressEn:v('d-addressEn'),founded:v('d-founded'),site:v('d-site'),pending:!document.getElementById('dash-gate-pending').hidden}})()`);
check('after a reload the page shows the new values', after && after.oneLineEn === NEW_LINE && after.founded === '1990' && after.addressEn === 'Plot 12, Third Industrial Zone, Cairo', JSON.stringify(after).slice(0, 300));
await shot('e2e_3_dashboard_after_reload');

// ---- what the record itself holds ---------------------------------------------------------------
const rec = await fetch(docUrl(`companyProfiles/${SLUG}`), { headers: { Authorization: 'Bearer owner' } });
const recJ = await rec.json();
const stored = { oneLineEn: recJ.fields?.oneLineEn?.stringValue, founded: recJ.fields?.founded?.stringValue, addressEn: recJ.fields?.addressEn?.stringValue, updatedBy: recJ.fields?.updatedBy?.stringValue };
check('Firestore itself holds the new values, written by the owner', stored.oneLineEn === NEW_LINE && stored.founded === '1990' && stored.updatedBy === uid, JSON.stringify(stored).slice(0, 250));

// ---- the policy, through the rules, in the same session ------------------------------------------
const autoSame = await ev(`(async()=>{try{await window.BE.claimAutoApprove(${JSON.stringify(SLUG)},'AUG Pharma');return 'OK'}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
check('an own-domain confirmed account approves its company automatically', autoSame === 'OK', String(autoSame).slice(0, 120));

chrome.kill('SIGKILL');
srv.kill('SIGKILL');
emu.kill('SIGKILL');

const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} passed`);
writeFileSync('/tmp/shots/e2e-results.json', JSON.stringify(results, null, 1));
process.exit(pass === results.length ? 0 : 1);
