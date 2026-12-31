// PH-39: someone who has just confirmed their address is not told they have not.
//   node scripts/test-ph39.mjs
//
// The defect, reproduced live on 12 Dec: sign up, click the link in the mail, come back to
// /#verified, and the page still shows "Confirm your email address first" - because the user object
// Firebase hands over on that landing is the one it cached before the click, still saying
// unverified, and nothing read the account back from the server.
//
// Four cases in the page itself, with the account stubbed so nothing leaves the machine:
//   1. cached state says unverified, the server says verified -> treated as verified, token refreshed
//   2. cached state says unverified, the server agrees          -> still unverified, resend offered
//   3. landing on #verified before the account is known          -> no dialog is opened at all
//   4. the shipped code reads the account back before deciding
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile as rf } from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

/* 31 Dec 2026: dist was a scratch copy of the source that no longer exists, so this measured
   markup nobody was shipping. It reads the build now; PM_SITE_DIR still overrides. */
const DIR = process.env.PM_SITE_DIR || 'dist';
const PORT = 8235, DBG = 9535;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };
const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  try { const b = await rf(join(DIR, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b); return; } catch { }
  r.writeHead(404); r.end('no');
});
await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
const sl = ms => new Promise(r => setTimeout(r, ms));
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${DBG}`, '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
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

// the page's account layer, stubbed. reloadVerified decides what the server says.
const stub = (reloadVerified, uid) => `(function(){
  window.BE = window.BE || {};
  window.__token = 0;
  BE.uid = function(){ return ${uid ? "'u1'" : 'null'}; };
  BE.reloadUser = function(){ window.__reloaded = (window.__reloaded||0) + 1; return Promise.resolve({uid:'u1', emailVerified:${reloadVerified ? 'true' : 'false'}}); };
  BE.freshToken = function(){ window.__token++; return Promise.resolve('tok'); };
  BE.getProfile = function(){ return Promise.resolve(null); };
  BE.ensureProfile = null;
  BE.getLists = function(){ return Promise.resolve({fav:[],cart:[]}); };
  BE.listMine = function(){ return Promise.resolve([]); };
  BE.isAdmin = function(){ return Promise.resolve(false); };
  BE.myCompany = function(){ return Promise.resolve(null); };
  BE.token = function(){ return Promise.resolve('tok'); };
  BE.listAll = function(){ return Promise.resolve([]); };
  BE.watchAds = function(){ return function(){}; };
  return 1;
})()`;

const readState = `(function(){
  var d=document.getElementById('vfy-dlg');
  return JSON.stringify({
    verified: !!(window.ACCT && ACCT.verified),
    dlgOpen: !!(d && d.open),
    text: d ? d.innerText.replace(/\\s+/g,' ').trim().slice(0,120) : '',
    reloaded: window.__reloaded||0,
    tokens: window.__token||0
  });
})()`;

/* 31 Dec 2026: the page installs its own account layer a moment after the document loads, and it
   replaces window.BE when it does. A stub laid down before that was thrown away, which read as the
   page failing when it had not. The stub now waits for the page's layer to be in place. */
async function waitForAccountLayer(limit = 12000) {
  const t0 = Date.now();
  while (Date.now() - t0 < limit) {
    if (await ev(`!!(window.BE && window.BE.reloadUser && window.BE.uid && window.BE.getProfile)`)) return true;
    await sl(200);
  }
  return false;
}

async function land({ reloadVerified, uid = true, wait = 900 }) {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html?t=${Date.now()}` });
  await sl(1200);
  await waitForAccountLayer();
  await sl(300);
  await ev(`try{ var d=document.getElementById('vfy-dlg'); if(d && d.open) d.close(); }catch(e){}; 1`);
  await ev(stub(reloadVerified, uid));
  await ev(`location.hash='#verified'; window.__reloaded=0; ACCT=null; ownerMode=false; 1`);
  if (uid) await ev(`onBeAuth({uid:'u1',email:'new@example.test',displayName:'New Person',emailVerified:false}); 1`);
  else await ev(`try{ vfyRoute(); }catch(e){}; 1`);
  await sl(wait);
  return JSON.parse(await ev(readState));
}

// 1. the case from the live site
{
  const r = await land({ reloadVerified: true });
  ok('a person who has just confirmed is treated as verified', r.verified === true, JSON.stringify(r));
  ok('their account was read back from the server first', r.reloaded >= 1, 'reloads=' + r.reloaded);
  ok('the token was refreshed so the rules see it', r.tokens >= 1, 'tokens=' + r.tokens);
  ok('they are not told to confirm an address that is confirmed', !/Confirm your email|confirm your email/i.test(r.text), r.text);
  ok('the verify dialog is not left up on a confirmed account', r.dlgOpen === false, JSON.stringify({ dlgOpen: r.dlgOpen }));
}

// 2. the honest other side: still unverified on the server
{
  const r = await land({ reloadVerified: false });
  ok('an account the server still reports as unverified stays unverified', r.verified === false, JSON.stringify(r));
  ok('and is offered the link again', r.dlgOpen === true, JSON.stringify(r));
}

// 3. the address says #verified before the account is known
{
  const r = await land({ reloadVerified: true, uid: false, wait: 600 });
  ok('landing on #verified before the account is known opens no dialog', r.dlgOpen === false, JSON.stringify(r));
}

// 4. the shipped code
{
  /* 31 Dec 2026: the build moves the page's own script out of index.html into js/p*.js, so the shipped
     code is index.html plus every script it loads. Reading index.html alone found nothing and the check
     passed or failed on an empty string. Each function is cut at the next declaration. */
  const src = [readFileSync(join(DIR, 'index.html'), 'utf8'),
    ...readdirSync(join(DIR, 'js')).filter(f => f.endsWith('.js')).map(f => readFileSync(join(DIR, 'js', f), 'utf8'))
  ].join('\n');
  const cut = (name) => { const i = src.indexOf(name); if (i < 0) return ''; const j = src.indexOf('function ', i + name.length); return src.slice(i, j < 0 ? i + 4000 : j); };
  const fn = cut('function onBeAuth(');
  ok('the shipped sign-in reads the account back before anything is gated on it', fn.length > 0 && /BE\.reloadUser\(\)/.test(fn), 'len=' + fn.length);
  ok('and refreshes the token when the server says verified', /freshToken/.test(fn), 'len=' + fn.length);
  const route = cut('function vfyRoute(');
  ok('the #verified landing reads the account back before it decides',
    route.length > 0 && /reloadUser/.test(route) && /emailVerified/.test(route), 'len=' + route.length);
}

console.log(fails ? `\n${fails} FAILED` : '\nall PH-39 checks passed');
try { ch.kill('SIGKILL'); } catch { }
srv.close();
process.exit(fails ? 1 : 0);
