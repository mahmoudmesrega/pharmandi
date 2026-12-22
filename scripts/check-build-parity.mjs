// Fails when the build of this tree stops reproducing what GitHub Pages is serving.
//
// FE-13 (18 Dec 2026 audit): this used to compare dist/ against artifacts/gh-pages, a 26 MB snapshot
// committed beside it. The snapshot was 165 files behind the live branch, so the gate compared the
// build to a stale copy of itself - worse than no gate, because it reported green while main and what
// is served disagreed. The comparison is now against the gh-pages branch itself.
//
//   node scripts/check-build-parity.mjs               # blocking: build must equal what is served
//   node scripts/check-build-parity.mjs --report-only # print the difference, exit 0
//
// Needs the branch locally: git fetch origin gh-pages:refs/remotes/origin/gh-pages
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const REPORT_ONLY = process.argv.includes('--report-only');
const BRANCH = process.env.PM_SERVED_REF || 'origin/gh-pages';
const DIST = 'dist';

execFileSync('node', ['scripts/build-site.mjs'], { stdio: 'inherit' });

const git = (args) => execFileSync('git', args, { encoding: 'buffer' });
let served;
try {
  served = git(['ls-tree', '-r', '--name-only', BRANCH]).toString('utf8').split('\n').filter(Boolean);
  /* 22 Dec 2026: preview/ is a deliberate, temporary preview path published on gh-pages on purpose, so
     the owner can click through a change before it ships. The build does not produce it and never
     should, so the gate ignores that one directory on the served side. Every other file is still
     compared byte for byte, in both directions. */
  served = served.filter((rel) => !rel.startsWith('preview/'));
} catch (e) {
  console.error('cannot read ' + BRANCH + ': run `git fetch origin gh-pages:refs/remotes/origin/gh-pages` first');
  process.exit(2);
}

let bad = 0;
const differences = [];
for (const rel of served) {
  let got = null;
  try { got = readFileSync(DIST + '/' + rel); } catch { got = null; }
  const want = git(['show', BRANCH + ':' + rel]);
  if (!got) { differences.push('missing from the build: ' + rel); bad++; continue; }
  if (!got.equals(want)) { differences.push('differs from what is served: ' + rel + ' (' + got.length + ' built, ' + want.length + ' served)'); bad++; }
}

const walk = (dir, base = dir) => {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = dir + '/' + name;
    if (statSync(p).isDirectory()) out.push(...walk(p, base));
    else out.push(p.slice(base.length + 1));
  }
  return out;
};
for (const rel of walk(DIST)) {
  if (!served.includes(rel)) { differences.push('built but not served: ' + rel); bad++; }
}

if (bad) {
  console.log('');
  for (const d of differences.slice(0, 40)) console.log('  ' + d);
  if (differences.length > 40) console.log('  ... and ' + (differences.length - 40) + ' more');
  console.log('');
  console.log(bad + ' file(s) differ between this build and ' + BRANCH + '.');
  if (REPORT_ONLY) {
    console.log('report-only: not failing this run (a pull request may change the page before it is deployed)');
    process.exit(0);
  }
  console.log('main must build exactly what is served: deploy, or revert.');
  process.exit(1);
}
console.log('build matches ' + BRANCH + ' exactly (' + served.length + ' file(s) checked)');
