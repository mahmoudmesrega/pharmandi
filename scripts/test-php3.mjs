// PH-P3: the built page carries the same code, minified.
//   node scripts/test-php3.mjs
//
// The page ships with its inline scripts minified (mangle + compress). The risk in that is not
// syntax, it is a name: the page calls its own functions from HTML attributes (onclick="..."),
// so a renamed or dropped global would break a button that no parser notices.
//
// This checks, against the real build:
//   - every top-level function the source declares still exists in the built page, same name
//   - every window.X the source assigns is still assigned in the built page
//   - the built page loads and walks four views with no console error
//   - and it reports the byte and gzip difference it is paying for
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { readFile as rf } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

/* 31 Dec 2026: /tmp/rep was a scratch copy on one machine; the root is this script's parent. */
const ROOT = new URL('../', import.meta.url).pathname.replace(/\/$/, '');
execFileSync('node', [ROOT + '/scripts/build-site.mjs'], { stdio: 'inherit' });
const src = readFileSync(ROOT + '/site/index.html', 'utf8');
/* 31 Dec 2026: the build moves the page's own script out of index.html into js/p*.js, so a comparison
   against index.html alone finds none of the functions or window properties it is looking for and
   reports a build that is fine as broken. The built page is index.html plus every script it loads. */
const builtIndex = readFileSync(ROOT + '/dist/index.html', 'utf8');
const builtScripts = readdirSync(ROOT + '/dist/js').filter((f) => f.endsWith('.js'))
  .map((f) => readFileSync(ROOT + '/dist/js/' + f, 'utf8')).join('\n');
const built = builtIndex + '\n' + builtScripts;

let fails = 0;
const ok = (name, cond, detail = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`); };

// The functions that matter are the ones HTML attributes call by name: a minifier may rename
// anything it likes, but these have to survive under the same name or a button stops working.
const attrCalls = (s) => new Set([...s.matchAll(/\son(?:click|change|input|submit|keyup|blur|focus)="([^"]*)"/g)]
  .flatMap(m => [...m[1].matchAll(/(^|[^.\w$])([A-Za-z_$][\w$]*)\s*\(/g)].map(x => x[2]))
  .filter(n => !['return', 'if', 'this', 'function'].includes(n)));
const declared = (s) => new Set([...s.matchAll(/(?:function\s+([A-Za-z_$][\w$]*)\s*\(|window\.([A-Za-z_$][\w$]*)\s*=|(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*function)/g)]
  .flatMap(m => [m[1], m[2], m[3]]).filter(Boolean));
const called = attrCalls(src);
const have = declared(built);
const missingFn = [...called].filter(n => !have.has(n));
ok('every function an HTML attribute calls still exists under that name', missingFn.length === 0, (missingFn.slice(0, 8).join(',') || called.size + ' names called from attributes'));
/* 31 Dec 2026: the pattern read `window.x===` as an assignment, so a property the page only compares
   against was demanded of the build. A read is not a set: the = must not be followed by another =. */
const sw = new Set([...src.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)].map(m => m[1]));
const bw = new Set([...built.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)].map(m => m[1]));
const missingWin = [...sw].filter(n => !bw.has(n));
ok('every window property the source sets is still set', missingWin.length === 0, missingWin.slice(0, 8).join(',') || sw.size + ' window properties');
const gz = s => gzipSync(Buffer.from(s, 'utf8'), { level: 9 }).length;
ok('the built page is smaller than the source', builtIndex.length < src.length, `${src.length} -> ${builtIndex.length} bytes raw, ${gz(src)} -> ${gz(builtIndex)} gzipped`);
ok('no <script src> tag was turned into an inline one', (builtIndex.match(/<script[^>]*\bsrc=/g) || []).length >= (src.match(/<script[^>]*\bsrc=/g) || []).length);

// ---- the built page runs: four views, no console error ----
const PORT = 8203, DBG = 9523;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };
const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  try { const b = await rf(join(ROOT + '/dist', p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b); return; } catch { }
  r.writeHead(404); r.end('no');
});
await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
const sl = ms => new Promise(r => setTimeout(r, ms));
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${DBG}`, '--window-size=1400,900', 'about:blank'], { stdio: 'ignore' });
await sl(5000);
const tabs = await (await fetch(`http://127.0.0.1:${DBG}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = {}; const errors = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pend[m.id]) { pend[m.id](m.result); delete pend[m.id]; return; }
  if (m.method === 'Runtime.exceptionThrown') errors.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 160));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error: ' + (m.params.args || []).map(a => a.value || a.description || '').join(' ').slice(0, 160));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push('log: ' + String(m.params.entry.text).slice(0, 160));
};
const send = (m, p = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r && r.exceptionDetails) return 'EXC:' + String((r.exceptionDetails.exception || {}).description || '').slice(0, 200); return r.result && r.result.value; };
await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` }); await sl(3500);
for (const view of ['marketplace', 'companies', 'jobs', 'apis']) {
  await ev(`location.hash='#${view}'`); await sl(1400);
  const n = await ev("document.body.innerText.length");
  ok(`the ${view} view renders from the built page`, typeof n === 'number' && n > 300, 'text length ' + n);
}
// a button that is called from an HTML attribute, not an addEventListener
const inline = await ev("(function(){var b=[...document.querySelectorAll('[onclick],[onchange]')].filter(e=>e.offsetParent);return b.length;})()");
ok('inline onclick/onchange handlers are present on the built page', typeof inline === 'number' && inline > 0, inline + ' elements');
if (inline > 0) {
  await ev("(function(){var b=[...document.querySelectorAll('[onclick]')].filter(e=>e.offsetParent)[0];b.click();return 'clicked';})()");
  await sl(900);
}
ok('no console error while walking the views', errors.length === 0, errors.slice(0, 3).join(' | ') || 'clean');
writeFileSync('/tmp/php3-out.txt', errors.join('\n') + '\n');
console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
ch.kill('SIGKILL'); srv.close(); process.exit(fails ? 1 : 0);
