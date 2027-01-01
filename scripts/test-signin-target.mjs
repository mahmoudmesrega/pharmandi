// The address the sign-in page returns to, after CodeQL flagged it as cross-site scripting.
//   node scripts/test-signin-target.mjs
//
// 31 Dec 2026: target() takes the page's own query string and hands the result to the link's href.
// It used to regex-test the whole address and pass it along; it now rebuilds the address from a
// checked host, path, query and fragment, so no user-typed text reaches the href as it stands. This
// proves the shape for the addresses the site produces and for the ones an attacker would try.
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../site/signin.js', import.meta.url), 'utf8');
const start = src.indexOf('function target() {');
if (start < 0) throw new Error('target() is not in site/signin.js any more');
let depth = 0, end = -1;
for (let j = src.indexOf('{', start); j < src.length; j++) {
  if (src[j] === '{') depth++;
  else if (src[j] === '}') { depth--; if (!depth) { end = j + 1; break; } }
}
const fn = src.slice(start, end);

let fails = 0;
const ok = (name, cond, detail = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`); };
const run = (cont) => new Function('cont', fn + '\nreturn target();')(cont);

const CASES = [
  ['https://pharmandi.com/#claim-acme', 'https://pharmandi.com/?pmclaim=1#claim-acme', 'the claim page the site itself links to'],
  ['https://www.pharmandi.com/x?y=1', 'https://www.pharmandi.com/x?y=1&pmclaim=1', 'the www host keeps its host and query'],
  ['https://pharmandi.com/?pmclaim=1', 'https://pharmandi.com/?pmclaim=1', 'a marker already there is not added twice'],
  ['https://evil.example/', 'https://pharmandi.com/?pmclaim=1', 'another origin is refused'],
  ['javascript:alert(1)', 'https://pharmandi.com/?pmclaim=1', 'a javascript: address is refused'],
  ['', 'https://pharmandi.com/?pmclaim=1', 'an empty address lands on the site'],
  ['https://pharmandi.com/#<script>', 'https://pharmandi.com/?pmclaim=1', 'a fragment that is not a plain name is dropped'],
  ['https://pharmandi.com/x/"><script>', 'https://pharmandi.com/?pmclaim=1', 'a path that is not a plain path is dropped'],
];
for (const [cont, want, why] of CASES) {
  const got = run(cont);
  ok(why, got === want, JSON.stringify(cont) + ' -> ' + JSON.stringify(got));
}
/* the one thing the href must never carry: a scheme other than https, or a host that is not this site */
const HOSTILE = ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'https://pharmandi.com.evil.example/',
  'https://pharmandi.com@evil.example/', '//evil.example/', 'https://evil.example/?x=https://pharmandi.com/'];
for (const cont of HOSTILE) {
  const got = run(cont);
  const safe = /^https:\/\/(www\.)?pharmandi\.com(\/|\?|#|$)/.test(got) && !/evil/.test(got);
  ok('stays on this site: ' + JSON.stringify(cont).slice(0, 50), safe, got);
}

console.log(fails ? `\n${fails} FAILED` : '\nthe sign-in return address is rebuilt from checked parts');
process.exit(fails ? 1 : 0);
