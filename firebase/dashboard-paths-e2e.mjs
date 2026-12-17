// 17 Dec 2026: the rest of the dashboard's save paths, end to end, plus the manual claim loop.
//
// Everything runs against throwaway emulators: Firestore with the real rules file, Auth, and Storage
// with the real storage rules, and the built site served from disk. No real project is touched.
//
//   FIREBASE_BIN=... DIST=... EMU_CONFIG=firebase.e2e.json node firebase/dashboard-paths-e2e.mjs
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const FS = 'http://127.0.0.1:8085';
const AUTH = 'http://127.0.0.1:9099';
const STORAGE = 'http://127.0.0.1:9199';
const PROJECT = 'demo-pharmandi';
const SLUG = 'aug-pharma';
const OWNER_EMAIL = 'ops@aug-pharma.com';
const OWNER_PW = 'claimtest123Aa!';
const SHOTS = process.env.SHOTS || '/tmp/shots';
const results = [];
const check = (n, ok, d = '') => { results.push({ n, ok, d }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' | ' + d : ''}`); };

const emu = spawn(process.env.FIREBASE_BIN || 'firebase',
  ['emulators:start', '--only', 'firestore,auth,storage', '--project', PROJECT, '--config', process.env.EMU_CONFIG || 'firebase.e2e.json'],
  { cwd: '/tmp/emu', stdio: ['ignore', 'pipe', 'pipe'] });
let emuLog = '';
emu.stdout.on('data', (d) => { emuLog += d; });
emu.stderr.on('data', (d) => { emuLog += d; });
const up = async (u) => { try { const r = await fetch(u); return !!r.status; } catch (e) { return false; } };
let ready = false;
for (let i = 0; i < 90; i++) {
  await sleep(500);
  if (await up(FS) && await up(AUTH) && await up(STORAGE)) { ready = true; break; }
}
if (!ready) { console.log('EMULATORS DID NOT START\n' + emuLog.slice(-1500)); process.exit(1); }
await sleep(800);

const srv = spawn('python3', ['-m', 'http.server', '8123', '--bind', '127.0.0.1', '--directory', process.env.DIST || 'dist'], { stdio: 'ignore' });
await sleep(1200);

const docUrl = (p) => `${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${p}`;
const seed = async (p, fields) => {
  const r = await fetch(docUrl(p), { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('seed failed ' + p + ' ' + (await r.text()).slice(0, 200));
};
const readDoc = async (p) => {
  const r = await fetch(docUrl(p), { headers: { Authorization: 'Bearer owner' } });
  return r.ok ? (await r.json()).fields || {} : {};
};
const s = (v) => ({ stringValue: v });
const i = (v) => ({ integerValue: String(v) });
const l = (arr) => ({ arrayValue: { values: arr.map((x) => ({ stringValue: x })) } });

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

const uid = await mkAccount(OWNER_EMAIL, OWNER_PW);
await seed(`companyDomains/${SLUG}`, { domain: s('aug-pharma.com') });
await seed(`companies/${SLUG}`, { name: s('AUG Pharma'), approvedAt: i(Date.now()), approvedBy: s('uid-admin'), approvedUid: s(uid), badge: s('blue') });
await seed(`companyCards/${uid}`, { name: s('AUG Pharma'), claimCompany: s(SLUG), contactEmail: s(OWNER_EMAIL), claimState: s('verified'), ts: i(Date.now()) });
await seed(`companyProfiles/${SLUG}`, { nameEn: s('AUG Pharma'), nameAr: s('شركة أوج فارما'), oneLineEn: s('Egyptian pharmaceutical manufacturer.'), site: s('https://aug-pharma.com'), updatedAt: i(Date.now()), updatedBy: s(uid) });
await seed(`companyContacts/${SLUG}`, { phone: l(['+20 2 1234 5678']), email: s(OWNER_EMAIL), updatedAt: i(Date.now()), updatedBy: s(uid) });

// ---- the browser ------------------------------------------------------------------------------
const prof = '/tmp/shots/prof-paths-' + Date.now();
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  '--hide-scrollbars', '--window-size=1360,1100', '--user-data-dir=' + prof, '--remote-debugging-port=9543', 'about:blank'], { stdio: 'ignore' });
for (let n = 0; n < 60; n++) { await sleep(300); try { const r = await fetch('http://127.0.0.1:9543/json/version'); if (r.ok) break; } catch (e) {} }
const tab = await (await fetch('http://127.0.0.1:9543/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((r) => { const k = ++id; pend.set(k, r); ws.send(JSON.stringify({ id: k, method: m, params: p })); });
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
const events = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } else if (m.method) { events.push(m); } };
const waitEvent = async (method, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const k = events.findIndex((x) => x.method === method); if (k >= 0) return events.splice(k, 1)[0].params; await sleep(150); } return null; };
await send('Page.enable'); await send('DOM.enable');
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (!r || r.exceptionDetails) return 'EXC:' + JSON.stringify(r && r.exceptionDetails).slice(0, 300); return r.result.value; };
const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); if (r && r.data) writeFileSync(`${SHOTS}/${n}.png`, Buffer.from(r.data, 'base64')); };
const closeKind = async () => { await ev(`(function(){var d=document.getElementById('kind-dlg'); if(d&&d.open) d.close(); return 1})()`); };

const cfg = { config: { apiKey: 'fake-key', projectId: PROJECT, authDomain: 'localhost', storageBucket: PROJECT + '.appspot.com' },
  emulator: { auth: AUTH, fs: ['127.0.0.1', 8085], storage: ['127.0.0.1', 9199] }, sendVerification: false };
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.PM_FB_CONFIG=${JSON.stringify(cfg)};` });
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#dash-' + SLUG });
await sleep(4000);
const signin = await ev(`(async()=>{try{await window.BE.signIn(${JSON.stringify(OWNER_EMAIL)},${JSON.stringify(OWNER_PW)});return 'OK'}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
check('the approved company signs in', String(signin).startsWith('OK'), String(signin).slice(0, 120));
await sleep(3500); await closeKind();

// ---- the heading follows the page language ------------------------------------------------------
const visibleHeading = `(function(){
  var h=document.getElementById('dash-h1'); if(!h) return null;
  var out='';
  h.childNodes.forEach(function(n){
    if(n.nodeType===3){ out+=n.textContent; return; }
    if(n.nodeType===1){ var cs=getComputedStyle(n); if(cs.display!=='none'&&cs.visibility!=='hidden'&&n.getBoundingClientRect().height>0) out+=n.textContent; }
  });
  return out.trim();
})()`;
const h1en = await ev(visibleHeading);
check('English page: the heading carries the English name', h1en === 'Company dashboard – AUG Pharma', JSON.stringify(h1en));
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=ar#dash-' + SLUG });
await sleep(5000); await closeKind();
const h1ar = await ev(visibleHeading);
check('Arabic page: the heading carries the Arabic name', h1ar === 'لوحة الشركة – شركة أوج فارما', JSON.stringify(h1ar));
const side = await ev(`(function(){return {name:document.getElementById('dash-name').textContent.trim(), second:document.getElementById('dash-nameen').textContent.trim()}})()`);
check('the sidebar card still shows both names, untouched', side && side.name && side.second, JSON.stringify(side));
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#dash-' + SLUG });
await sleep(5000); await closeKind();

// ---- Products -----------------------------------------------------------------------------------
const prodBefore = await ev(`document.querySelectorAll('#dash-products .d-tile').length`);
await ev(`(function(){var n=document.querySelector('#dash-nav [data-sec="products"]'); if(n) n.click(); return 1})()`);
await sleep(800);
await shot('e2e_4_products_before');
const prodAdd = await ev(`(async()=>{
  var add=document.querySelector('#dash-products [data-add="products"]');
  if(!add) return 'no-add';
  add.click();
  await new Promise(function(r){setTimeout(r,300)});
  var tile=document.querySelector('#dash-products .d-tile.editing');
  if(!tile) return 'no-editor';
  tile.querySelector('.in-ar').value='أقراص مضاد حيوي';
  tile.querySelector('.in-en').value='Antibiotic tablets';
  tile.querySelector('button[data-op="save"]').click();
  await new Promise(function(r){setTimeout(r,3500)});
  var m=document.getElementById('d-msg-products');
  return {msg:m.textContent.trim(), ok:m.className};
})()`);
check('a product saves and the record comes back', prodAdd && /Saved/.test(prodAdd.msg || ''), JSON.stringify(prodAdd).slice(0, 200));
await sleep(600);
await shot('e2e_5_products_after_save');
const prodDoc = await readDoc(`companyProfiles/${SLUG}`);
const prodStored = (prodDoc.products?.arrayValue?.values || []).map((v) => v.mapValue?.fields?.en?.stringValue);
check('Firestore holds the new product', prodStored.includes('Antibiotic tablets'), JSON.stringify(prodStored));
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#dash-' + SLUG });
await sleep(5000); await closeKind();
await ev(`(function(){var n=document.querySelector('#dash-nav [data-sec="products"]'); if(n) n.click(); return 1})()`);
await sleep(800);
const prodAfterReload = await ev(`[].map.call(document.querySelectorAll('#dash-products .d-tile b'),function(b){return b.textContent.trim()})`);
check('after a reload the product is still on the dashboard', (prodAfterReload || []).some((t) => /Antibiotic tablets|أقراص/.test(t)), JSON.stringify(prodAfterReload));
await shot('e2e_6_products_after_reload');

// ---- Equipment ----------------------------------------------------------------------------------
const equipAdd = await ev(`(async()=>{
  var n=document.querySelector('#dash-nav [data-sec="equipment"]'); if(n) n.click();
  await new Promise(function(r){setTimeout(r,400)});
  var add=document.querySelector('#dash-equipment [data-add="equipment"]');
  if(!add) return 'no-add';
  add.click();
  await new Promise(function(r){setTimeout(r,300)});
  var tile=document.querySelector('#dash-equipment .d-tile.editing');
  if(!tile) return 'no-editor';
  tile.querySelector('.in-ar').value='خط تعبئة';
  tile.querySelector('.in-en').value='Filling line';
  tile.querySelector('button[data-op="save"]').click();
  await new Promise(function(r){setTimeout(r,3500)});
  var m=document.getElementById('d-msg-equipment');
  return {msg:m.textContent.trim()};
})()`);
check('equipment saves and the record comes back', equipAdd && /Saved/.test(equipAdd.msg || ''), JSON.stringify(equipAdd).slice(0, 200));
const equipDoc = await readDoc(`companyProfiles/${SLUG}`);
const equipStored = (equipDoc.equipment?.arrayValue?.values || []).map((v) => v.mapValue?.fields?.en?.stringValue);
check('Firestore holds the new equipment', equipStored.includes('Filling line'), JSON.stringify(equipStored));
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#dash-' + SLUG });
await sleep(5000); await closeKind();
await ev(`(function(){var n=document.querySelector('#dash-nav [data-sec="equipment"]'); if(n) n.click(); return 1})()`);
await sleep(800);
const equipAfterReload = await ev(`[].map.call(document.querySelectorAll('#dash-equipment .d-tile b'),function(b){return b.textContent.trim()})`);
check('after a reload the equipment is still there', (equipAfterReload || []).some((t) => /Filling line|تعبئة/.test(t)), JSON.stringify(equipAfterReload));
await shot('e2e_7_equipment_after_reload');

// ---- Photos (Storage) ---------------------------------------------------------------------------
// a real 8x8 png, written where the file input can pick it up
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAJ0lEQVR42mP8z8Dwn4GBgYGJgYGBgYGBgYGBgYGBgYGBgYGBgQEAFZID/i1u9WQAAAAASUVORK5CYII=', 'base64');
writeFileSync('/tmp/shots/e2e-photo.png', png);
await ev(`(function(){var n=document.querySelector('#dash-nav [data-sec="photos"]'); if(n) n.click(); return 1})()`);
await sleep(700);
await shot('e2e_8_photos_before');
await send('Page.setInterceptFileChooserDialog', { enabled: true });
const rect = await ev(`(function(){var up=document.getElementById('d-up'); if(!up) return null; up.scrollIntoView({block:'center'}); var r=up.getBoundingClientRect(); return {x:r.x+r.width/2, y:r.y+r.height/2};})()`);
let chooser = null;
if (rect && typeof rect.x === 'number') {
  // a real mouse click: a synthetic .click() does not raise the file chooser in headless Chrome
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  chooser = await waitEvent('Page.fileChooserOpened');
}
if (chooser && chooser.backendNodeId) {
  await send('DOM.setFileInputFiles', { backendNodeId: chooser.backendNodeId, files: ['/tmp/shots/e2e-photo.png'] });
}
check('the photo picker opens and takes the file', !!chooser, JSON.stringify(chooser));
await sleep(5000);
const photoRun = await ev(`(async()=>{
  var save=document.getElementById('d-save-photos'); if(save) save.click();
  await new Promise(function(r){setTimeout(r,4000)});
  var m=document.getElementById('d-msg-photos');
  return {msg:m?m.textContent.trim():'', cards:document.querySelectorAll('#d-photos .d-ph-card').length};
})()`);
check('the photo uploads and the save reports back', photoRun && /Saved|اتحفظ/.test(photoRun.msg || ''), JSON.stringify(photoRun).slice(0, 220));
const photoDoc = await readDoc(`companyProfiles/${SLUG}`);
const photoUrls = (photoDoc.photos?.arrayValue?.values || []).map((v) => v.stringValue);
check('Firestore holds the uploaded photo url', photoUrls.some((u) => /company-photos\/aug-pharma\//.test(decodeURIComponent(u || ''))), JSON.stringify(photoUrls).slice(0, 220));
if (photoUrls.length) {
  const filePath = decodeURIComponent(photoUrls[0].split('/o/')[1].split('?')[0]);
  const head = await fetch(`${STORAGE}/v0/b/${PROJECT}.appspot.com/o/${encodeURIComponent(filePath)}`, { headers: { Authorization: 'Bearer owner' } });
  check('the file itself is in the emulator bucket', head.ok, 'path=' + filePath + ' status=' + head.status);
}
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=en#dash-' + SLUG });
await sleep(5000); await closeKind();
await ev(`(function(){var n=document.querySelector('#dash-nav [data-sec="photos"]'); if(n) n.click(); return 1})()`);
await sleep(900);
const photosAfterReload = await ev(`document.querySelectorAll('#d-photos .d-ph-card').length`);
check('after a reload the photo is still on the page', photosAfterReload >= 1, 'cards=' + photosAfterReload);
await shot('e2e_9_photos_after_reload');

chrome.kill('SIGKILL'); srv.kill('SIGKILL'); emu.kill('SIGKILL');
const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
