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
import { readdirSync } from 'node:fs';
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
  const passes = (out.match(/^PASS/gm) || []).length;
  const failures = (out.match(/^FAIL/gm) || []).length;
  results.push({ f, pass, secs, passes, failures });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${f}  (${secs}s, ${passes} checks${failures ? ', ' + failures + ' failed' : ''}${timedOut ? ', timed out' : ''})`);
  if (!pass) {
    const lines = out.split('\n').filter((l) => /^FAIL|Error|not found|Cannot|EXC:/.test(l)).slice(0, 6);
    for (const l of lines) console.log('        ' + l.slice(0, 200));
  }
}

const bad = results.filter((r) => !r.pass);
console.log(`\n${results.length - bad.length}/${results.length} files passed, ${results.reduce((a, r) => a + r.passes, 0)} checks`);
if (bad.length) { console.log('failing: ' + bad.map((r) => r.f).join(' ')); process.exit(1); }
