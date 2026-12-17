// 17 Dec 2026: the owner's claim queue, photographed for the two cases he asked to see - a claimant
// whose address is the company's own recorded email, and one on a personal address.
//
// Emulators only; every document is synthetic.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const FS = 'http://127.0.0.1:8085';
const AUTH = 'http://127.0.0.1:9099';
const PROJECT = 'demo-pharmandi';
const ADMIN_EMAIL = 'owner@pharmandi.com';
const ADMIN_PW = 'ownerpass123Aa!';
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

// the admin's account
const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-key`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PW, returnSecureToken: true }),
});
const j = await r.json();
await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
  body: JSON.stringify({ localId: j.localId, emailVerified: true }),
});
await seed(`admins/${j.localId}`, { admin: { booleanValue: true } });

// two pending claims: one on the company's own recorded address, one on a personal address
await seed('companyCards/uid-claim-own', { name: s('Adwia Pharmaceuticals'), claimCompany: s('adwia-pharmaceuticals'), contactEmail: s('adwia@adwia.com'), claimState: s('pending'), city: s('Alexandria'), country: s('Egypt'), ts: i(Date.now()) });
await seed('companyCards/uid-claim-personal', { name: s('AUG Pharma'), claimCompany: s('aug-pharma'), contactEmail: s('sam.claimant@gmail.com'), claimState: s('pending'), city: s('Cairo'), country: s('Egypt'), ts: i(Date.now()) });
// one company with a badge, so the badge row and its three buttons are on the panel too
await seed('companies/acg', { name: s('ACG'), badge: s('blue'), approvedAt: i(Date.now()), approvedBy: s('uid-admin'), approvedUid: s('uid-acg-owner') });
// a company with no website on record, to show that line too
await seed('companyCards/uid-claim-nosite', { name: s('Life Trade Egypt'), claimCompany: s('life-trade-egypt'), contactEmail: s('info@lifetrade-eg.com'), claimState: s('pending'), city: s('Cairo'), country: s('Egypt'), ts: i(Date.now()) });

const prof = '/tmp/shots/prof-admin-' + Date.now();
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  '--hide-scrollbars', '--window-size=1360,1200', '--user-data-dir=' + prof, '--remote-debugging-port=9545', 'about:blank'], { stdio: 'ignore' });
for (let n = 0; n < 60; n++) { await sleep(300); try { const t = await fetch('http://127.0.0.1:9545/json/version'); if (t.ok) break; } catch (e) {} }
const tab = await (await fetch('http://127.0.0.1:9545/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((res) => { const k = ++id; pend.set(k, res); ws.send(JSON.stringify({ id: k, method: m, params: p })); });
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
await send('Page.enable');
const ev = async (x) => { const rr = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (!rr || rr.exceptionDetails) return 'EXC:' + JSON.stringify(rr && rr.exceptionDetails).slice(0, 240); return rr.result.value; };
const shot = async (n, clip) => { const rr = await send('Page.captureScreenshot', clip ? { format: 'png', clip: Object.assign({ scale: 1 }, clip) } : { format: 'png' }); if (rr && rr.data) writeFileSync(`${SHOTS}/${n}.png`, Buffer.from(rr.data, 'base64')); };

const cfg = { config: { apiKey: 'fake-key', projectId: PROJECT, authDomain: 'localhost' }, emulator: { auth: AUTH, fs: ['127.0.0.1', 8085] }, sendVerification: false };
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.PM_FB_CONFIG=${JSON.stringify(cfg)};` });
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#owner' });
await sleep(4000);
const signin = await ev(`(async()=>{try{await window.BE.signIn(${JSON.stringify(ADMIN_EMAIL)},${JSON.stringify(ADMIN_PW)});return 'OK'}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
check('the owner signs in', String(signin).startsWith('OK'), String(signin).slice(0, 100));
await sleep(6000);
await ev(`(function(){var d=document.getElementById('kind-dlg'); if(d&&d.open) d.close(); return 1})()`);
await sleep(500);
const queue = await ev(`(function(){var l=document.getElementById('co-claim-list'); return {rows:l?l.children.length:0, count:document.getElementById('co-claim-count').textContent}})()`);
check('the claim queue shows the three pending claims', queue && queue.rows === 3, JSON.stringify(queue));
await sleep(3000); // the per-row company record fetch
const facts = await ev(`(function(){
  var out=[];
  [].forEach.call(document.querySelectorAll('#co-claim-list [data-claimrow]'), function(row){
    var g=function(sel){var e=row.querySelector(sel); return e? e.innerText.replace(/\\s+/g,' ').trim() : ''};
    out.push({name:g('h4'), who:g('.claim-fact b[dir="ltr"]'), own:g('[data-coemail]'), same:g('[data-cosame]'), dom:g('[data-codom]')});
  });
  return out;
})()`);
check('each row carries the four facts', Array.isArray(facts) && facts.length === 3 && facts.every((f) => f.who && f.own && f.same && f.dom), JSON.stringify(facts).slice(0, 500));
console.log('FACTS', JSON.stringify(facts, null, 1));

const arabicLeft = await ev(`(function(){
  var sec=document.getElementById('owner'), out=[];
  var walk=function(n){
    if(n.nodeType===3){
      if(/[\u0600-\u06FF]/.test(n.textContent)){
        var p=n.parentElement;
        if(p && p.offsetParent!==null) out.push(n.textContent.replace(/\s+/g,' ').trim().slice(0,70));
      }
      return;
    }
    if(n.nodeType!==1) return;
    var cs=getComputedStyle(n);
    if(cs.display==='none'||cs.visibility==='hidden') return;
    for(var i=0;i<n.childNodes.length;i++) walk(n.childNodes[i]);
  };
  walk(sec);
  return out;
})()`);
check('no Arabic is left on the English admin panel', Array.isArray(arabicLeft) && arabicLeft.length === 0, JSON.stringify(arabicLeft).slice(0, 400));

// ---- one press: approval, blue seal and listing together -------------------------------------
const approve = await ev(`(async()=>{
  var row=document.querySelector('#co-claim-list [data-claimrow]');
  if(!row) return 'no-row';
  var tick=row.querySelector('[data-claim-tick]');
  tick.click();
  await new Promise(function(r){setTimeout(r,300)});
  var b=row.querySelector('[data-claim-ok]');
  if(!b||b.disabled) return 'button-disabled';
  b.click();
  await new Promise(function(r){setTimeout(r,5000)});
  return {clicked:true};
})()`);
check('the claim confirm is one press', approve && approve.clicked === true, JSON.stringify(approve));
const rec = await (await fetch(docUrl('companies/adwia-pharmaceuticals'), { headers: { Authorization: 'Bearer owner' } })).json();
const f = rec.fields || {};
check('that one press wrote the approval', !!(f.approvedAt && f.approvedUid), JSON.stringify({ approvedUid: f.approvedUid?.stringValue, at: !!f.approvedAt }).slice(0, 160));
check('and the blue seal in the same action', f.badge && f.badge.stringValue === 'blue', JSON.stringify(f.badge));
const card = await (await fetch(docUrl('companyCards/uid-claim-own'), { headers: { Authorization: 'Bearer owner' } })).json();
check('and the card is listed in the directory', !!(card.fields && card.fields.listed && card.fields.listed.booleanValue === true), JSON.stringify(card.fields && card.fields.listed));
await shot('e2e_14_claim_approved_blue');
// the panel read back from the record: the queue no longer holds her, and the seal list shows her blue
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#owner' });
await sleep(9000);
await ev(`(function(){var d=document.getElementById('kind-dlg'); if(d&&d.open) d.close(); return 1})()`);
await sleep(1500);
const afterApproval = await ev(`(function(){
  var q=document.getElementById('co-claim-count'), b=document.getElementById('co-badge-list');
  var rows=[].map.call(b.querySelectorAll('.admin-card'), function(c){
    var h=c.querySelector('h4'), m=c.querySelector('.mini');
    return {name:h?h.textContent.trim():'', tier:m?m.textContent.trim():''};
  }).filter(function(r){ return /Adwia/.test(r.name); });
  return {queue:q?q.textContent:'', adwia:rows};
})()`);
check('after a reload she has left the queue and carries the blue seal', afterApproval && afterApproval.queue === '2' && afterApproval.adwia.length === 1 && /Blue/.test(afterApproval.adwia[0].tier), JSON.stringify(afterApproval).slice(0, 220));
await ev(`(function(){var b=document.getElementById('co-badge-list'); if(b) b.scrollIntoView({block:'start'}); return 1})()`);
await sleep(1000);
await shot('e2e_15_badge_list_after_approval');

// the panel, in English and in Arabic
const box = await ev(`(function(){var l=document.getElementById('co-claim-list'); var r=l.getBoundingClientRect(); return {x:0,y:Math.max(0,r.top-60+window.scrollY),width:1360,height:Math.min(900, r.height+120)};})()`);
await ev(`document.getElementById('co-claim-list').scrollIntoView({block:'center'})`);
await sleep(600);
await shot('e2e_12_claim_queue_en');
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=ar#owner' });
await sleep(8000);
await ev(`(function(){var d=document.getElementById('kind-dlg'); if(d&&d.open) d.close(); return 1})()`);
await ev(`document.getElementById('co-claim-list').scrollIntoView({block:'center'})`);
await sleep(3500);
const factsAr = await ev(`(function(){var e=document.querySelector('#co-claim-list [data-codom]'); return e? e.innerText.replace(/\\s+/g,' ').trim() : ''})()`);
check('the Arabic panel carries the same facts', !!factsAr, String(factsAr).slice(0, 120));
await shot('e2e_13_claim_queue_ar');

chrome.kill('SIGKILL'); srv.kill('SIGKILL'); emu.kill('SIGKILL');
const pass = results.filter((x) => x.ok).length;
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
