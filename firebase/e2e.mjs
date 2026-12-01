import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('/downloads/rv',{recursive:true});
const base='http://127.0.0.1:8123/';
const P='pharmandi-test', AUTH='http://127.0.0.1:9099', FS='http://127.0.0.1:8085';
const srv=spawn('python3',['-m','http.server','8123','--bind','127.0.0.1'],{cwd:'/tmp/mainrepo/dist',stdio:'ignore'});
const ch=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port=9371','--window-size=1280,800','about:blank'],{stdio:'ignore'});
await new Promise(r=>setTimeout(r,8000));
const tabs=await (await fetch('http://127.0.0.1:9371/json')).json();
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl); await new Promise(r=>ws.onopen=r);
const sl=ms=>new Promise(r=>setTimeout(r,ms));
let id=0;const pend={};ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend[m.id]){pend[m.id](m.result);delete pend[m.id]}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pend[i]=r;ws.send(JSON.stringify({id:i,method,params}))});
const ev=async x=>{for(let i=0;i<5;i++){const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r&&!r.exceptionDetails)return r.result?.value;if(r&&r.exceptionDetails&&i>=1)return 'EXC:'+JSON.stringify(r.exceptionDetails.exception?.description||'').slice(0,200);await sl(800)}};

const shot=async n=>{const s=await send('Page.captureScreenshot',{format:'png'});writeFileSync(`/downloads/rv/${n}.png`,Buffer.from(s.data,'base64'))};
await send('Page.enable');
const cfg={config:{apiKey:'fake-key',projectId:P,authDomain:'localhost'},emulator:{auth:AUTH,fs:['127.0.0.1',8085]},sendVerification:true};
await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.PM_FB_CONFIG=${JSON.stringify(cfg)};`});
const nav=async u=>{await send('Page.navigate',{url:u});await sl(1500);for(let i=0;i<40&&!(await ev('!!window.BE'));i++)await sl(500);};
let pass=0,fail=0; const res=[];
const check=(n,ok,d='')=>{(ok?pass++:fail++);res.push((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''));};
const tryp=async code=>await ev(`(async()=>{try{const r=await (${code});return 'OK:'+String(JSON.stringify(r)).slice(0,120)}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
const denied=s=>/permission-denied|Missing or insufficient/.test(s);
await nav(base+'?menu=b');
check('BE adapter loads with emulator config',await ev('!!window.BE'));
// UI sign-up Alice
const signup=async(n,e,p)=>{await ev(`document.getElementById('signin-btn').click()`);await sl(400);const t=await ev(`document.getElementById('auth-toggle')&&document.getElementById('su-name').offsetParent!==null`);if(!t){await ev(`document.getElementById('auth-toggle').click()`);await sl(300)}
 await ev(`document.getElementById('su-name').value=${JSON.stringify(n)};document.getElementById('em').value='${e}';document.getElementById('pw').value='${p}';document.getElementById('pw2').value='${p}';document.getElementById('email-form').requestSubmit()`);await sl(3000);};
await signup('Alice Test','alice@example.com','alicepass123');
const aUid=await ev('window.BE.uid()');
check('UI sign-up creates a real auth account',!!aUid,'uid='+aUid);
await shot('e1-alice-signedin');
check('owner bell hidden for normal user',(await ev(`getComputedStyle(document.getElementById('owner-bell')).display`))==='none');
check('profile doc stored in Firestore',/Alice/.test(await tryp(`window.BE.getProfile('${aUid}')`)));
check('own request create ok',/^OK/.test(await tryp(`window.BE.addRequest('${aUid}',{machine:'Test machine',msg:'hi',ts:Date.now()})`)));
check('own application create ok',/^OK/.test(await tryp(`window.BE.addApplication('${aUid}',{job:'QA',name:'Alice',ts:Date.now()})`)));
check('favorites saved',/^OK/.test(await tryp(`window.BE.setLists('${aUid}',{fav:['m1'],cart:[]})`)));
const adId=await ev(`window.BE.createAd({title:'Pending job',company:'Acme',status:'pending',ownerUid:'${aUid}',ts:Date.now()})`);
check('pending ad created by user',!!adId,'id='+adId);
check('user cannot create ad as published',denied(await tryp(`window.BE.createAd({title:'x',status:'published',ownerUid:'${aUid}'})`)));
check('user cannot approve own ad',denied(await tryp(`window.BE.setAdStatus('${adId}','published')`)));
{const r=await tryp(`window.BE.verify('Acme','Acme')`);check('user cannot write verified companies',denied(r),r);}
check('user not admin',(await ev(`window.BE.isAdmin('${aUid}')`))===false);
// sign out via UI
await ev(`signOut()`);await sl(1500);
check('visitor: uid empty after sign-out',!(await ev('window.BE.uid()')));
check('visitor cannot read alice requests',denied(await tryp(`window.BE.listMine('requests','requesterUid','${aUid}')`)));
check('visitor cannot read alice profile',denied(await tryp(`window.BE.getProfile('${aUid}')`)));
const vis=await tryp(`window.BE.loadAds(null,false)`);
check('visitor loads only published ads (pending hidden)',/^OK/.test(vis)&&!/Pending job/.test(vis),vis);
check('visitor cannot approve',denied(await tryp(`window.BE.setAdStatus('${adId}','published')`)));
await shot('e2-visitor');
// Bob normal user: cannot read Alice
await signup('Bob Test','bob@example.com','bobpass1234');
const bUid=await ev('window.BE.uid()');
check('bob cannot read alice requests',denied(await tryp(`window.BE.listMine('requests','requesterUid','${aUid}')`)));
check('bob cannot read alice profile',denied(await tryp(`window.BE.getProfile('${aUid}')`)));
check('bob cannot read alice lists',denied(await tryp(`window.BE.getLists('${aUid}')`)));
check('bob cannot delete alice ad',denied(await tryp(`window.BE.deleteAd('${adId}')`)));
await ev(`signOut()`);await sl(1000);
// Admin
await signup('Pharmandi Admin','admin@example.com','adminpass123');
const mUid=await ev('window.BE.uid()');
check('admin before grant: not admin',(await ev(`window.BE.isAdmin('${mUid}')`))===false);
const g=await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/admins/${mUid}`,{method:'PATCH',headers:{Authorization:'Bearer owner','content-type':'application/json'},body:JSON.stringify({fields:{email:{stringValue:'admin@example.com'}}})});
check('admin doc written out-of-band (stands in for console)',g.ok);
await nav(base+'?menu=b'); await sl(1500);
check('admin with UNVERIFIED email is not admin',(await ev(`window.BE.isAdmin('${mUid}')`))===false);
check('unverified admin cannot approve',denied(await tryp(`window.BE.setAdStatus('${adId}','published')`)));
const oob=await (await fetch(`${AUTH}/emulator/v1/projects/${P}/oobCodes`)).json();
const vc=oob.oobCodes.filter(o=>o.email==='admin@example.com'&&o.requestType==='VERIFY_EMAIL').pop();
check('verification email was issued by Auth',!!vc);
await fetch(vc.oobLink);
// force token refresh via sign-out/in
await ev(`signOut()`);await sl(1000);
await ev(`window.BE.signIn('admin@example.com','adminpass123')`);await sl(2500);
check('verified admin: isAdmin true',(await ev(`window.BE.isAdmin(window.BE.uid())`))===true);
check('owner bell visible for admin',(await ev(`getComputedStyle(document.getElementById('owner-bell')).display`))!=='none');
await shot('e3-admin');
check('admin can approve alice ad',/^OK/.test(await tryp(`window.BE.setAdStatus('${adId}','published')`)));
await ev(`signOut()`);await sl(1000);
const vis2=await tryp(`window.BE.loadAds(null,false)`);
check('visitor now sees the approved ad',/Pending job/.test(vis2),vis2);
{const r=await tryp(`window.BE.verify('zed','Zed')`);check('visitor cannot write verified companies',denied(r),r);}
writeFileSync('/tmp/mainrepo/firebase/e2e-results.txt',res.join('\n')+`\n\n${pass} pass, ${fail} fail\n`);
console.log(res.join('\n')+`\n${pass} pass, ${fail} fail`);
ch.kill();srv.kill();process.exit(0);
