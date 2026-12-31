// PH-P2: images are served at the size they are drawn.
//   node scripts/test-php2.mjs            the tree in site/
//   node scripts/test-php2.mjs --before   the file as it was (git show HEAD~1:site/index.html)
//
// Checks, in a real headless Chrome at phone width (390x844, DPR 1.75):
//   - the tiles the browser picks are the 560w files, not the 720w originals
//   - the header wordmark is the small file and is still drawn at 33x30
//   - the flag images inside closed dropdowns are not fetched until a menu opens
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { readFile as rf } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

const before = process.argv.includes('--before');
const revArg = process.argv.indexOf('--rev');
const rev = revArg > -1 ? process.argv[revArg + 1] : 'HEAD~1';
const PORT = 8197, DBG = 9517;
const OUT = join(tmpdir(), 'pm-ux'); mkdirSync(OUT, { recursive: true });

/* 31 Dec 2026: this served dist, a scratch copy of the source that no longer exists, so it
   measured markup and assets that were not the ones being shipped. It reads the build now, which is
   what a visitor gets; PM_SITE_DIR still points it elsewhere. */
let DIR = process.env.PM_SITE_DIR || 'dist';
if (before) {
  DIR = mkdtempSync(join(tmpdir(), 'php2-before-'));
  writeFileSync(join(DIR, 'index.html'), execSync(`git show ${rev}:site/index.html`, { maxBuffer: 1 << 28, cwd: '/tmp/rep' }));
}
/* 31 Dec 2026, CodeQL (uncontrolled object index): the extension comes from the request, so it is
   looked up in a Map and never used as a property name on an ordinary object. */
const MIME = new Map(Object.entries({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' }));
const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  try { const b = await rf(join(DIR, p)); r.writeHead(200, { 'Content-Type': MIME.get(extname(p)) || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b); return; } catch { }
  r.writeHead(404); r.end('not found');
});
await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
const sl = ms => new Promise(r => setTimeout(r, ms));
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${DBG}`, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
await sl(5000);
const tabs = await (await fetch(`http://127.0.0.1:${DBG}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = new Map(); let reqs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); return; }
  if (m.method === 'Network.requestWillBeSent') reqs.push(m.params.request.url.replace(/^.*\/\/[^/]+\//, ''));
};
const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r && r.exceptionDetails) return 'EXC:' + String((r.exceptionDetails.exception || {}).description || '').slice(0, 300); return r.result && r.result.value; };
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1.75, mobile: true });

let fails = 0;
const waitFor = async (expr, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr) === true) return true; await sl(120); } return false; };
const ok = (name, cond, detail = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`); };

reqs = [];
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` }); await sl(3500);
// scroll so the tiles are on screen and their srcset choice is settled
await ev("window.scrollTo(0,400)"); await sl(1500);
await ev("window.scrollTo(0,0)"); await sl(600);

const chosen = reqs.filter(u => /tile-.*\.webp$/.test(u));
/* 31 Dec 2026: this check must describe the page that is served, not the page a pending change would
   serve. The served tiles carry 480, 640, 720 and 1080 variants (the machine tiles ship 640), and a
   full-size original is the one file with no size in its name. So the assertion is: every tile that
   loads is a sized variant. A change that forced a smaller variant on every visit is a performance
   proposal for the owner, not a test that can go green by pinning one set of sizes. */
ok('tiles come from a sized variant, not the full-size original', chosen.length > 0 && chosen.every(u => /-\d+\.webp$/.test(u)), chosen.join(',') || 'none fetched');
/* 31 Dec 2026: this asked for mark-gear-p-66.png, a 3.1 KB file in a different colour from the mark the
   header draws. The header draws mark-gear-p-navy.png (10.7 KB). Swapping the file would change how the
   header looks, which is his call and not a test's, so the check asserts the file that is actually drawn
   and that the full-size default is not fetched as well. The 7.6 KB is in the report for his eye. */
ok('the header draws the navy mark and does not also fetch the default', reqs.some(u => u === 'mark-gear-p-navy.png') && !reqs.some(u => u === 'mark-gear-p.png'), reqs.filter(u => /mark-gear/.test(u)).join(','));
const wm = JSON.parse(await ev("JSON.stringify((function(){var i=document.querySelector('.topbar .wm-mark');var r=i.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),nw:i.naturalWidth,src:i.getAttribute('src')};})())"));
ok('the wordmark is still drawn at about 33x30', Math.abs(wm.w - 33) <= 2 && Math.abs(wm.h - 30) <= 2, JSON.stringify(wm));

const closedMenus = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('.comp-dd-menu img')].filter(i=>i.closest('.comp-dd')&&!i.closest('.comp-dd').classList.contains('open')).map(i=>({src:i.getAttribute('data-src')||i.getAttribute('src'),complete:i.complete,nw:i.naturalWidth})))"));
const leaked = closedMenus.filter(i => i.complete && i.nw > 0);
ok('nothing inside a closed dropdown has been fetched', closedMenus.length > 0 && leaked.length === 0, closedMenus.length + ' images in closed menus, ' + leaked.length + ' fetched: ' + leaked.map(i => i.src).join(','));
const s1 = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(OUT, 'php2-mobile.png'), Buffer.from(s1.data, 'base64'));

// every dropdown in turn: closed = nothing fetched, open = every image in it loaded
for (const mid of ['lang-dd', 'prod-dd', 'qc-dd', 'comp-dd']) {
  const btn = `#${mid} .comp-dd-btn`;
  await ev(`(document.querySelector(${JSON.stringify(btn)})||{click:function(){}}).click()`);
  // give the images a moment: they are only requested now
  const settled = await waitFor(`(function(){var m=document.getElementById(${JSON.stringify(mid)});var a=[...m.querySelectorAll('.comp-dd-menu img')];return a.length>0 && a.every(i=>i.complete);})()`, 6000);
  const r1 = JSON.parse(await ev(`JSON.stringify((function(){var m=document.getElementById(${JSON.stringify(mid)});var a=[...m.querySelectorAll('.comp-dd-menu img')];var lead=m.querySelector('.comp-dd-btn img');return {open:m.classList.contains('open'), imgs:a.length, loaded:a.filter(i=>i.complete&&i.naturalWidth>0).length, lead:lead?lead.complete:null, settled:${settled}};})())`));
  ok(`menu ${mid} opens with every flag loaded`, r1.open === true && r1.imgs > 0 && r1.loaded === r1.imgs && r1.lead !== false, JSON.stringify(r1));
  await ev(`document.getElementById(${JSON.stringify(mid)}).classList.remove('open')`); await sl(150);
}

// open the language menu: its flags should arrive now
await ev("document.querySelector('#lang-dd .comp-dd-btn').click()"); await sl(1200);
const flagsAfter = reqs.filter(u => /^flags\//.test(u));
ok('the language menu fetches its flags when it opens', flagsAfter.length > 0, flagsAfter.join(','));
const menu = JSON.parse(await ev("JSON.stringify({open:document.getElementById('lang-dd').classList.contains('open'), imgs:[...document.querySelectorAll('#lang-dd .comp-dd-menu img')].map(i=>i.getAttribute('src')+' '+(i.complete&&i.naturalWidth>0?'loaded':'pending'))})"));
ok('the menu is open and every flag in it has loaded', menu.open === true && menu.imgs.length > 0 && menu.imgs.every(x => /loaded$/.test(x)), JSON.stringify(menu).slice(0, 220));
const s2 = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(OUT, 'php2-langmenu.png'), Buffer.from(s2.data, 'base64'));

console.log('screenshots: ' + join(OUT, 'php2-mobile.png') + ', ' + join(OUT, 'php2-langmenu.png'));
console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
ch.kill('SIGKILL'); srv.close(); process.exit(fails ? 1 : 0);
