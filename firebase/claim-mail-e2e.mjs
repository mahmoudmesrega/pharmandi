// 17 Dec 2026: the manual claim path, clicked all the way through, on throwaway emulators.
//
// A claimant with an address that is not on the company's domain: she fills step 1, the page makes her
// account and Firebase sends its confirmation mail (the emulator's own outbox), she opens the link,
// comes back, presses "I pressed it", and lands on step 3 in the waiting state. Then his approval is
// written the way his admin panel writes it, and the same account opens the dashboard.
//
//   DIST=dist FIREBASE_BIN=... node firebase/claim-mail-e2e.mjs
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const FS = 'http://127.0.0.1:8085';
const AUTH = 'http://127.0.0.1:9099';
const PROJECT = 'demo-pharmandi';
const SLUG = 'adwia-pharmaceuticals';
const CLAIM_EMAIL = 'sam@distributor-pharma.com';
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
  if (!r.ok) throw new Error('seed failed ' + p + ' ' + (await r.text()).slice(0, 200));
};
const s = (v) => ({ stringValue: v });
const i = (v) => ({ integerValue: String(v) });

// the company's own domain, the way the seed leaves it
await seed(`companyDomains/${SLUG}`, { domain: s('adwia.com') });

const prof = '/tmp/shots/prof-mail-' + Date.now();
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  '--hide-scrollbars', '--window-size=1360,1100', '--user-data-dir=' + prof, '--remote-debugging-port=9544', 'about:blank'], { stdio: 'ignore' });
for (let n = 0; n < 60; n++) { await sleep(300); try { const r = await fetch('http://127.0.0.1:9544/json/version'); if (r.ok) break; } catch (e) {} }
const tab = await (await fetch('http://127.0.0.1:9544/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((r) => { const k = ++id; pend.set(k, r); ws.send(JSON.stringify({ id: k, method: m, params: p })); });
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
await send('Page.enable');
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (!r || r.exceptionDetails) return 'EXC:' + JSON.stringify(r && r.exceptionDetails).slice(0, 300); return r.result.value; };
const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); if (r && r.data) writeFileSync(`${SHOTS}/${n}.png`, Buffer.from(r.data, 'base64')); };

const cfg = { config: { apiKey: 'fake-key', projectId: PROJECT, authDomain: 'localhost' }, emulator: { auth: AUTH, fs: ['127.0.0.1', 8085] }, sendVerification: true };
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.PM_FB_CONFIG=${JSON.stringify(cfg)};` });
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#claim-' + SLUG });
await sleep(4500);
check('the claim page opens on the company', await ev(`!!document.getElementById('cp-send')`) === true);

// step 1: her name and a gmail address
const step1 = await ev(`(async()=>{
  var set=function(id,v){var e=document.getElementById(id); if(e) e.value=v;};
  set('cp-name','Sam Claimant');
  set('cp-role','Regulatory affairs');
  set('cp-mail',${JSON.stringify(CLAIM_EMAIL)});
  document.getElementById('cp-mail').dispatchEvent(new Event('input',{bubbles:true}));
  await new Promise(function(r){setTimeout(r,300)});
  document.getElementById('cp-send').click();
  await new Promise(function(r){setTimeout(r,6000)});
  var m=document.getElementById('cp-s1-msg');
  var s2=document.getElementById('cp-s2');
  return {msg:m?m.textContent.trim():'', step2: s2? !s2.hidden : null};
})()`);
check('step 1 takes her address and the page moves on', step1 && step1.step2 === true, JSON.stringify(step1).slice(0, 220));

// the mail the emulator actually holds
const outbox = await (await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
const mail = (outbox.oobCodes || []).filter((o) => o.email === CLAIM_EMAIL && o.requestType === 'VERIFY_EMAIL').pop();
check('the confirmation mail was sent to her address', !!mail, JSON.stringify(outbox.oobCodes || []).slice(0, 200));

// she opens the link
if (mail) {
  const r = await fetch(mail.oobLink);
  check('the link in that mail confirms the address', r.ok, 'status=' + r.status);
}
// the account the page just made for her
const uid = await ev(`(async()=>{ try{ await window.BE.reloadUser(); }catch(e){} return window.BE.uid(); })()`);
const confirmed = await ev(`(async()=>{ try{ const r=await window.BE.reloadUser(); return !!(r&&r.emailVerified); }catch(e){ return false; } })()`);
check('the address is now confirmed on the account', confirmed === true, 'uid=' + uid);
if (!uid) { console.log('no uid, stopping'); process.exit(1); }

// back on the page: "I pressed it"
const step2 = await ev(`(async()=>{
  var b=document.getElementById('cp-verify'); if(!b) return 'no-button';
  b.click();
  await new Promise(function(r){setTimeout(r,6000)});
  var auto=document.getElementById('cp-s3-auto'), pend=document.getElementById('cp-s3-pending');
  var seal=document.querySelector('#cp-s3 .seal'), dash=document.getElementById('cp-open-dash');
  var vis=function(e){ return !!e && !e.hidden && getComputedStyle(e).display!=='none'; };
  return {step3: !document.getElementById('cp-s3').hidden, auto: vis(auto), pending: vis(pend),
          seal: vis(seal), dash: vis(dash),
          pendingText: pend? pend.querySelector('.t-en').textContent.trim() : ''};
})()`);
check('she reaches step 3', step2 && step2.step3 === true, JSON.stringify(step2).slice(0, 200));
check('a gmail claimant is told the claim is waiting for approval', step2 && step2.pending === true && step2.auto === false, JSON.stringify({ pending: step2 && step2.pending, auto: step2 && step2.auto }).slice(0, 160));
check('no seal and no dashboard button while it waits', step2 && step2.seal === false && step2.dash === false, JSON.stringify({ seal: step2 && step2.seal, dash: step2 && step2.dash }));
await shot('e2e_10_claim_waiting');

// the card the flow left behind
const card = await (await fetch(docUrl(`companyCards/${uid}`), { headers: { Authorization: 'Bearer owner' } })).json();
check('the claim is recorded on her card, still pending', card.fields && card.fields.claimState && card.fields.claimState.stringValue === 'pending', JSON.stringify(card.fields && { slug: card.fields.claimCompany?.stringValue, state: card.fields.claimState?.stringValue }).slice(0, 200));

// the dashboard stays shut for her
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#dash-' + SLUG });
await sleep(6000);
const shut = await ev(`(function(){var g=document.querySelector('#dash .dash-grid');return {grid:g?getComputedStyle(g).display:'', pending:!document.getElementById('dash-gate-pending').hidden}})()`);
check('the dashboard does not open for an unapproved claimant', shut && shut.grid === 'none' && shut.pending === true, JSON.stringify(shut));

// his approval, written the way his admin panel writes it
await seed(`companies/${SLUG}`, { name: s('Adwia Pharmaceuticals'), approvedAt: i(Date.now()), approvedBy: s('uid-admin'), approvedUid: s(uid) });
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#dash-' + SLUG });
await sleep(6000);
const open = await ev(`(function(){var g=document.querySelector('#dash .dash-grid');return {grid:g?getComputedStyle(g).display:'', pending:!document.getElementById('dash-gate-pending').hidden, who:document.getElementById('dash-name').textContent.trim()}})()`);
check('after his approval the same account opens the dashboard', open && open.grid !== 'none' && open.pending === false, JSON.stringify(open));
await ev(`(function(){var d=document.getElementById('kind-dlg'); if(d&&d.open) d.close(); return 1})()`);
await shot('e2e_11_dashboard_after_admin_approval');

chrome.kill('SIGKILL'); srv.kill('SIGKILL'); emu.kill('SIGKILL');
const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
