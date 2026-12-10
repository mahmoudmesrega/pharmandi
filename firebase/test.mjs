import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, writeBatch, increment, serverTimestamp, Timestamp } from 'firebase/firestore';
const env=await initializeTestEnvironment({projectId:'pharmandi-test',firestore:{rules:readFileSync('firestore.rules','utf8'),host:'127.0.0.1',port:8085}});
await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();
 await setDoc(doc(d,'admins/ADMIN'),{ok:true});
 await setDoc(doc(d,'ads/pub1'),{ownerUid:'ALICE',status:'published',title:'x'});
 await setDoc(doc(d,'ads/pend1'),{ownerUid:'ALICE',status:'pending',title:'y'});
 await setDoc(doc(d,'applications/a1'),{applicantUid:'ALICE',job:'j'});
 await setDoc(doc(d,'users/ALICE'),{name:'Alice',company:'Acme'});
 await setDoc(doc(d,'users/ALICE/data/lists'),{fav:['m:0'],cart:[]});
 await setDoc(doc(d,'requests/r1'),{requesterUid:'ALICE'});
 await setDoc(doc(d,'counters/pendingGlobal'),{count:1});});
const anon=env.unauthenticatedContext().firestore();
const alice=env.authenticatedContext('ALICE',{email_verified:true}).firestore();
const bob=env.authenticatedContext('BOB',{email_verified:true}).firestore();
const adminUnverified=env.authenticatedContext('ADMIN',{email_verified:false}).firestore();
const admin=env.authenticatedContext('ADMIN',{email_verified:true}).firestore();
const R=[];const t=async(n,p)=>{try{await p;R.push('PASS '+n)}catch(e){R.push('FAIL '+n+' :: '+String(e.message).slice(0,80))}};
await t('anon reads published ad',assertSucceeds(getDoc(doc(anon,'ads/pub1'))));
await t('anon denied pending ad',assertFails(getDoc(doc(anon,'ads/pend1'))));
await t('anon denied approve',assertFails(updateDoc(doc(anon,'ads/pend1'),{status:'published'})));
await t('anon denied create ad',assertFails(setDoc(doc(anon,'ads/n1'),{ownerUid:'X',status:'pending'})));
await t('anon denied applications',assertFails(getDoc(doc(anon,'applications/a1'))));
await t('anon denied user profile',assertFails(getDoc(doc(anon,'users/ALICE'))));
await t('anon denied admin list',assertFails(getDoc(doc(anon,'admins/ADMIN'))));
await t('anon denied companies write',assertFails(setDoc(doc(anon,'companies/k'),{v:1})));
await t('anon reads companies',assertSucceeds(getDoc(doc(anon,'companies/k'))));
await t('alice reads own pending ad',assertSucceeds(getDoc(doc(alice,'ads/pend1'))));
// Four cases in this file used to be red for fixture reasons, not because the rules were wrong.
// The old fixture built an ad stamped day:'2026-12-01', wrote counters/adDay_<companyKey>_<day>
// with a bare count, and moved counters/pendingGlobal without naming the ad. Against the rules as
// they stand that fails four ways: the day is proved against the server clock (PHM-042), so a
// hardcoded day is in the past; the daily counter is counters/adDay_<uid> with {count, dayStart},
// so the old path is unreadable and getAfter() returns null; the pending counter must name the ad
// created in the same batch (PHM-041); and the poster leaves its own audit row (PHM-040). The
// fixture below now does what the page does, so a red case here means the product changed.
const TODAY=new Date().toISOString().slice(0,10);
const TODAY_START=Timestamp.fromMillis(Date.UTC(+TODAY.slice(0,4),+TODAY.slice(5,7)-1,+TODAY.slice(8,10)));
const goodAd={ownerUid:'ALICE',status:'pending',kind:'machine',title:'Tablet press',company:'Acme',contact:'a@b.c',location:'Cairo',desc:'good machine',companyKey:'acme',day:TODAY,dayStart:TODAY_START,ts:serverTimestamp()};
// The batch the shipped page commits (createAd in site/index.html): the pending counter names the
// ad, the daily counter is counters/adDay_<uid> carrying a literal {count, dayStart}, and the
// poster leaves its own audit row. The literal count is read first, the way the page reads it.
async function adBatch(db,id,ad,pCount,dCount,uid){const u=uid||'ALICE';
  const cur=await getDoc(doc(db,'counters/adDay_'+u));
  const dayCount=((cur.exists()&&cur.data().count)||0)+1;
  const b=writeBatch(db);b.set(doc(db,'ads/'+id),ad);
  b.set(doc(db,'counters/pendingGlobal'),{count:increment(pCount),ad:id},{merge:true});
  b.set(doc(db,'counters/adDay_'+u),{count:dayCount,dayStart:ad.dayStart},{merge:true});
  b.set(doc(db,'adCounters/'+id),{uid:u,day:ad.day});
  b.set(doc(db,'audit/'+id),{actor:u,action:'ad.create',target:id,before:'',after:'pending',at:serverTimestamp()});
  b.set(doc(db,'counters/lastAd_'+u),{ts:serverTimestamp()},{merge:true});return b.commit();}
await t('alice creates pending ad (with counters)',assertSucceeds(adBatch(alice,'n2',goodAd,1,1)));
await t('alice denied ad within one minute of last',assertFails(adBatch(alice,'gap1',goodAd,1,1)));
await t('alice denied create without counters',assertFails(setDoc(doc(alice,'ads/n2b'),goodAd)));
await t('alice denied self-publish on create',assertFails(setDoc(doc(alice,'ads/n3'),Object.assign({},goodAd,{status:'published'}))));
await t('alice denied create as someone else',assertFails(setDoc(doc(alice,'ads/n4'),Object.assign({},goodAd,{ownerUid:'BOB'}))));
await t('alice denied oversized title',assertFails(adBatch(alice,'n5',Object.assign({},goodAd,{title:'x'.repeat(101)}),1,1)));
await t('alice denied oversized desc',assertFails(adBatch(alice,'n6',Object.assign({},goodAd,{desc:'x'.repeat(3001)}),1,1)));
await t('alice denied approving own ad',assertFails(updateDoc(doc(alice,'ads/pend1'),{status:'published'})));
{const b=writeBatch(alice);b.delete(doc(alice,'ads/n2'));b.set(doc(alice,'counters/pendingGlobal'),{count:increment(-1),ad:'n2'},{merge:true});await t('alice deletes own pending ad (with decrement)',assertSucceeds(b.commit()));}
await t('alice reads own profile',assertSucceeds(getDoc(doc(alice,'users/ALICE'))));
await t('alice reads own lists document',assertSucceeds(getDoc(doc(alice,'users/ALICE/data/lists'))));
await t('alice reads own application',assertSucceeds(getDoc(doc(alice,'applications/a1'))));
await t('alice cannot edit application',assertFails(updateDoc(doc(alice,'applications/a1'),{job:'z'})));
{const b=writeBatch(alice);b.set(doc(alice,'applications/a2'),{applicantUid:'ALICE',applicantName:'Alice',applicantEmail:'a@b.c',job:'QC analyst',co:'Acme',cv:'cv.pdf',cvUrl:'',ts:serverTimestamp(),day:'2026-12-01'});b.set(doc(alice,'counters/appDay_ALICE_2026-12-01'),{count:increment(1)},{merge:true});await t('alice creates own application',assertSucceeds(b.commit()));}
await t('bob denied alice profile',assertFails(getDoc(doc(bob,'users/ALICE'))));
await t('bob denied alice lists document',assertFails(getDoc(doc(bob,'users/ALICE/data/lists'))));
await t('bob denied alice application',assertFails(getDoc(doc(bob,'applications/a1'))));
await t('bob denied alice request',assertFails(getDoc(doc(bob,'requests/r1'))));
await t('bob denied alice pending ad',assertFails(getDoc(doc(bob,'ads/pend1'))));
await t('bob denied deleting alice ad',assertFails(deleteDoc(doc(bob,'ads/pub1'))));
await t('bob denied writing admins doc',assertFails(setDoc(doc(bob,'admins/BOB'),{ok:true})));
await t('bob denied approve',assertFails(updateDoc(doc(bob,'ads/pend1'),{status:'published'})));
await t('unverified-email admin denied approve',assertFails(updateDoc(doc(adminUnverified,'ads/pend1'),{status:'published'})));
{const b=writeBatch(admin);b.update(doc(admin,'ads/pend1'),{status:'published'});b.set(doc(admin,'counters/pendingGlobal'),{count:increment(-1),ad:'pend1'},{merge:true});await t('admin approves ad (with decrement)',assertSucceeds(b.commit()));}
await t('anon denied counter write',assertFails(setDoc(doc(anon,'counters/pendingGlobal'),{count:5})));
await t('alice denied direct counter reset',assertFails(setDoc(doc(alice,'counters/pendingGlobal'),{count:0},{merge:true})));
await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();
 await setDoc(doc(d,'counters/adDay_ALICE'),{count:19,dayStart:TODAY_START});
 await setDoc(doc(d,'counters/lastAd_ALICE'),{ts:Timestamp.fromMillis(Date.now()-600000)});
 await setDoc(doc(d,'counters/pendingGlobal'),{count:10});});
await t('alice creates 20th ad of the day (cap 20)',assertSucceeds(adBatch(alice,'cap19',goodAd,1,1)));
await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();
 await setDoc(doc(d,'counters/lastAd_ALICE'),{ts:Timestamp.fromMillis(Date.now()-600000)});});
await t('alice denied 21st ad same day',assertFails(adBatch(alice,'cap20',goodAd,1,1)));
await t('admin reads application',assertSucceeds(getDoc(doc(admin,'applications/a1'))));
await t('admin reads request',assertSucceeds(getDoc(doc(admin,'requests/r1'))));
await t('admin writes companies',assertSucceeds(setDoc(doc(admin,'companies/k'),{v:1})));
await t('admin denied writing admins doc (console only)',assertFails(setDoc(doc(admin,'admins/EVIL'),{ok:true})));
await t('admin denied reading alice private profile',assertFails(getDoc(doc(admin,'users/ALICE'))));
await t('random collection denied',assertFails(getDoc(doc(alice,'secret/x'))));
const D='2026-12-01';
await t('anon denied creating a stats doc',assertFails(setDoc(doc(anon,'stats/'+D),{day:D,views:increment(1),visits:increment(1),pages:{},src:{}},{merge:true})));
await t('alice creates first stats doc with 1 view',assertSucceeds(setDoc(doc(alice,'stats/'+D),{day:D,views:increment(1),visits:increment(1),pages:{home:increment(1)},src:{direct:increment(1)}},{merge:true})));
await t('alice adds another view',assertSucceeds(setDoc(doc(alice,'stats/'+D),{day:D,views:increment(1),visits:increment(0),pages:{news:increment(1)}},{merge:true})));
await t('alice denied +5 views',assertFails(setDoc(doc(alice,'stats/'+D),{day:D,views:increment(5),visits:increment(0),pages:{home:increment(1)}},{merge:true})));
await t('alice denied extra field (PII)',assertFails(setDoc(doc(alice,'stats/'+D),{day:D,views:increment(1),visits:increment(0),pages:{},src:{},email:'a@b.c'},{merge:true})));
await t('alice denied wrong day id',assertFails(setDoc(doc(alice,'stats/2026-12-02'),{day:D,views:increment(1),visits:increment(0),pages:{}},{merge:true})));
await t('alice denied bad doc id',assertFails(setDoc(doc(alice,'stats/evil'),{day:'evil',views:increment(1),visits:increment(0),pages:{}},{merge:true})));
await t('anon denied reading stats',assertFails(getDoc(doc(anon,'stats/'+D))));
await t('alice denied reading stats',assertFails(getDoc(doc(alice,'stats/'+D))));
await t('admin reads stats',assertSucceeds(getDoc(doc(admin,'stats/'+D))));
await t('admin denied deleting stats',assertFails(deleteDoc(doc(admin,'stats/'+D))));
console.log(R.join('\n'));console.log('pass',R.filter(x=>x.startsWith('PASS')).length,'fail',R.filter(x=>x.startsWith('FAIL')).length);
await env.cleanup();
