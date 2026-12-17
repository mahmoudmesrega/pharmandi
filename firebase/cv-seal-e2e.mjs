// 17 Dec 2026: the gold seal opens the CVs, the blue one does not, proven in the page and photographed.
// Emulators only, synthetic records.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const FS = 'http://127.0.0.1:8085';
const AUTH = 'http://127.0.0.1:9099';
const PROJECT = 'demo-pharmandi';
const SHOTS = process.env.SHOTS || '/tmp/shots';
const results = [];
const check = (n, ok, d = '') => { results.push({ n, ok, d }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' | ' + d : ''}`); };

const emu = spawn(process.env.FIREBASE_BIN || 'firebase',
  ['emulators:start', '--only', 'firestore,auth', '--project', PROJECT, '--config', process.env.EMU_CONFIG || 'firebase.e2e.json'],
  { cwd: '/tmp/emu', stdio: ['ignore', 'pipe', 'pipe'] });
let emuLog = '';
emu.stdout.on('data', (d) => { emuLog += d; });
emu.stderr.on('data', (d) => { emuLog += d; });
const up = async (u) => { try { const r = await fetch(u); return !!r.status; } catch (e) { return false; } };
let ready = false;
for (let i = 0; i < 90; i++) { await sleep(500); if (await up(FS) && await up(AUTH)) { ready = true; break; } }
if (!ready) { console.log('EMULATORS DID NOT START\n' + emuLog.slice(-1200)); process.exit(1); }
await sleep(800);
const srv = spawn('python3', ['-m', 'http.server', '8123', '--bind', '127.0.0.1', '--directory', process.env.DIST || 'dist'], { stdio: 'ignore' });
await sleep(1200);

const docUrl = (p) => `${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${p}`;
const seed = async (p, fields) => {
  const r = await fetch(docUrl(p), { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('seed failed ' + p + ' ' + (await r.text()).slice(0, 160));
};
const s = (v) => ({ stringValue: v });
const i = (v) => ({ integerValue: String(v) });

const mkAccount = async (email, pw) => {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-key`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pw, returnSecureToken: true }),
  });
  const j = await r.json();
  const v = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: j.localId, emailVerified: true }),
  });
  if (!v.ok) throw new Error('verify failed');
  return j.localId;
};

const GOLD_EMAIL = 'hr@adwia.com', BLUE_EMAIL = 'hr@aug-pharma.com', PW = 'sealpass123Aa!';
const goldUid = await mkAccount(GOLD_EMAIL, PW);
const blueUid = await mkAccount(BLUE_EMAIL, PW);

// two approved companies, one gold and one blue, and one approved CV both would see if allowed
await seed('companyCards/' + goldUid, { name: s('Adwia Pharmaceuticals'), claimCompany: s('adwia-pharmaceuticals'), contactEmail: s(GOLD_EMAIL), claimState: s('approved'), ts: i(Date.now()) });
await seed('companyCards/' + blueUid, { name: s('AUG Pharma'), claimCompany: s('aug-pharma'), contactEmail: s(BLUE_EMAIL), claimState: s('approved'), ts: i(Date.now()) });
await seed('companies/adwia-pharmaceuticals', { name: s('Adwia Pharmaceuticals'), approvedAt: i(Date.now()), approvedBy: s('uid-admin'), approvedUid: s(goldUid), badge: s('yellow') });
await seed('companies/aug-pharma', { name: s('AUG Pharma'), approvedAt: i(Date.now()), approvedBy: s('uid-admin'), approvedUid: s(blueUid), badge: s('blue') });
await seed('cvs/cv-demo-1', {
  name: s('Nour Hassan'), gov: s('cairo'), qual: s('pharmacist'), exp: s('3-5'),
  expText: s('Five years in quality control at a licensed manufacturer in Cairo.'), status: s('approved'), ts: i(Date.now()),
});

const prof = '/tmp/shots/prof-cv-' + Date.now();
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  '--hide-scrollbars', '--window-size=1360,1000', '--user-data-dir=' + prof, '--remote-debugging-port=9546', 'about:blank'], { stdio: 'ignore' });
for (let n = 0; n < 60; n++) { await sleep(300); try { const t = await fetch('http://127.0.0.1:9546/json/version'); if (t.ok) break; } catch (e) {} }
const tab = await (await fetch('http://127.0.0.1:9546/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((res) => { const k = ++id; pend.set(k, res); ws.send(JSON.stringify({ id: k, method: m, params: p })); });
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
await send('Page.enable');
const ev = async (x) => { const rr = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (!rr || rr.exceptionDetails) return 'EXC:' + JSON.stringify(rr && rr.exceptionDetails).slice(0, 200); return rr.result.value; };
const shot = async (n) => { const rr = await send('Page.captureScreenshot', { format: 'png' }); if (rr && rr.data) writeFileSync(`${SHOTS}/${n}.png`, Buffer.from(rr.data, 'base64')); };

const cfg = { config: { apiKey: 'fake-key', projectId: PROJECT, authDomain: 'localhost' }, emulator: { auth: AUTH, fs: ['127.0.0.1', 8085] }, sendVerification: false };
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.PM_FB_CONFIG=${JSON.stringify(cfg)};` });

const run = async (email, tag) => {
  await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#cvs' });
  await sleep(4500);
  await ev(`(async()=>{try{ if(window.BE&&BE.signOut) await window.BE.signOut(); }catch(e){} return 1})()`);
  await sleep(1500);
  const si = await ev(`(async()=>{try{await window.BE.signIn(${JSON.stringify(email)},${JSON.stringify(PW)});return 'OK'}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
  check(tag + ': signs in', String(si).startsWith('OK'), String(si).slice(0, 100));
  await sleep(6000);
  await ev(`(function(){var d=document.getElementById('kind-dlg'); if(d&&d.open) d.close(); return 1})()`);
  await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#cvs' });
  await sleep(7000);
  await ev(`(function(){var d=document.getElementById('kind-dlg'); if(d&&d.open) d.close(); return 1})()`);
  const state = await ev(`(function(){
    var lock=document.querySelector('#cvs .cv-lock'), list=document.getElementById('cv-list');
    var cards=list?list.querySelectorAll('.cv-card').length:0;
    return {lock:!!lock, cards:cards, count:document.getElementById('cv-count')?document.getElementById('cv-count').textContent:''};
  })()`);
  await shot('cv_' + tag);
  return state;
};

const goldState = await run(GOLD_EMAIL, 'gold');
check('the gold company opens the CVs', goldState && goldState.lock === false, JSON.stringify(goldState));
const blueState = await run(BLUE_EMAIL, 'blue');
// the same lock card in Arabic, and the corrected intro line in both languages
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=ar#cvs' });
await sleep(7000);
await ev(`(function(){var d=document.getElementById('kind-dlg'); if(d&&d.open) d.close(); return 1})()`);
await sleep(1200);
await shot('cv_blue_ar');
const arLock = await ev(`(function(){var l=document.querySelector('#cvs .cv-lock'); return l?l.innerText.replace(/\s+/g,' ').trim():''})()`);
check('the Arabic lock card carries his sentence', /الشارة الذهبية/.test(arLock) && /pharmandi9@gmail.com/.test(arLock), arLock.slice(0, 200));
const enIntro = await ev(`(function(){var p=document.querySelector('#cvs .cv-head p, #cvs .sec-head p'); return p?p.innerText.replace(/\s+/g,' ').trim():''})()`);
console.log('INTRO', JSON.stringify(enIntro).slice(0, 300));
check('the blue-only company is refused', blueState && blueState.lock === true, JSON.stringify(blueState));

chrome.kill('SIGKILL'); srv.kill('SIGKILL'); emu.kill('SIGKILL');
const pass = results.filter((x) => x.ok).length;
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
