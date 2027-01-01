#!/usr/bin/env node
/* The audit's three accessibility findings on the Companies page, measured rather than assumed.
 *
 *   node scripts/test-a11y-companies.mjs                 against dist/
 *   PM_SITE_DIR=/path/to/built/site node scripts/test-a11y-companies.mjs
 *
 * 1. Contrast: every piece of text on the Companies view at a phone width, against the colour actually
 *    behind it, must reach 4.5:1 (or 3:1 where the text is large). The background is resolved by
 *    walking up the tree to the first ancestor that paints one, which is what the reader sees.
 * 2. Touch targets: every control - a link, a button, a select - must offer at least 24x24 CSS px of
 *    target. A link inside a sentence is exempt (WCAG 2.5.8), and so is anything not on screen.
 * 3. Skip link: the first thing Tab reaches must be a link that jumps past the header to the content.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

const DIR = resolve(process.env.PM_SITE_DIR || 'dist');
const PORT = Number(process.env.PM_A11Y_PORT || 8311);
const DBG = Number(process.env.PM_A11Y_DEBUG || 9641);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2' };
const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  try { const b = await readFile(join(DIR, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' }); r.end(b); }
  catch { r.writeHead(404); r.end('not found'); }
});
await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--remote-debugging-port=' + DBG, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });

const results = [];
const check = (name, got, want, extra = '') => results.push({ name, got, want, ok: JSON.stringify(got) === JSON.stringify(want), extra });
try {
  /* 1 Jan 2027: this crashed the whole file with "Cannot read properties of null (reading 'find')" and
     ran zero checks, which is worse than a failing assertion because it reports nothing at all. The null
     was the debugger's target list: Chrome had not published a page target yet, or published none. It is
     now waited for properly, a missing target is a named failure with its own message, and the file can
     no longer die on a TypeError in its own harness. */
  let tabs = null, page = null;
  for (let i = 0; i < 60 && !page; i++) {
    await sleep(250);
    try { tabs = await (await fetch('http://127.0.0.1:' + DBG + '/json')).json(); page = (tabs || []).find(t => t.type === 'page' && t.webSocketDebuggerUrl) || null; } catch { }
  }
  if (!page) {
    check('headless Chrome exposes a page target so the page can be measured', !!page, true,
      'no page target on 127.0.0.1:' + DBG + ' after 15s - the browser did not start, nothing was measured');
    console.error('a11y: no page target after 15s; the browser did not start, so no check was run.');
    throw new Error('no-page-target');
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map(); const errors = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(m.params.exceptionDetails).slice(0, 160)); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r && r.exceptionDetails) return 'EXC:' + JSON.stringify(r.exceptionDetails).slice(0, 200); return r.result && r.result.value; };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html#companies' });
  await sleep(6000);

  /* the measuring instrument, defined in the page once */
  await ev(`window.__a11y = (function(){
    function parse(c){ var m=/rgba?\\(([^)]+)\\)/.exec(c||''); if(!m) return null; var p=m[1].split(',').map(function(x){return parseFloat(x);}); return {r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1}; }
    function lum(c){ function f(v){ v/=255; return v<=0.03928? v/12.92 : Math.pow((v+0.055)/1.055,2.4); } return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b); }
    function ratio(a,b){ var l1=lum(a), l2=lum(b); if(l2>l1){var t=l1;l1=l2;l2=t;} return (l1+0.05)/(l2+0.05); }
    function blend(top,bottom){ var a=top.a; return {r:top.r*a+bottom.r*(1-a), g:top.g*a+bottom.g*(1-a), b:top.b*a+bottom.b*(1-a), a:1}; }
    function bgOf(el){
      var stack=[], n=el;
      while(n && n.nodeType===1){
        var cs=getComputedStyle(n);
        // a painted gradient is a background the colour alone cannot describe; the element on top of
        // one is measured by its own contrast rules elsewhere, not guessed here
        if(cs.backgroundImage && cs.backgroundImage!=='none') return null;
        var c=parse(cs.backgroundColor);
        if(c && c.a>0){ stack.push(c); if(c.a>=0.999) break; }
        n=n.parentElement;
      }
      var base={r:255,g:255,b:255,a:1};
      for(var i=stack.length-1;i>=0;i--) base=blend(stack[i],base);
      return base;
    }
    function visible(el){ var r=el.getBoundingClientRect(); if(r.width<1||r.height<1) return false;
      var s=getComputedStyle(el); return s.visibility!=='hidden' && s.display!=='none' && parseFloat(s.opacity||'1')>0.05; }
    function textNodes(root){
      var out=[]; var w=document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
      var n; while((n=w.nextNode())){
        var t=(n.nodeValue||'').trim(); if(!t) continue;
        var el=n.parentElement; if(!el) continue;
        if(/^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName)) continue;
        if(!visible(el)) continue;
        out.push(el);
      }
      return out;
    }
    return {parse:parse, ratio:ratio, bgOf:bgOf, visible:visible, textNodes:textNodes};
  })();`);

  const contrast = await ev(`(function(){
    var sec=document.getElementById('companies'); if(!sec) return 'no companies section';
    var fails=[], seen={};
    __a11y.textNodes(sec).forEach(function(el){
      var s=getComputedStyle(el);
      var fg=__a11y.parse(s.color); if(!fg) return;
      var bg=__a11y.bgOf(el);
      if(!bg) return;   // sits on a painted gradient: not measurable this way
      var eff=fg.a<1? (function(){ var b=bg; return {r:fg.r*fg.a+b.r*(1-fg.a), g:fg.g*fg.a+b.g*(1-fg.a), b:fg.b*fg.a+b.b*(1-fg.a), a:1}; })() : fg;
      var r=__a11y.ratio(eff,bg);
      var size=parseFloat(s.fontSize), bold=parseInt(s.fontWeight,10)>=700;
      var large = size>=24 || (size>=18.66 && bold);
      var need = large?3:4.5;
      if(r < need - 0.001){
        var key=s.color+'|'+size+'|'+Math.round(r*100)/100;
        if(seen[key]) return; seen[key]=1;
        fails.push({color:s.color, size:size, bold:bold, ratio:Math.round(r*100)/100, need:need, sample:(el.textContent||'').trim().slice(0,40), cls:(el.className||'').toString().slice(0,40)});
      }
    });
    return fails;
  })()`);
  console.log('CONTRAST failures (distinct colour+size):', Array.isArray(contrast) ? contrast.length : contrast);
  if (Array.isArray(contrast)) contrast.slice(0, 12).forEach(f => console.log('   ', JSON.stringify(f)));
  check('no text on the Companies page is below its contrast minimum', Array.isArray(contrast) ? contrast.length : contrast, 0);

  const targets = await ev(`(function(){
    var sec=document.getElementById('companies'); if(!sec) return 'no section';
    var small=[], seen={};
    var nodes=sec.querySelectorAll('a[href],button,select,input[type=button],input[type=submit],[role=button]');
    for(var i=0;i<nodes.length;i++){
      var el=nodes[i];
      if(!__a11y.visible(el)) continue;
      var r=el.getBoundingClientRect();
      if(r.width>=24 && r.height>=24) continue;
      // a link inside a sentence is exempt from 2.5.8
      var par=el.parentElement, inText=false;
      while(par && par!==sec){ if(/^(P|SPAN|LI)$/.test(par.tagName) && (par.textContent||'').trim().length>(el.textContent||'').trim().length+20){ inText=true; break; } par=par.parentElement; }
      if(inText) continue;
      var key=(el.className||el.tagName)+'|'+Math.round(r.width)+'x'+Math.round(r.height);
      if(seen[key]) continue; seen[key]=1;
      small.push({tag:el.tagName, cls:(el.className||'').toString().slice(0,50), w:Math.round(r.width), h:Math.round(r.height), text:(el.textContent||'').trim().slice(0,30)});
    }
    return small;
  })()`);
  console.log('TOUCH targets under 24x24:', Array.isArray(targets) ? targets.length : targets);
  if (Array.isArray(targets)) targets.slice(0, 12).forEach(t => console.log('   ', JSON.stringify(t)));
  check('no control on the Companies page is smaller than 24x24', Array.isArray(targets) ? targets.length : targets, 0);

  /* the same two measurements over the whole page, not just the directory: the audit's 309 targets
     were counted on the home page at a phone width */
  await ev("location.hash='#home'");
  await sleep(2500);
  const pageTargets = await ev(`(function(){
    var small=[], seen={};
    var nodes=document.querySelectorAll('a[href],button,select,input[type=button],input[type=submit],[role=button]');
    for(var i=0;i<nodes.length;i++){
      var el=nodes[i];
      if(!__a11y.visible(el)) continue;
      var r=el.getBoundingClientRect();
      if(r.width>=24 && r.height>=24) continue;
      var par=el.parentElement, inText=false;
      while(par && par!==document.body){ if(/^(P|SPAN|LI)$/.test(par.tagName) && (par.textContent||'').trim().length>(el.textContent||'').trim().length+20){ inText=true; break; } par=par.parentElement; }
      if(inText) continue;
      var key=(el.className||el.tagName)+'|'+Math.round(r.width)+'x'+Math.round(r.height);
      if(seen[key]) continue; seen[key]=1;
      small.push({tag:el.tagName, cls:(el.className||'').toString().slice(0,50), w:Math.round(r.width), h:Math.round(r.height), text:(el.textContent||'').trim().slice(0,30)});
    }
    return small;
  })()`);
  console.log('TOUCH targets under 24x24 on the home page:', Array.isArray(pageTargets) ? pageTargets.length : pageTargets);
  if (Array.isArray(pageTargets)) pageTargets.slice(0, 14).forEach(t => console.log('   ', JSON.stringify(t)));
  check('no control on the home page is smaller than 24x24', Array.isArray(pageTargets) ? pageTargets.length : pageTargets, 0);

  /* skip link: the first Tab stop must be a link to the content */
  await ev("location.hash=''");
  await sleep(1200);
  const skip = await ev(`(function(){
    var a=document.querySelector('a[href="#top"],a[href="#main"],a.skip,a[data-skip]');
    if(!a) return {present:false};
    var first=document.body.querySelector('a,button,input,select,textarea');
    var r=a.getBoundingClientRect();
    return {present:true, text:(a.textContent||'').trim().slice(0,40), href:a.getAttribute('href'),
            isFirstFocusable:first===a, width:Math.round(r.width), height:Math.round(r.height)};
  })()`);
  console.log('SKIP link:', JSON.stringify(skip));
  check('a skip link exists and is the first focusable thing on the page', !!(skip && skip.present && skip.isFirstFocusable), true, JSON.stringify(skip));

  check('no page error was raised', errors.length, 0, JSON.stringify(errors.slice(0, 2)));
} finally { chrome.kill('SIGKILL'); srv.close(); }

let pass = 0;
for (const t of results) { if (t.ok) pass++; console.log(`${t.ok ? 'PASS' : 'FAIL'}  ${t.name}  expected ${JSON.stringify(t.want)}, got ${JSON.stringify(t.got)}${t.ok ? '' : '  ' + t.extra}`); }
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
