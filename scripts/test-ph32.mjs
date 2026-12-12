// PH-32: a refused profile write during sign-up, and whether the account recovers.
//   node /tmp/ph32.mjs <page file> <label>
import { readFileSync } from 'node:fs';

const FILE = process.argv[2] || '/tmp/rep/site/index.html';
const LABEL = process.argv[3] || 'page';
const src = readFileSync(FILE, 'utf8');

// The page is one long object literal; each BE member ends where the next one starts, so the
// extraction is by the neighbouring key rather than by counting braces through comments.
const NEXT = { signUp: '\n    signIn:function(', ensureProfile: '\n    signUp:async function(' };
function extract(name) {
  const marker = name + ':async function(';
  const start = src.indexOf(marker);
  if (start < 0) return null;
  const end = src.indexOf(NEXT[name], start);
  if (end < 0) return null;
  return src.slice(start, end).replace(/,\s*$/, '');
}

const signUpSrc = extract('signUp');
const ensureSrc = extract('ensureProfile');
console.log('== ' + LABEL);
console.log('signUp found:', !!signUpSrc, '| ensureProfile found:', !!ensureSrc);

// fakes: one auth user is created; the profile write fails the first time if asked to
function makeEnv(failFirstWrite) {
  let writes = 0, created = 0, sends = 0;
  const docs = new Map();
  const au = {
    createUserWithEmailAndPassword: async () => { created++; return { user: { uid: 'U1', email: 'new@example.test' } }; },
    updateProfile: async () => { },
    sendEmailVerification: async () => { sends++; },
  };
  const fs = {
    doc: (db, col, id) => ({ col, id }),
    getDoc: async ref => ({ exists: () => docs.has(ref.id), data: () => docs.get(ref.id) }),
    setDoc: async (ref, val) => { writes++; if (failFirstWrite && writes === 1) { const e = new Error('permission-denied'); e.code = 'permission-denied'; throw e; } docs.set(ref.id, val); },
  };
  const BE = {};
  const body = 'return ({' + (signUpSrc ? signUpSrc + ',' : '') + (ensureSrc ? ensureSrc + ',' : '') + '});';
  const built = new Function('au', 'auth', 'cfg', 'fs', 'db', 'BE', body)(au, {}, {}, fs, {}, BE);
  Object.assign(BE, built);
  return { BE, docs, stats: () => ({ writes, created, sends }), au, fs, db: {} };
}

const rows = [];
const rec = (n, ok, detail) => rows.push({ n, ok, detail });

// 1. the happy path: profile written once
{
  const e = makeEnv(false);
  const r = await e.BE.signUp('New Person', 'new@example.test', 'secret123').then(v => v, err => ({ err }));
  rec('sign-up writes the profile and sends the mail', !r.err && e.docs.has('U1') && e.stats().sends === 1, JSON.stringify({ profileErr: !!(r && r.profileErr), docs: [...e.docs.keys()] }));
}

// 2. the failing write, as the audit describes it
{
  const e = makeEnv(true);
  const r = await e.BE.signUp('New Person', 'new@example.test', 'secret123').then(v => v, err => ({ err }));
  const stranded = e.stats().created === 1 && !e.docs.has('U1');
  rec('a refused profile write leaves an auth user with no profile', stranded, JSON.stringify({ created: e.stats().created, profile: e.docs.has('U1') }));
  if (e.BE.ensureProfile) {
    // 3. the recovery: the next sign-in calls the same step and it lands
    const again = await e.BE.ensureProfile({ uid: 'U1' }, 'New Person', 'new@example.test').then(v => v, err => ({ err }));
    rec('the next attempt finishes the profile', !again.err && e.docs.has('U1') && again.created === true, JSON.stringify(again));
    // 4. and it never overwrites a profile that is already there
    const third = await e.BE.ensureProfile({ uid: 'U1' }, 'Other Name', 'other@example.test').then(v => v, err => ({ err }));
    const kept = e.docs.get('U1');
    rec('an existing profile is not overwritten', third.created === false && kept.name === 'New Person' && kept.email === 'new@example.test', JSON.stringify({ third, kept }));
  } else {
    rec('the next attempt finishes the profile', false, 'no ensureProfile in this build: nothing repairs the account');
    rec('an existing profile is not overwritten', false, 'no ensureProfile in this build');
  }
}

// 5. the page wires it where it matters
rec('sign-up reports the profile failure to the caller', /profileErr/.test(signUpSrc || ''), 'signUp returns profileErr');
rec('every sign-in repairs a missing profile', /ensureProfile\(u,nm,u\.email\)/.test(src), 'onBeAuth');

let pass = 0;
for (const r of rows) { if (r.ok) pass++; console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.n}  ${r.detail}`); }
console.log(`${pass}/${rows.length} passed`);
process.exit(pass === rows.length ? 0 : 1);
