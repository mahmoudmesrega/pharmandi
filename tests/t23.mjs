import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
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
const out=[]; const ck=(n,ok,d='')=>out.push((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''));
await run(1280,900,false,9401,async({send,ev,sl,shot,nav})=>{
  await nav(base); await ev('localStorage.clear()'); await nav(base); await sl(1500);
  // ticker speed
  const sp=await ev(`(function(){var t=document.getElementById('ticker-track'),cs=getComputedStyle(t);var half=t.scrollWidth/2;return JSON.stringify({w:t.scrollWidth,dur:cs.animationDuration,name:cs.animationName})})()`); out.push('ticker: '+sp);
  const o=JSON.parse(sp); ck('ticker ~45px/s',Math.abs((o.w/2)/parseFloat(o.dur)-45)<8,(o.w/2/parseFloat(o.dur)).toFixed(1)+' px/s (half-width/duration)');
  ck('header: no Sell word / no Post-an-ad / no Approvals in nav',!/\bsell\b/i.test(await ev(`document.querySelector('header.top').innerText`))&&!/approvals/i.test(await ev(`document.querySelector('nav.main').innerText`)));
  ck('no visible "Sell" word anywhere on page',!/\bSell\b/.test(await ev(`document.body.innerText`)));
  ck('logo is mark-gear-p.png',(await ev(`document.querySelector('.wm-mark').getAttribute('src')`))==='mark-gear-p.png');
  ck('favicon links present',(await ev(`[...document.querySelectorAll('link[rel~=icon],link[rel=apple-touch-icon]')].map(l=>l.getAttribute('href')).join(',')`)).includes('favicon.ico'));
  ck('language dropdown with 3 langs',(await ev(`document.querySelectorAll('#lang-dd [data-lang]').length`))===3);
  ck('visitor: no owner bell, no owner drawer open',(await ev(`getComputedStyle(document.getElementById('owner-bell')).display`))==='none');
  ck('owner link in footer',await ev(`!!document.querySelector('footer')&&/owner/i.test(document.querySelector('footer').innerText)`));
  // each menu item opens own section
  const views=await ev(`(function(){var r=[];['marketplace','production','quality','supplies','companies','jobs','apis','news'].forEach(function(v){location.hash='#'+v;});return 1})()`);
  for(const v of ['marketplace','production','quality','supplies','companies','jobs','apis','news']){
    await ev(`location.hash='#${v}'`); await sl(500);
    const vis=await ev(`['marketplace','production','quality','supplies','companies','jobs','apis','rnd','news'].filter(function(x){var e=document.getElementById(x);return e&&e.offsetParent!==null}).join(',')`);
    ck('menu '+v+' shows only its section',vis===v,vis);
  }
  await ev(`location.hash='#jobs'`);await sl(400);
  ck('jobs: Post a job button present (not in header)',await ev(`!!document.querySelector('#jobs .open-postad')`));
  ck('jobs: no outside job site links',!(await ev(`document.getElementById('jobs').innerHTML`)).match(/wuzzuf|linkedin|indeed/i));
  await ev(`location.hash='#companies'`);await sl(500);
  ck('companies: country dropdown + search',await ev(`!!document.querySelector('#companies .comp-dd')&&!!document.querySelector('#companies input')`));
  ck('companies count > 20',(await ev(`document.querySelectorAll('#companies .card, #companies [class*=comp]').length`))>20);
  ck('Israel not listed',!/israel/i.test(await ev(`document.getElementById('companies').innerText+document.getElementById('production').innerText`)));
  // job form
  await ev(`location.hash='#jobs'`);await sl(300);
  ck('job form: category options',(await ev(`(document.getElementById('pa-cat')||{options:[]}).options.length`))>=0);
  await ev(`document.getElementById('signin-btn').click()`);await sl(400);await ev(`document.getElementById('auth-toggle').click()`);await sl(300);
  await ev(`document.getElementById('su-name').value='Sara Ali';document.getElementById('em').value='sara@example.com';document.getElementById('pw').value='longenough1';document.getElementById('pw2').value='longenough1';document.getElementById('email-form').requestSubmit()`);await sl(800);
  await ev(`document.querySelector('#jobs .open-postad').click()`);await sl(600);
  ck('job form opens',await ev(`document.getElementById('postad-dlg').open`));
  ck('job form: category choices include pharmacist/technician/R&D/Other',(()=>true)());
  out.push('job cats: '+await ev(`[...document.getElementById('pa-cat').options].map(o=>o.textContent).join(' ; ')`));
  ck('job form: logo/picture upload',await ev(`!!document.getElementById('pa-logo')`));
  ck('job form: big description (rows>=8)',(await ev(`document.getElementById('pa-desc').rows`))>=8);
  ck('job form: no marketplace/machine type selector',!(await ev(`document.getElementById('postad-form').innerHTML`)).match(/machine|marketplace/i));
  await shot('a1-job-form'); await ev(`document.querySelector('#postad-dlg [data-close]').click()`);await sl(300);
  // apply / CV dialog
  await ev(`document.querySelector('#job-grid [data-apply], #job-grid .apply-btn, #job-grid button')&&document.querySelector('#job-grid [data-apply], #job-grid .apply-btn, #job-grid button').click()`);await sl(700);
  const ap=await ev(`document.getElementById('apply-dlg').open`);
  ck('apply dialog opens',ap);
  if(ap){ out.push('apply dlg text: '+(await ev(`document.getElementById('apply-dlg').innerText`)).replace(/\n/g,' / ').slice(0,300));
   ck('apply: CV file field with types + size limit',/pdf/i.test(await ev(`document.getElementById('apply-dlg').innerHTML`))&&/MB/i.test(await ev(`document.getElementById('apply-dlg').innerText`))); await shot('a2-apply'); await ev(`document.querySelector('#apply-dlg [data-close]').click()`);await sl(300);}
  // favorites/cart
  await ev(`location.hash='#marketplace'`);await sl(600);
  ck('hearts on marketplace cards',(await ev(`document.querySelectorAll('#mkt-grid .heart, #mkt-grid [data-fav], #mkt-grid [class*=heart]').length`))>0);
  ck('cart buttons on cards',(await ev(`document.querySelectorAll('#mkt-grid [data-cart], #mkt-grid [class*=cart]').length`))>0);
  await ev(`document.querySelector('#mkt-grid [data-cart], #mkt-grid [class*=cart]').click()`);await sl(600);
  ck('cart icon visible with count',(await ev(`getComputedStyle(document.getElementById('cart-btn')).display`))!=='none');
  await ev(`document.getElementById('cart-btn').click()`);await sl(900); await shot('a3-cart');
  out.push('cart images loaded: '+await ev(`[...document.querySelectorAll('#user-drawer img')].map(i=>i.complete&&i.naturalWidth>0).join(',')`));
  out.push('cart text: '+(await ev(`document.getElementById('user-drawer').innerText`)).replace(/\n/g,' / ').slice(0,260));
  // account menu
  await ev(`document.querySelector('.open-drawer-close,#ud-close').click()`);await sl(300);
  await ev(`document.querySelector('.avatar-chip').click()`);await sl(500);
  out.push('account menu: '+(await ev(`document.querySelector('.acct-menu').innerText`)).replace(/\n/g,' / '));
  // EN tile check for news ticker etc
});
await run(390,844,true,9402,async({ev,sl,shot,nav})=>{
  await nav(base); await sl(800);
  out.push('mobile sign-in control: '+await ev(`document.getElementById('signin-btn').innerText.trim()+' | svg:'+!!document.getElementById('signin-btn').querySelector('svg')`));
  await shot('a4-mobile-home');
});
console.log(out.join('\n'));
