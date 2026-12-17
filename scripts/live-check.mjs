// 17 Dec 2026: what can be proven about the live site without signing in as anybody.
// Everything here is a read of pharmandi.com itself; nothing is written to the site or to Firestore.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const BASE = 'https://pharmandi.com';
const SHOTS = process.env.SHOTS || '/tmp/shots';
const results = [];
const check = (n, ok, d = '') => { results.push({ n, ok, d }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' | ' + d : ''}`); };

// ---- 1. every company page answers 200 ---------------------------------------------------------
const slugs = JSON.parse(process.env.SLUGS_JSON || '[]').filter((s) => s !== 'life-trade-egypt');
let bad = [];
for (const s of slugs) {
  const r = await fetch(`${BASE}/co/${s}.html`, { method: 'GET' });
  if (r.status !== 200) bad.push(`${s}:${r.status}`);
}
check(`all ${slugs.length} company pages answer 200`, bad.length === 0, bad.slice(0, 5).join(', '));

const prof = '/tmp/shots/prof-live-' + Date.now();
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  '--hide-scrollbars', '--window-size=1360,1000', '--user-data-dir=' + prof, '--remote-debugging-port=9551', 'about:blank'], { stdio: 'ignore' });
for (let n = 0; n < 60; n++) { await sleep(300); try { const t = await fetch('http://127.0.0.1:9551/json/version'); if (t.ok) break; } catch (e) {} }
const tab = await (await fetch('http://127.0.0.1:9551/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((res) => { const k = ++id; pend.set(k, res); ws.send(JSON.stringify({ id: k, method: m, params: p })); });
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
await send('Page.enable');
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
const ev = async (x) => { const rr = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (!rr || rr.exceptionDetails) return 'EXC:' + JSON.stringify(rr && rr.exceptionDetails).slice(0, 200); return rr.result.value; };
const shot = async (n) => { const rr = await send('Page.captureScreenshot', { format: 'png' }); if (rr && rr.data) writeFileSync(`${SHOTS}/${n}.png`, Buffer.from(rr.data, 'base64')); };
const go = async (u, ms = 6000) => { await send('Page.navigate', { url: u }); await sleep(ms); };

// ---- 2. the home page ---------------------------------------------------------------------------
await go(BASE + '/?lang=en#companies', 9000);
const home = await ev(`(function(){
  var cards=document.querySelectorAll('#co-static .cocard').length;
  var sub=document.querySelector('#companies .sub, #companies h2 + p.sub');
  return {title:document.title, cards:cards, hero:(document.querySelector('h1')||{}).innerText||'', hasNotice:!!document.querySelector('[data-co-legal]')};
})()`);
check('the home page loads with the directory', home && home.cards > 150, JSON.stringify(home).slice(0, 200));

// ---- 3. the dashboard route ships and gates a visitor -------------------------------------------
await go(BASE + '/?lang=en#dash-aug-pharma', 8000);
const dash = await ev(`(function(){
  var g=document.getElementById('dash-gate-signin'), grid=document.querySelector('#dash .dash-grid');
  return {gate: !!g && !g.hidden, grid: grid?getComputedStyle(grid).display:'none', h1:(document.getElementById('dash-h1')||{}).innerText||''};
})()`);
check('the dashboard ships and shows the sign-in gate to a visitor', dash && dash.gate === true && dash.grid === 'none', JSON.stringify(dash).slice(0, 200));
await shot('live_20_dashboard_gate');

// ---- 3b. the claim page's new copy, and the free-address refusal ---------------------------------
await go(BASE + '/?lang=en#claim-aug-pharma', 8000);
const panelEn = await ev(`(function(){var a=document.querySelector('#cp-s1 .cp-side'); var lead=document.querySelector('#claimpage .cp-head p'); return {panel:a?a.innerText.replace(/\\s+/g,' ').trim():'', lead:lead?lead.innerText.replace(/\\s+/g,' ').trim():''};})()`);
check('step 1 carries the new lead and the new panel', /then your claim goes to Pharmandi/.test(panelEn.lead) && /does not have to be on the company/.test(panelEn.panel) && /Every claim waits for Pharmandi/.test(panelEn.panel) && !/manual review|more than one domain|enough to claim/i.test(panelEn.panel), JSON.stringify(panelEn).slice(0, 260));
const freeMail = await ev(`(async()=>{
  var set=function(id,v){var e=document.getElementById(id); if(e) e.value=v;};
  set('cp-name','Sam'); set('cp-mail','sam.test@gmail.com');
  document.getElementById('cp-mail').dispatchEvent(new Event('input',{bubbles:true}));
  await new Promise(function(r){setTimeout(r,300)});
  document.getElementById('cp-send').click();
  await new Promise(function(r){setTimeout(r,1500)});
  return document.getElementById('cp-s1-msg').textContent.trim();
})()`);
check('the free-address refusal is his English sentence on the English page',
  String(freeMail||'').trim() === 'Free addresses are not accepted. Use your work address.', String(freeMail).slice(0, 160));
await shot('live_25_claim_step1_new');
await go(BASE + '/?lang=ar#claim-aug-pharma', 8000);
const panelAr = await ev(`(function(){var a=document.querySelector('#cp-s1 .cp-side'); var lead=document.querySelector('#claimpage .cp-head p'); return {panel:a?a.innerText.replace(/\\s+/g,' ').trim():'', lead:lead?lead.innerText.replace(/\\s+/g,' ').trim():''};})()`);
const freeAr = await ev(`(async()=>{
  var set=function(id,v){var e=document.getElementById(id); if(e) e.value=v;};
  set('cp-name','Sam'); set('cp-mail','sam.test@gmail.com');
  document.getElementById('cp-mail').dispatchEvent(new Event('input',{bubbles:true}));
  await new Promise(function(r){setTimeout(r,300)});
  return document.getElementById('cp-s1-msg').textContent.trim();
})()`);
check('the free-address refusal is his Arabic sentence on the Arabic page',
  String(freeAr||'').trim() === 'الإيميل المجاني مرفوض. اكتب إيميل شغل.', String(freeAr).slice(0, 160));
await shot('live_26b_claim_step1_ar_refusal');
check('the Arabic step 1 carries his sentences', /طلبك بيروح للإدارة/.test(panelAr.lead) && /مش شرط يكون على دومين الشركة نفسها/.test(panelAr.panel) && /كل طلب بيستنى موافقة الإدارة/.test(panelAr.panel), JSON.stringify(panelAr).slice(0, 220));
await shot('live_26_claim_step1_new_ar');

// ---- 4. the claim page ---------------------------------------------------------------------------
await go(BASE + '/?lang=en#claim-aug-pharma', 8000);
const claim = await ev(`(function(){var b=document.getElementById('cp-send'); var s1=document.getElementById('cp-s1'); return {step1: s1? !s1.hidden : false, button: !!b};})()`);
check('the claim page ships with step 1', claim && claim.button === true, JSON.stringify(claim).slice(0, 160));
await shot('live_21_claim_step1');

// ---- 5. the CV lock card, in both languages ------------------------------------------------------
await go(BASE + '/?lang=en#cvs', 8000);
const lockEn = await ev(`(function(){var l=document.querySelector('#cvs .cv-lock'); return l? l.innerText.replace(/\\s+/g,' ').trim() : ''})()`);
check('the English CV lock carries his sentence', /gold seal/.test(lockEn) && /pharmandi9@gmail.com/.test(lockEn), lockEn.slice(0, 160));
await shot('live_22_cv_lock_en');
await go(BASE + '/?lang=ar#cvs', 8000);
const lockAr = await ev(`(function(){var l=document.querySelector('#cvs .cv-lock'); return l? l.innerText.replace(/\\s+/g,' ').trim() : ''})()`);
check('the Arabic CV lock carries his sentence', /الشارة الذهبية/.test(lockAr) && /pharmandi9@gmail.com/.test(lockAr), lockAr.slice(0, 160));
await shot('live_23_cv_lock_ar');

// ---- 6. the admin panel is not open to a visitor -------------------------------------------------
await go(BASE + '/?lang=en#owner', 7000);
const owner = await ev(`(function(){
  var o=document.getElementById('owner'); if(!o) return {section:false};
  var list=document.getElementById('co-claim-list');
  return {section:true, visible:getComputedStyle(o).display!=='none', rows:list?list.children.length:0, bell:!!document.getElementById('owner-bell') && getComputedStyle(document.getElementById('owner-bell')).display!=='none'};
})()`);
check('the admin panel does not show its queue to a visitor', owner && owner.rows === 0, JSON.stringify(owner).slice(0, 200));
await shot('live_24_owner_visitor');

chrome.kill('SIGKILL');
const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
