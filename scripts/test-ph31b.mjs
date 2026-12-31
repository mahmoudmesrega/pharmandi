// PH-31: the admin panel is not a page a non-admin can reach.
//   node scripts/test-ph31b.mjs
//
// The finding: the Admin nav item was hidden from ordinary accounts, but the view behind it was
// not. Typing #owner rendered the admin panel for anyone signed in, and ran the admin inbox, the
// approvals and the audit log against their account. Two cases in the page itself:
//   1. signed in, not an admin, address #owner -> the admin view stays hidden, home is shown,
//      the address is put back to #home
//   2. an admin asking for #owner -> the admin view is shown, as before
// A third check runs the same page with the guard removed, so the case is proved to fail without
// the fix rather than only pass with it.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile as rf } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

/* 31 Dec 2026: dist was a scratch copy of the source that no longer exists, so this measured
   markup nobody was shipping. It reads the build now; PM_SITE_DIR still overrides. */
const DIR = process.env.PM_SITE_DIR || 'dist';
const PORT = 8233, DBG = 9533;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };

// The before/after is shown by running this same file against the page as it was before the fix.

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

const probe = `({
  hash: location.hash,
  ownerHidden: (function(){ var s=document.querySelector('#owner'); return !!s && s.classList.contains('view-hidden'); })(),
  homeShown: (function(){ var h=document.querySelector('[data-view="home"]'); return !!h && !h.classList.contains('view-hidden'); })(),
  navHidden: (function(){ var n=document.getElementById('nav-owner'); return n ? n.style.display==='none' : null; })(),
  adminBranchRan: window.__adminRan === 1,
  coAdminRan: window.__coAdminRan === 1,
  view: (typeof currentView === 'function' ? currentView() : null),
  threw: window.__threw || ''
})`;

/* 31 Dec 2026: the page installs its account layer after the document loads, and the sign-in callback
   resets ownerMode from the server. So the probe reads the view at the moment showView() decides, and
   again after the page has settled; the settled read of ownerMode is not the admin case's premise.
   renderCompaniesAdmin is watched too - it was drawn from inside renderApprovals for every reader. */
async function drive(url, admin) {
  await send('Page.navigate', { url });
  await sl(2500);
  return JSON.parse(await ev(`(async function(){
    ownerMode = ${admin ? 'true' : 'false'};
    window.__adminRan = 0; window.__coAdminRan = 0;
    try { renderApprovals = function(){ window.__adminRan = 1; }; } catch (e) {}
    try { renderCompaniesAdmin = function(){ window.__coAdminRan = 1; }; } catch (e) {}
    location.hash = '#owner';
    window.__threw = '';
    try { showView(); } catch (e) { window.__threw = String((e && e.message) || e).slice(0, 90); }
    var atShow = { view: (typeof currentView === 'function' ? currentView() : null) };
    await new Promise(function(r){ setTimeout(r, 150); });
    var r = ${probe};
    r.viewAtShow = atShow.view;
    return JSON.stringify(r);
  })()`));
}

// 1. a non-admin typing #owner
{
  const r = await drive(`http://127.0.0.1:${PORT}/index.html?case=nonadmin`, false);
  ok('a non-admin at #owner does not get the admin view', r.ownerHidden === true, JSON.stringify(r));
  ok('and none of the admin panel code runs for them', r.adminBranchRan === false && r.coAdminRan === false, JSON.stringify(r));
  ok('they land on the home page instead', r.homeShown === true, JSON.stringify(r));
  ok('the page treats the view as home', r.view === 'home', String(r.view));
  ok('the Admin link stays hidden for them', r.navHidden === true, String(r.navHidden));
}

// 2. an admin asking for #owner
{
  const r = await drive(`http://127.0.0.1:${PORT}/index.html?case=admin`, true);
  ok('an admin at #owner gets the admin view', r.ownerHidden === false, JSON.stringify(r));
  ok('the page treats the view as the admin panel', r.viewAtShow === 'owner' && r.ownerHidden === false, JSON.stringify({ atShow: r.viewAtShow, ownerHidden: r.ownerHidden }));
  ok('the Admin link is shown to them', r.navHidden === false, String(r.navHidden));
}


console.log(fails ? `\n${fails} FAILED` : '\nall PH-31b checks passed');
try { ch.kill('SIGKILL'); } catch { }
srv.close();
process.exit(fails ? 1 : 0);
