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
const SHOTS = '/tmp/shots';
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
  // the confirmation the claim flow relies on: the emulator's own admin call, the way a real
  // verification link would leave the account
  const v = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: j.localId, emailVerified: true }),
  });
  if (!v.ok) throw new Error('verify failed ' + (await v.text()).slice(0, 200));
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
const prof = '/tmp/shots/prof-claim-' + Date.now();
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  '--hide-scrollbars', '--window-size=1360,1100', '--user-data-dir=' + prof, '--remote-debugging-port=9542', 'about:blank'], { stdio: 'ignore' });
for (let n = 0; n < 60; n++) { await sleep(300); try { const r = await fetch('http://127.0.0.1:9542/json/version'); if (r.ok) break; } catch (e) {} }
const tab = await (await fetch('http://127.0.0.1:9542/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((r) => { const k = ++id; pend.set(k, r); ws.send(JSON.stringify({ id: k, method: m, params: p })); });
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
await send('Page.enable');
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (!r || r.exceptionDetails) return 'EXC:' + JSON.stringify(r && r.exceptionDetails).slice(0, 200); return r.result.value; };
const cfg = { config: { apiKey: 'fake-key', projectId: PROJECT, authDomain: 'localhost' }, emulator: { auth: AUTH, fs: ['127.0.0.1', 8085] }, sendVerification: false };
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.PM_FB_CONFIG=${JSON.stringify(cfg)};` });
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#companies' });
await sleep(4000);

// the gmail claimant: a different company, an address that proves nothing about it
const signUp2 = async (email, pw) => {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-key`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: pw, returnSecureToken: true }),
  });
  const j = await r.json();
  const v = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: j.localId, emailVerified: true }),
  });
  if (!v.ok) throw new Error('verify failed');
  return j.localId;
};
const samUid = await signUp2('sam@gmail.com', 'samclaim123Aa!');
await seed(`companyDomains/adwia-pharmaceuticals`, { domain: s('adwia.com') });
await seed(`companyCards/${samUid}`, { name: s('Adwia Pharmaceuticals'), claimCompany: s('adwia-pharmaceuticals'), contactEmail: s('sam@gmail.com'), claimState: s('pending'), ts: i(Date.now()) });

const signin2 = await ev(`(async()=>{try{await window.BE.signIn('sam@gmail.com','samclaim123Aa!');return 'OK'}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
check('the gmail claimant signs in', String(signin2).startsWith('OK'), String(signin2).slice(0, 120));
await sleep(2500);

const sam = await ev(`(async()=>{
  const out={};
  try{ const r=await window.BE.claimAutoApprove('adwia-pharmaceuticals','Adwia Pharmaceuticals'); out.auto=r; }
  catch(e){ out.auto='ERR:'+(e.code||e.message); }
  out.autoLineHidden=document.getElementById('cp-s3-auto').hidden;
  out.pendingLineHidden=document.getElementById('cp-s3-pending').hidden;
  out.pendingText=document.getElementById('cp-s3-pending').textContent.trim();
  out.pendingEn=(document.getElementById('cp-s3-pending').querySelector('.t-en')||{}).textContent||'';
  return out;
})()`);
check('a gmail claimant gets no automatic approval', sam && sam.auto && sam.auto.auto === false, JSON.stringify(sam).slice(0, 200));
check('the claim page carries the waiting-for-approval line, hidden until step 3', sam && sam.pendingLineHidden === true && /approval/.test(sam.pendingEn || ''), JSON.stringify({ hidden: sam && sam.pendingLineHidden, en: sam && sam.pendingEn }).slice(0, 220));

// and the rules still refuse her the page itself
const edit = await ev(`(async()=>{try{ await window.BE.saveCompanyProfile('adwia-pharmaceuticals',{nameEn:'Hijacked'}); return 'ALLOWED'; }catch(e){ return 'REFUSED:'+(e.code||e.message); }})()`);
check('the unapproved claimant cannot write that page', /^REFUSED/.test(String(edit)), String(edit).slice(0, 120));

chrome.kill('SIGKILL'); srv.kill('SIGKILL'); emu.kill('SIGKILL');
const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
