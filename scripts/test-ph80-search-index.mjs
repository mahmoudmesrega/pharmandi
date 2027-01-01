#!/usr/bin/env node
/* PH-80 (18 Dec 2026): the header search indexed one company list while the directory drew another,
 * so a company that was in the grid could not be found at all.
 *
 *   node scripts/test-ph80-search-index.mjs                      against dist/, the built page
 *   PM_SITE_DIR=/path/to/built/site node scripts/test-ph80-search-index.mjs
 *
 * What it asserts, in the page itself:
 *   1. the search holds exactly one company entry per card the directory renders;
 *   2. every card's own English name finds that card (no card is unfindable);
 *   3. a typed search for ACG returns a company result, and opening it lands on ACG's card;
 *   4. the result reads in the page's language.
 * It also prints what the three names the audit listed as unfindable actually resolve to, because two
 * of them are machine makers in the production catalog rather than companies in the directory, and the
 * honest answer to that is a measurement, not a guess.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

const DIR = resolve(process.env.PM_SITE_DIR || 'dist');
const PORT = Number(process.env.PM_PAGE_PORT || 8281);
const DBG = Number(process.env.PM_PAGE_DEBUG || 9611);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };

const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  try { const b = await readFile(join(DIR, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' }); r.end(b); }
  catch { r.writeHead(404); r.end('not found'); }
});
await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--remote-debugging-port=' + DBG, '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });

const results = [];
const check = (name, got, want, extra = '') => results.push({ name, got, want, ok: JSON.stringify(got) === JSON.stringify(want), extra });
const notes = [];
try {
  let tabs = null;
  for (let i = 0; i < 40 && !tabs; i++) { await sleep(250); try { tabs = await (await fetch('http://127.0.0.1:' + DBG + '/json')).json(); } catch { } }
  if (!tabs) throw new Error('headless Chrome did not start');
  const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map(); const errors = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(m.params.exceptionDetails).slice(0, 200));
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r && r.exceptionDetails) return 'EXC:' + JSON.stringify(r.exceptionDetails).slice(0, 240);
    return r.result && r.result.value;
  };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' });
  await sleep(6000);

  /* ACG: typed search returns a company result, and opening it lands on ACG's card */
  const acgRows = await ev(`(function(){
    var i=document.getElementById('search'); i.value='ACG'; i.dispatchEvent(new Event('input',{bubbles:true}));
    document.getElementById('search-btn').click();
    return new Promise(function(r){setTimeout(function(){
      var b=document.getElementById('search-results');
      r([].slice.call(b.querySelectorAll('button[data-hit]')).map(function(x){return x.innerText.replace(/\\s+/g,' ').trim();}));
    },700);});
  })()`);
  check('a typed search for ACG returns a company result', Array.isArray(acgRows) && acgRows.some(t => /ACG/i.test(t)), true, JSON.stringify(acgRows));

  /* 31 Dec 2026: the cards are fetched when the directory loads, which the first search now starts, so
     the counts below are read after they arrive rather than measuring an empty grid. */
  await ev(`(function(){ if(window.pmStartDirectory) try{ window.pmStartDirectory(); }catch(e){} return 1; })()`);
  for (let i = 0; i < 60; i++) { if (await ev("document.querySelectorAll('#co-static .cocard').length > 0")) break; await sleep(250); }

  /* 31 Dec 2026: the 30 Dec rebuild draws the directory as .cx-card in #cx-grid, fifteen to a page, and
     keeps the records in window.pmCoRows. So the counts are: records in the directory, company entries
     in the search index, and cards on the page - and the index must cover every record, not just the
     cards a page happens to show. The tag is a function now, because it reads in the page's language. */
  const records = await ev("(window.pmCoRows||[]).length");
  const cards = await ev("document.querySelectorAll('#cx-grid .cx-card').length");
  const coIdx = await ev("INDEX.filter(function(x){var g=typeof x.tag==='function'?x.tag():x.tag; return g==='Company'||g==='\u0634\u0631\u0643\u0629';}).length");
  const allIdx = await ev("INDEX.length");
  console.log('MEASURE  records in the directory: ' + records + '   cards on the page: ' + cards);
  console.log('MEASURE  company entries in the search index: ' + coIdx + '   (whole index: ' + allIdx + ')');

  check('the search holds one company entry per company in the directory', coIdx, records);

  /* every card findable by its own English name, using the page's own normaliser and filter */
  const unfindable = await ev(`(function(){
    var out=[];
    (window.pmCoRows||[]).forEach(function(r){
      var n=String(r.e||r.a||'').trim(); if(!n) return;
      var q=sNorm(n);
      var hit=INDEX.filter(function(x){var g=typeof x.tag==='function'?x.tag():x.tag; return (g==='Company'||g==='\u0634\u0631\u0643\u0629') && x.q.indexOf(q)>-1;});
      if(!hit.length) out.push(r.s||n);
    });
    return out;
  })()`);
  console.log('MEASURE  cards no search can reach: ' + (Array.isArray(unfindable) ? unfindable.length : unfindable));
  if (Array.isArray(unfindable) && unfindable.length) console.log('         ' + unfindable.slice(0, 12).join(', '));
  check('every company in the directory can be found by its own name', Array.isArray(unfindable) ? unfindable.length : unfindable, 0);

  /* the four names the audit listed, typed into the header search as a visitor would */
  for (const name of ['ACG', 'Wacker', 'Bosch', 'Sartorius']) {
    const got = await ev(`(function(){
      var i=document.getElementById('search'); i.value=${JSON.stringify(name)}; i.dispatchEvent(new Event('input',{bubbles:true}));
      document.getElementById('search-btn').click();
      return new Promise(function(r){setTimeout(function(){
        var b=document.getElementById('search-results');
        var rows=[].slice.call(b.querySelectorAll('button[data-hit]')).map(function(x){return x.innerText.replace(/\\s+/g,' ').trim();});
        r({rows:rows, text:(b.innerText||'').replace(/\\s+/g,' ').trim().slice(0,160)});
      },700);});
    })()`);
    console.log('SEARCH  ' + name + ' -> ' + JSON.stringify(got && got.rows ? got.rows.slice(0, 3) : got));
  }

  const landed = await ev(`(async function(){
    /* the four-name loop above left the box showing its last query, so the ACG search runs again here */
    var si=document.getElementById('search');
    si.value='ACG'; si.dispatchEvent(new Event('input',{bubbles:true}));
    document.getElementById('search-btn').click();
    await new Promise(function(r){ setTimeout(r, 500); });
    var b=document.getElementById('search-results');
    var btn=[].slice.call(b.querySelectorAll('button[data-hit]')).filter(function(x){return /ACG/i.test(x.innerText);})[0];
    if(!btn) return 'no ACG result to open';
    btn.click();
    await new Promise(function(r){ setTimeout(r, 2200); });
    var card=document.querySelector('#cx-grid .cx-card[data-slug="acg"]');
    if(!card) return 'no acg card';
    var vis=!card.hidden && card.offsetParent!==null;
    return {visible:vis, flashed:card.classList.contains('search-hit-flash'), inView:Math.abs(card.getBoundingClientRect().top)<window.innerHeight};
  })()`);
  console.log('OPEN    ACG result -> ' + JSON.stringify(landed));
  check('opening the ACG result lands on ACG\u2019s own card, visible', !!(landed && landed.visible), true, JSON.stringify(landed));

  /* the result reads in the page's language */
  const arLabel = await ev(`(function(){
    if(typeof pmChooseLang==='function'){ try{ pmChooseLang('ar'); }catch(e){} }
    var i=document.getElementById('search'); i.value='ACG'; i.dispatchEvent(new Event('input',{bubbles:true}));
    document.getElementById('search-btn').click();
    return new Promise(function(r){setTimeout(function(){
      var b=document.getElementById('search-results');
      var t=(b.innerText||'').replace(/\\s+/g,' ').trim();
      r({text:t.slice(0,120), arabic:/[\\u0600-\\u06FF]/.test(t)});
    },700);});
  })()`);
  console.log('LANG    in Arabic the result reads: ' + JSON.stringify(arLabel));
  check('in Arabic the ACG result is named in Arabic', !!(arLabel && arLabel.arabic), true, JSON.stringify(arLabel));

  check('no page error was raised', errors.length, 0, JSON.stringify(errors.slice(0, 2)));
  notes.push('NOT TESTED here: a company page behind the card. This proves the search and the directory grid agree; the pages themselves are built and checked by the build.');
} finally {
  chrome.kill('SIGKILL');
  srv.close();
}

let pass = 0;
for (const t of results) { if (t.ok) pass++; console.log(`${t.ok ? 'PASS' : 'FAIL'}  ${t.name}  expected ${JSON.stringify(t.want)}, got ${JSON.stringify(t.got)}${t.ok ? '' : '  ' + t.extra}`); }
for (const n of notes) console.log('  ' + n);
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
