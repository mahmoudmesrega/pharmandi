/* NEW-14 (28 Dec 2026, the auditor): a sealed company posts its first ad and not its second.
   Reproduced here: ad 1 with no adCaps document is accepted (200); ad 2, once adCaps/{uid} exists, is
   refused with an "evaluation error" rather than a denial.

   Run: node firebase/new14-second-ad-probe.mjs   (java + the cached emulator jar; FIREBASE_JAR / EMU_PORT)
   Synthetic records only; nothing touches a live project.

   Eliminations done by neutralising one function at a time and re-running this probe unchanged:
   the adCaps update rule, ownAdEntersPending, pendIncOk, adDayOk and gapOk each replaced in turn - the
   second ad still fails. So the raise is inside okAd. The working hypothesis is Firestore's per-evaluation
   document-access limit: on ad 1 the counters do not exist, every exists() short-circuits and its get()
   never runs; on ad 2 they exist and every read executes. Not yet proved - the next step is to count them.
*/
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
const JAR = process.env.HOME + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar';
const PORT = 8146, PROJECT='demo-pharmandi', FS=`http://127.0.0.1:${PORT}`;
const NAME=`projects/${PROJECT}/databases/(default)/documents`, BASE=`${FS}/v1/${NAME}`;
const emu=spawn('java',['-jar',JAR,'--port',String(PORT),'--project_id',PROJECT,'--rules','/workspace/pharmandi/firebase/firestore.rules'],{stdio:['ignore','pipe','pipe']});
const up=async()=>{try{return !!(await fetch(`${FS}/`)).status;}catch{return false;}};
for(let i=0;i<80;i++){await sleep(400); if(await up())break;}
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const T=(uid)=>`${b64({alg:'none',typ:'JWT'})}.${b64({sub:uid,aud:PROJECT,iss:'https://securetoken.google.com/'+PROJECT,iat:1,exp:9999999999,email_verified:true})}.`;
const C=T('uidC');
const s=v=>({stringValue:v}), i=v=>({integerValue:String(v)});
const seed=async(p,f)=>(await fetch(`${BASE}/${p}`,{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields:f})})).status;
const d=new Date(), day=d.toISOString().slice(0,10);
const dayStart=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate())).toISOString();
await seed('accounts/uidC',{verified:{booleanValue:true},suspended:{booleanValue:false}});
await seed('companyCards/uidC',{claimCompany:s('acme'),name:s('Acme')});
await seed('companies/acme',{badge:s('yellow'),sealUntil:i(0)});
await seed('companyOwners/acme',{approvedUid:s('uidC')});
async function post(id, minuteOffset){
  const ts=new Date(Date.now()+minuteOffset*60000).toISOString();
  const writes=[
    {update:{name:`${NAME}/ads/${id}`,fields:{kind:s('machine'),company:s('Acme'),contact:s('x'),title:s('T'),desc:s('d'),location:s('Cairo'),status:s('pending'),ownerUid:s('uidC'),companyKey:s('acme'),day:s(day),dayStart:{timestampValue:dayStart},section:s('marketplace'),cat:s(''),companyUid:s('uidC'),companySlug:s('acme')}},updateTransforms:[{fieldPath:'ts',setToServerValue:'REQUEST_TIME'}]},
    {update:{name:`${NAME}/adCaps/uidC`,fields:{ad:s(id),ts:{timestampValue:ts},pending:i(id==='a1'?1:2)}}},
    {update:{name:`${NAME}/counters/adDay_uidC`,fields:{count:i(minuteOffset+1),dayStart:{timestampValue:dayStart}}}},
    {update:{name:`${NAME}/adCounters/${id}`,fields:{uid:s('uidC'),day:s(day)}}},
    {transform:{document:`${NAME}/counters/lastAd_uidC`,fieldTransforms:[{fieldPath:'ts',setToServerValue:'REQUEST_TIME'}]}},
  ];
  const r=await fetch(`${FS}/v1/${NAME}:commit`,{method:'POST',headers:{Authorization:'Bearer '+C,'Content-Type':'application/json'},body:JSON.stringify({writes})});
  const body=await r.text();
  console.log(`ad ${id} (adCaps ${id==='a1'?'absent':'present'}) ->`, r.status, r.status>=400?body.slice(0,200).replace(/\s+/g,' '):'ok');
  return r.status;
}
await post('a1',0);
const oldTs=new Date(Date.now()-180000).toISOString();
await fetch(`${BASE}/counters/lastAd_uidC`,{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields:{ts:{timestampValue:oldTs}}})});
await post('a2',2);
emu.kill('SIGTERM');
