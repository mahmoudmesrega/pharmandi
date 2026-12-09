import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
// This test drives the real page against the real Firebase project: the ad it posts lands in
// production Firestore. It refuses to run unless the operator says so explicitly, because a test
// that writes to production is the boundary it is supposed to be testing.
if (process.env.ALLOW_PRODUCTION_WRITES !== '1') {
  console.error('REFUSED: tests/t26.mjs writes to the production Firestore project (pharmandi). Nothing was written.');
  console.error('Re-run with ALLOW_PRODUCTION_WRITES=1 only when a real write to production is intended,');
  console.error('and delete what it creates afterwards.');
  process.exit(2);
}
const base='http://127.0.0.1:8123/';
async function run(W,H,mobile,port,steps){
  const ch=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--remote-debugging-port='+port,`--window-size=${W},${H}`,'about:blank'],{stdio:'ignore'});
  await new Promise(r=>setTimeout(r,8000));
  const tabs=await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl); await new Promise(r=>ws.onopen=r);
  let id=0;const pend={};ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend[m.id]){pend[m.id](m.result);delete pend[m.id]}};
  const send=(method,params={})=>new Promise(r=>{const i=++id;pend[i]=r;ws.send(JSON.stringify({id:i,method,params}))});
  const ev=async x=>(await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true})).result?.value;
  const sl=ms=>new Promise(r=>setTimeout(r,ms));
  const shot=async n=>{const s=await send('Page.captureScreenshot',{format:'png'});writeFileSync(`/downloads/rv/${n}.png`,Buffer.from(s.data,'base64'))};
  await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:W,height:H,deviceScaleFactor:mobile?2:1,mobile});
  await steps({send,ev,sl,shot,nav:async u=>{await send('Page.navigate',{url:u});await sl(2500);}});
  ch.kill();
}
const out=[];
await run(1280,900,false,9391,async({send,ev,sl,shot,nav})=>{
  await nav(base); await ev('localStorage.clear()'); await nav(base+'#marketplace');
  await shot('s1-market-all');
  out.push('nav text: '+await ev(`[...document.querySelectorAll('nav.main a')].map(a=>a.textContent).join(' | ')`));
  out.push('supplies cards: '+await ev(`document.querySelectorAll('#supply-grid .card').length`)+' ; supplies has punches: '+await ev(`document.getElementById('supply-grid').innerText.includes('Punches')`));
  await ev(`document.querySelector('#mkt-cat [data-cat=part]').click()`); await sl(500); await shot('s2-market-parts');
  out.push('parts view cards: '+await ev(`document.querySelectorAll('#mkt-grid .card').length`)+' text: '+(await ev(`document.getElementById('mkt-grid').innerText`)).replace(/\n/g,' / ').slice(0,160));
  await ev(`document.querySelector('#mkt-cat [data-cat=machine]').click()`); await sl(500);
  out.push('machines view cards: '+await ev(`document.querySelectorAll('#mkt-grid .card').length`));
  await ev(`document.querySelector('#mkt-cat [data-cat=all]').click()`);
  await nav(base+'#supplies'); await sl(500); await shot('s3-supplies');
  // sign up
  await ev(`document.getElementById('signin-btn').click()`);await sl(400);await ev(`document.getElementById('auth-toggle').click()`);await sl(300);
  await ev(`document.getElementById('su-name').value='Sara Ali';document.getElementById('em').value='sara@example.com';document.getElementById('pw').value='longenough1';document.getElementById('pw2').value='longenough1';document.getElementById('email-form').requestSubmit()`);await sl(700);
  await nav(base+'#marketplace').catch(()=>{});
  out.push('signed in: '+await ev(`!!document.querySelector('.avatar-chip')||document.getElementById('signin-btn').style.display`));
  await ev(`document.querySelector('.open-sell').click()`);await sl(500);await shot('s4-sell-empty');
  out.push('sell dialog open: '+await ev(`document.getElementById('sell-dlg').open`));
  // no ad-type selector check
  out.push('type selects in sell form: '+await ev(`[...document.querySelectorAll('#sell-form select')].map(s=>s.id).join(',')`));
  // submit without photo
  await ev(`verifiedCompanies[normCo('Acme Pharma')]='Acme Pharma'`);await ev(`sl_t=1;document.getElementById('sl-title').value='Fette 2090i rotary tablet press';document.getElementById('sl-company').value='Acme Pharma';document.getElementById('sl-location').value='Cairo, Egypt';document.getElementById('sl-price').value='1200000';document.getElementById('sl-cur').value='EGP';document.getElementById('sl-cond').value='new';document.getElementById('sl-desc').value='2019 model, running, 35 stations, inspection possible in Cairo.';document.getElementById('sl-contact').value='sales@acme.example';document.getElementById('sell-form').requestSubmit()`);await sl(400);
  out.push('no-photo submit result: '+await ev(`document.getElementById('sell-done').innerText.slice(0,100)`)+' | err='+await ev(`document.getElementById('sl-photo-err').textContent`));
  await shot('s8-nophoto-submitted');
  const doc=await send('DOM.getDocument',{depth:1}); const q=await send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#sl-files'});
  await send('DOM.setFileInputFiles',{nodeId:q.nodeId,files:['/tmp/noise0.png']}); await sl(2500);
  out.push('oversize err: '+await ev(`document.getElementById('sl-photo-err').textContent`)+' thumbs='+await ev(`document.querySelectorAll('#sl-prev .tn').length`));
  await shot('s9-oversize-error');
  await send('DOM.setFileInputFiles',{nodeId:q.nodeId,files:['/tmp/test-machine.jpg']}); await sl(1500); await ev(`MAX_TOT=100000`); await send('DOM.setFileInputFiles',{nodeId:q.nodeId,files:['/tmp/noise_s.png']}); await sl(2500); await shot('s9b-total-error'); await ev(`MAX_TOT=600000; slImgs=[]; slRender()`);
  out.push('total err: '+await ev(`document.getElementById('sl-photo-err').textContent`)+' thumbs='+await ev(`document.querySelectorAll('#sl-prev .tn').length`));
  await send('DOM.setFileInputFiles',{nodeId:q.nodeId,files:['/tmp/test-machine.jpg']}); await sl(1500);
  out.push('thumbs: '+await ev(`document.querySelectorAll('#sl-prev .tn').length`));
  await shot('s5-sell-filled');
  await ev(`verifiedCompanies[normCo('Acme Pharma')]='Acme Pharma'`);
  await ev(`document.getElementById('sell-form').requestSubmit()`);await sl(800);
  out.push('done msg: '+await ev(`document.getElementById('sell-done').innerText.slice(0,120)`));
  await shot('s6-sell-done');
  await ev(`document.querySelector('#sell-dlg [data-close]').click()`);await sl(400);
  await ev(`document.querySelector('#marketplace').scrollIntoView()`);await sl(600);
  out.push('nophoto card has tile: '+await ev(`document.querySelectorAll('#mkt-grid .ph.noimg').length`));
  out.push('listing card: '+(await ev(`[...document.querySelectorAll('#mkt-grid .card')].filter(c=>c.innerText.includes('Fette 2090i rotary')).map(c=>c.innerText.replace(/\\n/g,' / ')).join('')`)).slice(0,200));
  out.push('card img is data url: '+await ev(`[...document.querySelectorAll('#mkt-grid .card img')].some(i=>i.src.startsWith('data:image/jpeg'))`));
  await shot('s7-market-with-listing');
  out.push('jobs form still separate: '+await ev(`!!document.getElementById('postad-form')&&document.getElementById('postad-title').textContent`));
});
console.log(out.join('\n'));
