// PH-29d: the resend button reports what actually happened.
//   node scripts/test-php29d.mjs
//
// The defect: the resend said "Link sent" as soon as Firebase accepted the request, without
// looking at the account again, and a refused send still started the cooldown. Four cases are
// driven in the page itself with the send stubbed, so nothing leaves the machine:
//   1. send ok, account already confirmed  -> says it is verified, hides the button, sets ACCT
//   2. send ok, account still unconfirmed  -> says the link is on its way, starts the cooldown
//   3. send refused                        -> names the failure, keeps the code, button usable
//   4. send ok, account unreadable         -> still says the link is on its way, no crash
// The last check reads the served file so a later edit cannot quietly drop the read-back.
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
const PORT = 8231, DBG = 9531;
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

// a stub harness inside the page: each case sets the send result, resets the button, presses it
const CASE = (sendJs, reloadJs) => `(function(){
  window.BE = window.BE || {};
  ACCT = {name:'حسن مسرج', email:'someone@example.test', uid:'u-test', verified:false};
  BE.uid = function(){ return 'u-test'; };
  BE.resendVerification = ${sendJs};
  BE.reloadUser = ${reloadJs};
  var b=document.getElementById('vfy-resend'), x=document.getElementById('vfy-done');
  b.style.display=''; b.disabled=false; b.textContent='Send the link again';
  if(window.VFY_TICK){ clearInterval(window.VFY_TICK); window.VFY_TICK=null; }
  window.VFY_COOL=0;
  x.style.display='none'; x.textContent='';
  vfySend();
  return new Promise(function(res){
    setTimeout(function(){
      res({ text:x.textContent.trim(), shown:x.style.display!=='none', disabled:b.disabled,
            resendHidden:b.style.display==='none', cooldown:window.VFY_COOL, verified:!!ACCT.verified });
    }, 300);
  });
})()`;

const wait = async (expr) => { const v = await ev(expr); return (v && typeof v === 'object') ? v : { text: String(v) }; };

// 1. the send worked and the account is already confirmed
const c1 = await wait(CASE(
  `function(){ return Promise.resolve(); }`,
  `function(){ return Promise.resolve({uid:'u-test', emailVerified:true}); }`));
ok('an already-confirmed account is told it is verified', /verified/i.test(c1.text) && c1.shown, c1.text.slice(0, 90));
ok('it does not claim a link was sent', !/Link sent/i.test(c1.text), c1.text.slice(0, 60));
ok('the resend button is taken away once the address is confirmed', c1.resendHidden === true);
ok('the session is marked verified', c1.verified === true);

// 2. the send worked and the account is still unconfirmed
const c2 = await wait(CASE(
  `function(){ return Promise.resolve(); }`,
  `function(){ return Promise.resolve({uid:'u-test', emailVerified:false}); }`));
ok('an unconfirmed account is told the link is on its way', /Link sent/i.test(c2.text) && c2.shown, c2.text.slice(0, 90));
ok('the cooldown starts only after the account was read back', c2.disabled === true && c2.cooldown > 0, 'cool=' + c2.cooldown);

// 3. the send was refused
const c3 = await wait(CASE(
  `function(){ var e=new Error('throttled'); e.code='auth/too-many-requests'; return Promise.reject(e); }`,
  `function(){ return Promise.resolve({uid:'u-test', emailVerified:false}); }`));
ok('a refused send is reported, not swallowed', /did not go through/i.test(c3.text) && c3.shown, c3.text.slice(0, 90));
ok('the refusal keeps its code for us', /auth\/too-many-requests/.test(c3.text), c3.text.slice(0, 90));
ok('a refusal does not start a cooldown', c3.disabled === false && c3.cooldown === 0, 'cool=' + c3.cooldown);
ok('a refusal never claims a link was sent', !/Link sent/i.test(c3.text));

// 4. the send worked but the account could not be read back
const c4 = await wait(CASE(
  `function(){ return Promise.resolve(); }`,
  `function(){ return Promise.reject(new Error('offline')); }`));
ok('an unreadable account still gets the honest sent message', /Link sent/i.test(c4.text) && c4.shown, c4.text.slice(0, 90));

// 5. the read-back is in the file that ships, not only in this test
const src = readFileSync(join(DIR, 'index.html'), 'utf8');
const fn = src.slice(src.indexOf('function vfySend('), src.indexOf('function vfyRoute('));
ok('the shipped resend reads the account back before it says anything', /BE\.reloadUser/.test(fn));
ok('the shipped resend says "sent" only after that read-back',
  fn.indexOf('reloadUser') > -1 && fn.indexOf("t('vfy_sent')") > fn.indexOf('reloadUser'));

console.log(fails ? `\n${fails} FAILED` : '\nall PH-29d checks passed');
try { ch.kill('SIGKILL'); } catch { }
srv.close();
process.exit(fails ? 1 : 0);
