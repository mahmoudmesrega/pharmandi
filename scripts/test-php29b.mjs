// PH-29b: a successful sign-up says so, and an unverified refusal names itself.
//   node scripts/test-php29b.mjs
//
// Two defects, both reported by the owner from the live site:
//   1. signing up successfully told the person nothing, so someone whose mail never arrived was left
//      guessing whether it was ever sent
//   2. a post refused because the address is not confirmed was described as the daily ad limit, so
//      the person waited for a limit that would never clear
// The dialog surface is exercised in the page itself; the two code paths that reach it are checked
// against the served file so a later edit cannot quietly drop them.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile as rf } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

/* 31 Dec 2026: this one drives the page and also reads its text for the shipped-code checks, and the
   build minifies the text into js/*.js, so it reads the source. It defaulted to /tmp/rep/site, a
   scratch copy that only ever existed on one machine. */
const DIR = process.env.PM_SITE_DIR || 'site';
const PORT = 8209, DBG = 9529;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };
const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  try { const b = await rf(join(DIR, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b); return; } catch { }
  r.writeHead(404); r.end('no');
});
await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
const sl = ms => new Promise(r => setTimeout(r, ms));
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${DBG}`, '--window-size=420,900', 'about:blank'], { stdio: 'ignore' });
await sl(5000);
const tabs = await (await fetch(`http://127.0.0.1:${DBG}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = {};
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend[m.id]) { pend[m.id](m.result); delete pend[m.id]; } };
const send = (m, p = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r && r.exceptionDetails) return 'EXC:' + String((r.exceptionDetails.exception || {}).description || '').slice(0, 200); return r.result && r.result.value; };
await send('Page.enable'); await send('Runtime.enable');

let fails = 0;
const ok = (name, cond, detail = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`); };

await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` }); await sl(3000);

// ---- 1. the confirmation after a successful sign-up ----
const r1 = JSON.parse(await ev(`JSON.stringify((function(){
  window.BE=window.BE||{};
  var realUid=window.BE.uid; window.BE.uid=function(){return 'u-test';};
  ACCT={name:'حسن مسرج',email:'someone@example.test',uid:'u-test',verified:false};
  vfyState('vfy_signup_sent');
  var d=document.getElementById('vfy-dlg');
  var mail=document.getElementById('vfy-mail');
  var rs=document.getElementById('vfy-resend');
  var out={open:!!d.open, text:d.innerText.replace(/\\s+/g,' '), mail:mail?mail.textContent:'', resend:!!(rs&&rs.style.display!=='none')};
  window.BE.uid=realUid||window.BE.uid; return out;
})())`));
ok('a successful sign-up opens a confirmation', r1.open === true);
ok('it names the address the link went to', r1.mail === 'someone@example.test', r1.mail);
ok('it says to look in spam if the mail has not arrived', /spam/i.test(r1.text), r1.text.slice(0, 120));
ok('it offers to send the link again', r1.resend === true);

// ---- 2. the unverified refusal ----
await ev("document.getElementById('vfy-dlg').close()"); await sl(200);
const r2 = JSON.parse(await ev(`JSON.stringify((function(){
  ACCT={name:'x',email:'someone@example.test',uid:'u-test',verified:false};
  vfyState('vfy_need');
  var d=document.getElementById('vfy-dlg');
  return {open:!!d.open, text:d.innerText.replace(/\\s+/g,' ')};
})())`));
ok('an unverified account is told to confirm its address', r2.open === true && /[Cc]onfirm your email/.test(r2.text), r2.text.slice(0, 140));
ok('the unverified message does not mention the daily limit', !/daily limit/i.test(r2.text));

// ---- 3. Arabic ----
await ev("pmChooseLang('ar')"); await sl(900);
const r3 = JSON.parse(await ev(`JSON.stringify((function(){
  ACCT={name:'x',email:'someone@example.test',uid:'u-test',verified:false};
  var d=document.getElementById('vfy-dlg'); if(d.open) d.close();
  vfyState('vfy_need');
  return {open:!!d.open, text:document.getElementById('vfy-dlg').innerText.replace(/\\s+/g,' ')};
})())`));
ok('Arabic says it in Arabic', r3.open === true && /[\u0600-\u06FF]/.test(r3.text), r3.text.slice(0, 120));
await ev("pmChooseLang('en')"); await sl(600);

// ---- 4. the two code paths that reach those states still exist in the file ----
const src = readFileSync(join(DIR, 'index.html'), 'utf8');
ok('the sign-up success branch shows the confirmation', /vfyState\(['"]vfy_signup_sent['"]\)/.test(src));
ok('the permission-denied mapper checks for an unverified account before blaming a limit', /ACCT\s*&&\s*(ACCT\.verified===(false|!1)|!1===ACCT\.verified)/.test(src) && /vfyState\(['"]vfy_need['"]\)/.test(src));

console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
ch.kill('SIGKILL'); srv.close(); process.exit(fails ? 1 : 0);
