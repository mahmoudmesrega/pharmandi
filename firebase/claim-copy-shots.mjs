// 17 Dec 2026: the claim page photographed in both languages, step 1 with the new panel and step 3
// with the new header and the waiting sentence. Emulator only; the loop is the real one.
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

const prof = '/tmp/shots/prof-claimcopy-' + Date.now();
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  '--hide-scrollbars', '--window-size=1360,1050', '--user-data-dir=' + prof, '--remote-debugging-port=9552', 'about:blank'], { stdio: 'ignore' });
for (let n = 0; n < 60; n++) { await sleep(300); try { const t = await fetch('http://127.0.0.1:9552/json/version'); if (t.ok) break; } catch (e) {} }
const tab = await (await fetch('http://127.0.0.1:9552/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((res) => { const k = ++id; pend.set(k, res); ws.send(JSON.stringify({ id: k, method: m, params: p })); });
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
await send('Page.enable');
const ev = async (x) => { const rr = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (!rr || rr.exceptionDetails) return 'EXC:' + JSON.stringify(rr && rr.exceptionDetails).slice(0, 200); return rr.result.value; };
const shot = async (n) => { const rr = await send('Page.captureScreenshot', { format: 'png' }); if (rr && rr.data) writeFileSync(`${SHOTS}/${n}.png`, Buffer.from(rr.data, 'base64')); };
const cfg = { config: { apiKey: 'fake-key', projectId: PROJECT, authDomain: 'localhost' }, emulator: { auth: AUTH, fs: ['127.0.0.1', 8085] }, sendVerification: true };
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.PM_FB_CONFIG=${JSON.stringify(cfg)};` });

const run = async (lang, email, tag) => {
  await send('Page.navigate', { url: `http://127.0.0.1:8123/?lang=${lang}#claim-adwia-pharmaceuticals` });
  await sleep(5000);
  // step 1, filled in, with the new panel in view
  await ev(`(function(){
    var set=function(id,v){var e=document.getElementById(id); if(e) e.value=v;};
    set('cp-name','Sam Claimant'); set('cp-role','Regulatory affairs'); set('cp-mail',${JSON.stringify(email)});
    document.getElementById('cp-mail').dispatchEvent(new Event('input',{bubbles:true}));
    document.getElementById('claimpage').scrollIntoView({block:'start'});
    return 1;
  })()`);
  await sleep(900);
  const panel = await ev(`(function(){
    var a=document.querySelector('#cp-s1 .cp-side'); return a? a.innerText.replace(/\\s+/g,' ').trim() : '';
  })()`);
  check(tag + ': the step-1 panel reads the new copy', !/human approval|enough to claim|manual review|more than one domain/i.test(panel) && !/موافقة بشرية|مراجعة يدوية|أكتر من دومين/.test(panel), panel.slice(0, 200));
  await shot(`claim_${tag}_step1`);

  // 17 Dec 2026, his word: the free-address refusal follows the page language, and it says work address
  const free = await ev(`(function(){
    var m=document.getElementById('cp-mail'); m.value='someone@gmail.com'; m.dispatchEvent(new Event('input',{bubbles:true}));
    return document.getElementById('cp-s1-msg').innerText.replace(/\\s+/g,' ').trim();
  })()`);
  const wantFree = lang === 'ar' ? 'الإيميل المجاني مرفوض. اكتب إيميل شغل.' : 'Free addresses are not accepted. Use your work address.';
  check(tag + ': the free-address refusal is in the page language, in his words', String(free).trim() === wantFree, String(free).slice(0, 160));
  await ev(`(function(){ var m=document.getElementById('cp-mail'); m.value=${JSON.stringify(email)}; m.dispatchEvent(new Event('input',{bubbles:true})); return 1; })()`);
  await sleep(400);

  // the real loop to step 3
  await ev(`document.getElementById('cp-send').click()`);
  await sleep(6000);
  const box = await (await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
  const mail = (box.oobCodes || []).filter((o) => o.email === email && o.requestType === 'VERIFY_EMAIL').pop();
  check(tag + ': the confirmation mail exists', !!mail);
  if (mail) await fetch(mail.oobLink);
  await ev(`(async()=>{ try{ await window.BE.reloadUser(); }catch(e){} document.getElementById('cp-verify').click(); return 1; })()`);
  await sleep(7000);
  const step3 = await ev(`(function(){
    var s3=document.getElementById('cp-s3');
    var hd=s3.querySelector('.hd'), pend=document.getElementById('cp-s3-pending'), seal=s3.querySelector('.seal'), dash=document.getElementById('cp-open-dash');
    return {open:!s3.hidden, header:hd?hd.innerText.replace(/\\s+/g,' ').trim():'', pending:!!pend && !pend.hidden,
            seal:!!seal && !seal.hidden, dash:!!dash && !dash.hidden};
  })()`);
  check(tag + ': step 3 shows the new header and the waiting sentence', step3 && step3.open && step3.pending && !step3.seal && !step3.dash, JSON.stringify(step3).slice(0, 220));
  const copy3 = await ev(`(function(){
    var s3=document.getElementById('cp-s3');
    var ps=s3.querySelector('.cp-body > div').querySelectorAll('p');
    var body=ps.length>1?ps[1].innerText.replace(/\\s+/g,' ').trim():'';
    var hd=(s3.querySelector('.cp-side h3')||{}).innerText||'';
    var box=(s3.querySelector('.cp-side')||{}).innerText||'';
    return {body:body, head:hd.replace(/\\s+/g,' ').trim(), box:box.replace(/\\s+/g,' ').trim()};
  })()`);
  const wantBody = lang === 'ar' ? 'طلبك محفوظ، والصفحة بتتفتح للتعديل بعد موافقة الإدارة.' : 'Your claim is saved, and the page opens for editing once Pharmandi approves it.';
  const wantHead = lang === 'ar' ? 'اللي هيحصل بعد الموافقة' : 'What happens after approval';
  check(tag + ': step 3 body is his sentence', copy3 && copy3.body === wantBody, (copy3||{}).body);
  check(tag + ': the box heading is his', copy3 && copy3.head === wantHead, (copy3||{}).head);
  check(tag + ': the box promises no 45 free days and no "verified company"',
    copy3 && !/45|٤٥/.test(copy3.box) && !/verified company|شركة موثقة/i.test(copy3.box), (copy3||{}).box.slice(0,220));
  // the first-sign-in role question covers the page; Escape writes nothing
  await ev(`(function(){var d=document.getElementById('kind-dlg'); if(d&&d.open) d.close(); return 1})()`);
  await sleep(1200);
  const after = await ev(`(function(){
    var s3=document.getElementById('cp-s3');
    var seal=s3.querySelector('.seal'), dash=document.getElementById('cp-open-dash'), pend=document.getElementById('cp-s3-pending');
    var vis=function(e){ if(!e) return false; var cs=getComputedStyle(e); return cs.display!=='none' && cs.visibility!=='hidden' && e.getBoundingClientRect().height>0; };
    return {header:(s3.querySelector('.hd')||{}).innerText, pending:vis(pend), seal:vis(seal), dash:vis(dash)};
  })()`);
  check(tag + ': after the role dialog is dismissed, the seal and the button are still hidden', after && after.pending === true && after.seal === false && after.dash === false, JSON.stringify(after).slice(0, 200));
  await ev(`document.getElementById('cp-s3').scrollIntoView({block:'start'})`);
  await sleep(900);
  await shot(`claim_${tag}_step3`);
};

await run('en', 'sam.en@distributor-pharma.com', 'en');
await send('Page.navigate', { url: 'http://127.0.0.1:8123/?lang=ar#companies' });
await sleep(3000);
await ev(`(async()=>{ try{ await window.BE.signOut(); }catch(e){} return 1; })()`);
await sleep(1200);
await run('ar', 'sam.ar@distributor-pharma.com', 'ar');

chrome.kill('SIGKILL'); srv.kill('SIGKILL'); emu.kill('SIGKILL');
const pass = results.filter((x) => x.ok).length;
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
