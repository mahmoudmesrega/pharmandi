/* 28 Dec 2026, the press test the owner's deploy order asks for: open the arrow as an admin, press the
   yellow row, and prove both documents carry the badge in one commit and the card paints; press it again
   and prove both are cleared and the card goes back; then the same for blue.

   The page's own code does the writing (pmSetBadge -> one writeBatch over companies/<slug> and
   accounts/<uid>). The Firestore emulator runs here WITHOUT the rules file, because this machine has no
   auth emulator, so the page cannot hold a signed-in admin token; the rules side is proved separately by
   firebase/badge-tiers-probe.mjs (case 18: both documents in one commit; case 21: removal; case 19: an
   account cannot write its own badge). ownerMode is set on the page directly for the same reason - the
   arrow is gated on isOwner(), and isOwner() is set by a real sign-in in production.

   Run: node firebase/arrow-press-e2e.mjs */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const JAR = process.env.FIREBASE_JAR || (process.env.HOME + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar');
const PORT = Number(process.env.EMU_PORT || 8190), PROJECT = 'demo-pharmandi';
const FS = `http://127.0.0.1:${PORT}`;
const NAME = `projects/${PROJECT}/databases/(default)/documents`, BASE = `${FS}/v1/${NAME}`;
const SITE = process.env.SITE || 'site';
const SHOTS = process.env.SHOTS || '/tmp/shots';
const SLUG = 'masragawy-test', UID = 'uidTestOwner';
const results = [];
const check = (n, ok, d = '') => { results.push({ n, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' | ' + d : ''}`); };

const emu = spawn('java', ['-jar', JAR, '--port', String(PORT), '--project_id', PROJECT], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; emu.stdout.on('data', (d) => log += d); emu.stderr.on('data', (d) => log += d);
const up = async () => { try { return !!(await fetch(`${FS}/`)).status; } catch { return false; } };
for (let i = 0; i < 80; i++) { await sleep(400); if (await up()) break; }
if (!await up()) { console.log('EMULATOR NOT UP\n' + log.slice(-800)); process.exit(1); }

const s = (v) => ({ stringValue: v }), i = (v) => ({ integerValue: String(v) });
const seed = async (p, f) => (await fetch(`${BASE}/${p}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: f }) })).status;
const getDoc = async (p) => {
  const r = await fetch(`${BASE}/${p}`, { headers: { Authorization: 'Bearer owner' } });
  return r.ok ? ((await r.json()).fields || {}) : null;
};
const badgeOf = (f) => (f && f.badge ? f.badge.stringValue : '');

await seed(`companies/${SLUG}`, { name: s('Masragawy Test Company') });
await seed(`companyOwners/${SLUG}`, { approvedUid: s(UID) });

const srv = spawn('python3', ['-m', 'http.server', '8131', '--bind', '127.0.0.1', '--directory', SITE], { stdio: 'ignore' });
await sleep(1200);

const prof = '/tmp/press-prof-' + Date.now();
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  '--hide-scrollbars', '--window-size=1600,1100', '--user-data-dir=' + prof, '--remote-debugging-port=9549', 'about:blank'], { stdio: 'ignore' });
for (let n = 0; n < 60; n++) { await sleep(300); try { const r = await fetch('http://127.0.0.1:9549/json/version'); if (r.ok) break; } catch (e) {} }
const tab = await (await fetch('http://127.0.0.1:9549/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((r) => { const k = ++id; pend.set(k, r); ws.send(JSON.stringify({ id: k, method: m, params: p })); });
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
await send('Page.enable');
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (!r || r.exceptionDetails) return 'EXC:' + JSON.stringify(r && r.exceptionDetails).slice(0, 300); return r.result.value; };
const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); if (r && r.data) writeFileSync(`${SHOTS}/${n}.png`, Buffer.from(r.data, 'base64')); };

const cfg = { config: { apiKey: 'fake-key', projectId: PROJECT, authDomain: 'localhost', storageBucket: PROJECT + '.appspot.com' },
  emulator: { auth: 'http://127.0.0.1:9199', fs: ['127.0.0.1', PORT] }, sendVerification: false };
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.PM_FB_CONFIG=${JSON.stringify(cfg)}; window.__errs=[]; window.addEventListener('error',function(e){ window.__errs.push(String((e&&e.message)||e)); }); window.addEventListener('unhandledrejection',function(e){ window.__errs.push('rej:'+String((e&&e.reason&&(e.reason.message||e.reason))||'')); });` });
await send('Page.navigate', { url: 'http://127.0.0.1:8131/?lang=en#companies' });
await sleep(9000);
const net = await ev(`(async()=>{try{const r=await fetch('https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js',{method:'HEAD'});return 'status:'+r.status;}catch(e){return 'ERR:'+(e&&e.message);}})()`);
console.log('browser net |', String(net).slice(0,160));

const dbg = await ev(`(function(){ return {pm:!!window.PM_FS, arrows:typeof window.pmAdminArrows, cfg:!!window.PM_FB_CONFIG, errs:(window.__errs||[]).slice(0,6)}; })()`);
console.log('boot debug |', JSON.stringify(dbg).slice(0, 500));
const ready = await ev(`(function(){ return !!(window.PM_FS && window.PM_FS.fs && window.PM_FS.db && window.pmAdminArrows); })()`);
check('the page boots its Firebase layer against the emulator', ready === true, String(ready));

await ev(`(function(){ try{ window.ownerMode=true; }catch(e){} try{ if(typeof ownerMode!=='undefined') ownerMode=true; }catch(e){} try{ window.pmAdminArrows(); }catch(e){} return 1; })()`);
await sleep(1200);
const arrow = await ev(`(function(){ var c=document.querySelector('.cocard[data-slug="${SLUG}"]'); if(!c) return 'no-card'; var a=c.querySelector('.co-admin .co-arrow'); return a?'yes':'no-arrow'; })()`);
check('the arrow is on the test company card for an admin', arrow === 'yes', String(arrow));
await shot('press-0-arrow');

const openMenu = async () => ev(`(function(){ var c=document.querySelector('.cocard[data-slug="${SLUG}"]'); var a=c.querySelector('.co-admin .co-arrow'); var m=c.querySelector('.co-admin .co-menu'); if(m.getAttribute('data-open')!=='1') a.click(); return m.getAttribute('data-open'); })()`);
const press = async (b) => ev(`(function(){ var c=document.querySelector('.cocard[data-slug="${SLUG}"]'); var row=c.querySelector('.co-admin .co-menu [data-badge="${b}"]'); if(!row) return 'no-row'; row.click(); return 'clicked'; })()`);
const state = async () => {
  const co = await getDoc(`companies/${SLUG}`), ac = await getDoc(`accounts/${UID}`);
  const card = await ev(`(function(){ var c=document.querySelector('.cocard[data-slug="${SLUG}"]'); var el=c.querySelector('.co-seal'); var cl=c.querySelector('a.claim'); return {painted:(el&&el.getAttribute('data-painted'))||'', cls:(el&&el.className)||'', claim:!!(cl && getComputedStyle(cl).display!=='none')}; })()`);
  return { co: badgeOf(co), ac: ac ? badgeOf(ac) : null, card };
};

/* yellow on */
await openMenu();
check('the menu opens with the three rows', (await ev(`(function(){ return document.querySelectorAll('.cocard[data-slug="${SLUG}"] .co-admin .co-mi').length; })()`)) === 3);
await press('yellow');
await sleep(1800);
let st = await state();
check('press yellow: companies/<slug>.badge is yellow', st.co === 'yellow', JSON.stringify(st.co));
check('press yellow: accounts/<uid>.badge is yellow (the same commit)', st.ac === 'yellow', JSON.stringify(st.ac));
check('press yellow: the card paints the yellow seal', st.card.painted === 'yellow' && /vb\b/.test(st.card.cls), JSON.stringify(st.card));
check('press yellow: the claim link leaves the card', st.card.claim === false, JSON.stringify(st.card.claim));
await shot('press-1-yellow');

/* yellow off */
await openMenu();
await press('yellow');
await sleep(1800);
st = await state();
check('press yellow again: the company badge is cleared', st.co === '', JSON.stringify(st.co));
check('press yellow again: the account badge is cleared too', st.ac === '', JSON.stringify(st.ac));
check('press yellow again: the card goes back', st.card.painted === '' && !/vb\b/.test(st.card.cls), JSON.stringify(st.card));
check('press yellow again: the claim link comes back', st.card.claim === true, JSON.stringify(st.card.claim));
await shot('press-2-cleared');

/* blue on */
await openMenu();
await press('blue');
await sleep(1800);
st = await state();
check('press blue: both documents carry blue', st.co === 'blue' && st.ac === 'blue', JSON.stringify([st.co, st.ac]));
check('press blue: the card paints the blue seal', st.card.painted === 'blue' && /vbl\b/.test(st.card.cls), JSON.stringify(st.card));
await shot('press-3-blue');

chrome.kill('SIGKILL'); srv.kill('SIGKILL'); emu.kill('SIGTERM');
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} press checks pass`);
process.exit(failed ? 1 : 0);
