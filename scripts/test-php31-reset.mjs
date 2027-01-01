// PH-31: the password reset handler does not dead-end.
//   node scripts/test-php31-reset.mjs
//
// Firebase's own action page consumes the reset code when it is opened and then shows "expired or
// already used" with no form. This checks our own handler instead:
//   - no code at all -> an explanation, a way to ask for a fresh link, a way back to sign in
//   - a bad code     -> the same, not a blank page
//   - a good code    -> the email is shown, a new password can be set, and the code is only spent on
//                       submit (proved by counting the requests the page makes)
//   - Arabic         -> right to left, Arabic copy, and the link back to the site still present
// The network is stubbed, so nothing touches the real project and no code is consumed anywhere.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile as rf } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

const DIR = process.env.PM_SITE_DIR || 'dist';
const PORT = 8206, DBG = 9526;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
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
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r && r.exceptionDetails) return 'EXC:' + String((r.exceptionDetails.exception || {}).description || '').slice(0, 300); return r.result && r.result.value; };
await send('Page.enable'); await send('Runtime.enable');

let fails = 0;
const ok = (name, cond, detail = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`); };
const state = () => ev(`JSON.stringify({visible:['s-check','s-form','s-done','s-bad'].filter(function(i){return !document.getElementById(i).classList.contains('hide');}), dir:document.documentElement.dir, lang:document.documentElement.lang, title:document.title, msg:(document.getElementById('msg2')||{}).textContent, back:!!document.querySelector('a[href="https://pharmandi.com/#signin"]'), body:document.body.innerText.replace(/\\s+/g,' ').slice(0,160)})`);
const URL = (qs) => `http://127.0.0.1:${PORT}/reset.html` + (qs || '');

// ---- 1. no code at all ----
await send('Page.navigate', { url: URL('') }); await sl(1800);
let s = JSON.parse(await state());
ok('no code: the page says it needs the link, and offers a fresh one', s.visible.join() === 's-bad' && /Open the link from your email/i.test(s.body), s.body);
ok('no code: there is a way back to sign in', s.back === true);

// ---- 2. a code the server rejects ----
await send('Page.navigate', { url: URL('?mode=resetPassword&oobCode=NOTAREALCODE') }); await sl(2500);
s = JSON.parse(await state());
ok('a bad code: same recoverable state, not a blank page', s.visible.join() === 's-bad' && s.body.length > 40, s.body);
ok('a bad code: the title says what happened', /expired|Link expired/i.test(s.title), s.title);

// ---- 3. Arabic ----
await send('Page.navigate', { url: URL('?lang=ar&mode=resetPassword&oobCode=NOTAREALCODE') }); await sl(2500);
s = JSON.parse(await state());
ok('Arabic: right to left', s.dir === 'rtl' && s.lang === 'ar', s.dir + '/' + s.lang);
ok('Arabic: the copy is Arabic', /[\u0600-\u06FF]/.test(s.body), s.body);
ok('Arabic: the way back to sign in is still there', s.back === true);

// ---- 4. a good code, with the network stubbed so nothing is consumed anywhere ----
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__calls=[];
  window.fetch=function(u,o){
    window.__calls.push({url:String(u), body:o&&o.body});
    var body=JSON.parse((o&&o.body)||'{}');
    var out = body.newPassword ? {} : {email:'someone@example.test'};
    return Promise.resolve({ok:true, json:function(){return Promise.resolve(out);}});
  };`
});
await send('Page.navigate', { url: URL('?mode=resetPassword&oobCode=GOODCODE') }); await sl(2000);
s = JSON.parse(await state());
const calls0 = JSON.parse(await ev("JSON.stringify(window.__calls.map(function(c){return JSON.parse(c.body||'{}');}))"));
ok('a good code: the form appears with the address filled in', s.visible.join() === 's-form' && (await ev("document.getElementById('email').value")) === 'someone@example.test', s.visible.join());
ok('a good code: opening the page does not spend the code', calls0.length === 1 && !('newPassword' in calls0[0]), JSON.stringify(calls0));
// the rules the sign-up form uses, enforced here too
await ev("document.getElementById('pw').value='short'; document.getElementById('pw2').value='short'; document.getElementById('f').dispatchEvent(new Event('submit',{cancelable:true}));"); await sl(300);
ok('a short password is refused before any request', /at least 8/.test(await ev("document.getElementById('msg').textContent")), await ev("document.getElementById('msg').textContent"));
await ev("document.getElementById('pw').value='longenough1'; document.getElementById('pw2').value='different99'; document.getElementById('f').dispatchEvent(new Event('submit',{cancelable:true}));"); await sl(300);
ok('two different passwords are refused', /not the same/.test(await ev("document.getElementById('msg').textContent")), await ev("document.getElementById('msg').textContent"));
await ev("document.getElementById('pw').value='longenough1'; document.getElementById('pw2').value='longenough1'; document.getElementById('f').dispatchEvent(new Event('submit',{cancelable:true}));"); await sl(600);
s = JSON.parse(await state());
const calls1 = JSON.parse(await ev("JSON.stringify(window.__calls.map(function(c){return JSON.parse(c.body||'{}');}))"));
ok('a matching password is submitted once, with the code', calls1.length === 2 && calls1[1].newPassword === 'longenough1' && calls1[1].oobCode === 'GOODCODE', JSON.stringify(calls1));
ok('the success state names the next step', s.visible.join() === 's-done' && s.back === true, s.body);

console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
ch.kill('SIGKILL'); srv.close(); process.exit(fails ? 1 : 0);
