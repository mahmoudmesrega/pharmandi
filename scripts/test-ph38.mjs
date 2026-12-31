// PH-38: does a Google sign-in end with a users/{uid} profile, and is a returning user's kept?
//   node /tmp/ph38.mjs <page file> <label>
import { readFileSync } from 'node:fs';

/* 31 Dec 2026: this reads the page's source text - the build minifies it and moves it into js/*.js -
   so the source is the right file. It defaulted to /tmp/rep/site, a scratch copy that only ever
   existed on one machine. */
const FILE = process.argv[2] || 'site/index.html';
const LABEL = process.argv[3] || 'page';
const src = readFileSync(FILE, 'utf8');

const NEXT = { ensureProfile: '\n    signUp:async function(' };
function extract(name) {
  const marker = name + ':async function(';
  const start = src.indexOf(marker);
  if (start < 0) return null;
  const end = src.indexOf(NEXT[name], start);
  if (end < 0) return null;
  return src.slice(start, end).replace(/,\s*$/, '');
}

const ensureSrc = extract('ensureProfile');
const onBeAuthRepairs = /if\(!r\[0\] && BE\.ensureProfile\)/.test(src) && /ensureProfile\(u,nm,u\.email\)/.test(src);
const gStart = src.indexOf('google:');
const gBody = gStart > 0 ? src.slice(gStart, src.indexOf('signIn:', gStart) > 0 ? src.indexOf('signIn:', gStart) : gStart + 1200) : '';
const googleUsesPopup = /signInWithPopup/.test(gBody) && /GoogleAuthProvider/.test(gBody);
const googleFinishesProfile = /ensureProfile\(u,u\.displayName/.test(gBody);
const googleGoesThroughAuthListener = /BE\.onAuth\(onBeAuth\)/.test(src);

console.log('== ' + LABEL);
console.log('ensureProfile found:', !!ensureSrc, '| onBeAuth repairs:', onBeAuthRepairs, '| google via popup:', googleUsesPopup, '| auth listener wired:', googleGoesThroughAuthListener);

function makeEnv(docs) {
  const fs = {
    doc: (db, col, id) => ({ col, id }),
    getDoc: async ref => ({ exists: () => docs.has(ref.id), data: () => docs.get(ref.id) }),
    setDoc: async (ref, val) => { docs.set(ref.id, val); },
  };
  const BE = {};
  const body = 'return ({' + (ensureSrc ? ensureSrc : '') + '});';
  Object.assign(BE, new Function('fs', 'db', 'BE', body)(fs, {}, BE));
  return { BE, docs };
}

const rows = [];
const rec = (n, ok, detail) => rows.push({ n, ok, detail });

// 1. a Google account signing in for the first time, with no profile document
{
  const docs = new Map();
  const { BE } = makeEnv(docs);
  const gUser = { uid: 'G1', email: 'G.User@example.test', displayName: 'G User' };
  if (BE.ensureProfile) {
    const r = await BE.ensureProfile(gUser, gUser.displayName, gUser.email).then(v => v, e => ({ err: e }));
    const doc = docs.get('G1');
    rec('a first Google sign-in ends with a profile', !r.err && !!doc && doc.name === 'G User' && doc.email === 'g.user@example.test', JSON.stringify(doc || r));
  } else {
    rec('a first Google sign-in ends with a profile', false, 'no ensureProfile: nothing writes the document');
  }
}

// 2. a returning Google user whose profile is already there
{
  const docs = new Map([['G1', { name: 'G User', email: 'g.user@example.test', phone: '', company: '', created: 1 }]]);
  const { BE } = makeEnv(docs);
  if (BE.ensureProfile) {
    const r = await BE.ensureProfile({ uid: 'G1', displayName: 'Changed Name' }, 'Changed Name', 'other@example.test');
    const doc = docs.get('G1');
    rec('a returning Google user keeps their profile', r.created === false && doc.name === 'G User' && doc.created === 1, JSON.stringify(doc));
  } else {
    rec('a returning Google user keeps their profile', false, 'no ensureProfile');
  }
}

// 3. the wiring: the Google entry point goes through the auth listener that repairs
rec('the Google path runs through the sign-in handler that repairs', googleUsesPopup && googleGoesThroughAuthListener && onBeAuthRepairs,
  JSON.stringify({ popup: googleUsesPopup, listener: googleGoesThroughAuthListener, repair: onBeAuthRepairs }));
rec('the Google entry point finishes the profile itself', googleFinishesProfile, JSON.stringify({ entry: googleFinishesProfile }));

let pass = 0;
for (const r of rows) { if (r.ok) pass++; console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.n}  ${r.detail}`); }
console.log(`${pass}/${rows.length} passed`);
process.exit(pass === rows.length ? 0 : 1);
