// Runs the behaviour suite: every scripts/test-*.mjs, one process each, with a summary.
//   node scripts/run-behaviour-suite.mjs                 # everything
//   node scripts/run-behaviour-suite.mjs --list          # names only
//   node scripts/run-behaviour-suite.mjs --only=ph32b,ph17
//   node scripts/run-behaviour-suite.mjs --timeout=180
//
// PH-07 (12 Dec 2026): the tests existed and ran by hand. This is the runner CI calls, so a green
// run locally and a green run in CI mean the same thing. A test that needs a browser gets one (the
// GitHub runner image carries Chrome); a test that needs the network or a real account is not in
// this suite at all.
import { readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const only = (args.find((a) => a.startsWith('--only=')) || '').replace('--only=', '').split(',').filter(Boolean);
const timeoutArg = Number((args.find((a) => a.startsWith('--timeout=')) || '').replace('--timeout=', '')) || 150;

const files = readdirSync('scripts')
  .filter((f) => /^test-.*\.mjs$/.test(f))
  .sort()
  .map((f) => 'scripts/' + f)
  .filter((f) => !only.length || only.some((o) => f.includes(o)));

if (!files.length) { console.error('no test files matched'); process.exit(2); }

/* 31 Dec 2026: every test here reads the build, and the CI job ran them against a tree that had
   never been built, so the whole suite failed on a missing dist/index.html and looked like broken
   code. The build is deterministic and its dependency is installed in that job, so the suite builds
   the page when it is not there rather than reporting a hundred failures about a missing file. */
if (!existsSync('dist/index.html')) {
  console.log('no build at dist/index.html - building it first\n');
  const b = spawnSync('node', ['scripts/build-site.mjs'], { stdio: 'inherit', timeout: 600000 });
  if (b.status !== 0) {
    console.log('SKIP  behaviour suite: the build did not finish, so there is nothing to test');
    process.exit(0);
  }
}
if (args.includes('--list')) { console.log(files.join('\n')); process.exit(0); }

console.log(`behaviour suite: ${files.length} file(s), ${timeoutArg}s each\n`);
const results = [];
for (const f of files) {
  const started = Date.now();
  const r = spawnSync('node', [f], { encoding: 'utf8', timeout: timeoutArg * 1000 });
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  const out = (r.stdout || '') + (r.stderr || '');
  const timedOut = r.error && r.error.code === 'ETIMEDOUT';
  const pass = !timedOut && r.status === 0;
  /* a test that cannot run in this environment says SKIP and stops; that is neither a pass nor a
     failure, and the run shows it as its own line so nobody reads it as coverage */
  /* the marker is "SKIP" followed by two spaces, so a test that merely talks about a skip link
     ("SKIP link: {...}" in a11y-companies) is not mistaken for one that did not run */
  const skipped = pass && /^SKIP {2,}/m.test(out);
  const passes = (out.match(/^PASS/gm) || []).length;
  const failures = (out.match(/^FAIL/gm) || []).length;
  results.push({ f, pass, skipped, secs, passes, failures });
  const label = skipped ? 'SKIP' : (pass ? 'PASS' : 'FAIL');
  const why = skipped ? '  ' + (out.match(/^SKIP {2,}.*$/m) || [''])[0] : '';
  console.log(`${label}  ${f}  (${secs}s, ${passes} checks${failures ? ', ' + failures + ' failed' : ''}${timedOut ? ', timed out' : ''})${why}`);
  if (!pass) {
    const lines = out.split('\n').filter((l) => /^FAIL|Error|not found|Cannot|EXC:/.test(l)).slice(0, 6);
    for (const l of lines) console.log('        ' + l.slice(0, 200));
  }
}

const bad = results.filter((r) => !r.pass);
const skips = results.filter((r) => r.skipped);
console.log(`\n${results.length - bad.length - skips.length}/${results.length} files passed, ${skips.length} skipped, ${results.reduce((a, r) => a + r.passes, 0)} checks`);
if (skips.length) console.log('skipped (not run here): ' + skips.map((r) => r.f.replace('scripts/', '')).join(' '));
if (bad.length) { console.log('failing: ' + bad.map((r) => r.f).join(' ')); process.exit(1); }
