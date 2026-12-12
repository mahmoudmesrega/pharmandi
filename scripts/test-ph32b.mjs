// PH-32: a sign-up that dies after the account exists is no longer a dead end.
//   node scripts/test-ph32b.mjs
//
// The defect: signUp() made the auth user, wrote users/{uid}, and only then sent the confirmation
// mail. If the profile write threw, the account existed with no mail, and pressing the button again
// answered "email already in use" - the person could never get back to where they were.
//
// The real functions are lifted out of site/index.html and run against stubs, so this test proves
// the shipped code, not a copy of it. Five cases:
//   1. the ordinary path, and the order of the four steps
//   2. a profile write that throws still lets the mail go out, and says so
//   3. a second attempt on an existing account signs in and finishes the job instead of refusing
//   4. the same second attempt with the wrong password still refuses, with the true reason
//   5. a refused mail still leaves a profile behind
import { readFileSync } from 'node:fs';

const PAGE = process.env.PM_PAGE || 'site/index.html';
const src = readFileSync(PAGE, 'utf8');

function block(s, header) {
  const start = s.indexOf(header);
  if (start < 0) throw new Error('not found in source: ' + header);
  let depth = 0, i = s.indexOf('{', start);
  for (let j = i; j < s.length; j++) {
    if (s[j] === '{') depth++;
    else if (s[j] === '}') { depth--; if (depth === 0) return s.slice(start, j + 1); }
  }
  throw new Error('unbalanced braces after: ' + header);
}

let fails = 0;
const ok = (name, cond, detail = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`); };

// The page must carry the two steps as named functions; the old single-step sign-up does not.
let signUpSrc = null, finishSrc = null;
try { signUpSrc = block(src, 'signUp:async function(name,email,pw)'); } catch (e) { signUpSrc = null; }
try { finishSrc = block(src, 'signUpFinish:async function(user,name,email)'); } catch (e) { finishSrc = null; }
if (!signUpSrc || !finishSrc) {
  ok('the page sends the mail in a step that runs before the profile write', false,
    'signUpFinish is missing: the mail and the profile write are still one step, profile first');
  console.log(fails + ' FAILED');
  process.exit(1);
}

// one run of the real code against stubs; every step records its name in order
function run(opts = {}) {
  const calls = [];
  const au = {
    createUserWithEmailAndPassword: async () => { calls.push('createUser'); if (opts.createErr) throw opts.createErr; return { user: { uid: 'u1' } }; },
    updateProfile: async () => { calls.push('updateProfile'); },
    sendEmailVerification: async () => { calls.push('sendMail'); if (opts.sendErr) throw opts.sendErr; },
    signInWithEmailAndPassword: async () => { calls.push('signIn'); if (opts.signInErr) throw opts.signInErr; return { user: { uid: 'u1' } }; },
  };
  const BE = {
    ensureProfile: async () => { calls.push('profile'); if (opts.profileErr) throw opts.profileErr; },
    signUpFinish: null,
  };
  const cfg = { sendVerification: true };
  const factory = new Function('au', 'auth', 'BE', 'cfg', 'pmSyncMailLang', 'return ({' + signUpSrc + ',' + finishSrc + '})');
  const api = factory(au, {}, BE, cfg, () => {});
  BE.signUpFinish = api.signUpFinish;
  return { calls, api };
}

const err = (code) => Object.assign(new Error(code), { code });

// 1. the ordinary path
{
  const { calls, api } = run();
  const r = await api.signUp('حسن مسرج', 'someone@example.test', 'correct horse');
  ok('a new sign-up creates the account, names it, mails, then writes the profile',
    calls.join(',') === 'createUser,updateProfile,sendMail,profile', calls.join(','));
  ok('it reports no failure', !r.sendErr && !r.profileErr);
}

// 2. the profile write throws - the case the finding is about
{
  const { calls, api } = run({ profileErr: err('permission-denied') });
  const r = await api.signUp('حسن مسرج', 'someone@example.test', 'correct horse');
  ok('the confirmation mail still goes out when the profile write fails',
    calls.includes('sendMail'), calls.join(','));
  ok('the mail goes out before the profile is written',
    calls.indexOf('sendMail') < calls.indexOf('profile'), calls.join(','));
  ok('the refused profile write is reported to the page', !!r.profileErr && r.profileErr.code === 'permission-denied');
  ok('no mail failure is invented', !r.sendErr);
}

// 3. pressing the button again on an account that already exists
{
  const { calls, api } = run({ createErr: err('auth/email-already-in-use') });
  const r = await api.signUp('حسن مسرج', 'someone@example.test', 'correct horse');
  ok('an existing account is signed into instead of refused', calls.join(',') === 'createUser,signIn,sendMail,profile', calls.join(','));
  ok('it is marked as a returning attempt, not a new account', r.existing === true);
  ok('the profile is finished on that second attempt', calls.includes('profile'));
}

// 4. the same second attempt, with the wrong password
{
  const { calls, api } = run({ createErr: err('auth/email-already-in-use'), signInErr: err('auth/wrong-password') });
  let caught = null;
  try { await api.signUp('حسن مسرج', 'someone@example.test', 'wrong'); } catch (e) { caught = e; }
  ok('a wrong password still refuses', !!caught);
  ok('and it refuses with "email already in use", which is the true reason the page shows',
    caught && caught.code === 'auth/email-already-in-use', caught && caught.code);
  ok('nothing is written for a refused second attempt', !calls.includes('profile'), calls.join(','));
}

// 5. the mail is refused
{
  const { calls, api } = run({ sendErr: err('auth/too-many-requests') });
  const r = await api.signUp('حسن مسرج', 'someone@example.test', 'correct horse');
  ok('a refused mail is reported', !!r.sendErr && r.sendErr.code === 'auth/too-many-requests');
  ok('a refused mail still leaves a profile behind', calls.includes('profile'), calls.join(','));
}

// the shipped file, not only this test
ok('the shipped sign-up sends the mail from the same step that writes the profile',
  finishSrc.indexOf('sendEmailVerification') > -1 && finishSrc.indexOf('sendEmailVerification') < finishSrc.indexOf('ensureProfile'));
ok('the shipped sign-up handles an address that already has an account',
  /auth\/email-already-in-use/.test(signUpSrc) && /signInWithEmailAndPassword/.test(signUpSrc));

console.log(fails ? `\n${fails} FAILED` : '\nall PH-32b checks passed');
process.exit(fails ? 1 : 0);
