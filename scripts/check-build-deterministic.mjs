// Fails when two builds of this tree are not byte-identical.
//
// 25 Dec 2026 audit: the job called "Build matches the served artifact" was skipped on every commit,
// because it only compared when release/live-source already held the commit under test - which is
// never true at CI time, since the deploy that moves release/live-source runs after CI. It reported
// green without comparing anything. The served-vs-built question is now answered where it can be
// answered, at deploy time, by scripts/check-page-from-head.mjs; this job answers the other question
// that is answerable on any commit: does this tree build the same bytes twice?
//
//   node scripts/check-build-deterministic.mjs               # build twice, compare
//   node scripts/check-build-deterministic.mjs --compare-only <dirA> <dirB>   # compare two trees
import { execFileSync } from 'node:child_process';
import { cpSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';

const args = process.argv.slice(2);
const compareOnly = args.includes('--compare-only');
const BUILD = new URL('./build-site.mjs', import.meta.url).pathname;
const DIST = new URL('../dist', import.meta.url).pathname;
const sha = (b) => createHash('sha256').update(b).digest('hex');

function walk(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = dir + '/' + name;
    if (statSync(p).isDirectory()) out.push(...walk(p, base));
    else out.push(p.slice(base.length + 1));
  }
  return out;
}

function compare(a, b) {
  const fa = walk(a), fb = walk(b);
  const diffs = [];
  for (const rel of fa) {
    if (!fb.includes(rel)) { diffs.push('only in the first build: ' + rel); continue; }
    const x = readFileSync(a + '/' + rel), y = readFileSync(b + '/' + rel);
    if (!x.equals(y)) diffs.push('differs between the two builds: ' + rel + ' (' + x.length + ' vs ' + y.length + ' bytes)');
  }
  for (const rel of fb) if (!fa.includes(rel)) diffs.push('only in the second build: ' + rel);
  return { diffs, files: fa.length };
}

let A, B;
if (compareOnly) {
  A = args[args.indexOf('--compare-only') + 1];
  B = args[args.indexOf('--compare-only') + 2];
  if (!A || !B) { console.error('usage: --compare-only <dirA> <dirB>'); process.exit(2); }
} else {
  A = tmpdir() + '/build-a-' + process.pid;
  B = tmpdir() + '/build-b-' + process.pid;
  for (const d of [A, B]) rmSync(d, { recursive: true, force: true });
  console.log('build 1 of 2');
  execFileSync('node', [BUILD], { stdio: 'inherit' });
  cpSync(DIST, A, { recursive: true });
  console.log('build 2 of 2');
  execFileSync('node', [BUILD], { stdio: 'inherit' });
  cpSync(DIST, B, { recursive: true });
}

const { diffs, files } = compare(A, B);
const page = readFileSync(DIST + '/index.html');
if (diffs.length) {
  console.log('');
  for (const d of diffs.slice(0, 40)) console.log('  ' + d);
  if (diffs.length > 40) console.log('  ... and ' + (diffs.length - 40) + ' more');
  console.log('');
  console.log(diffs.length + ' difference(s) between two builds of this tree: the build is not reproducible.');
  process.exit(1);
}
console.log('two builds of this tree are identical: ' + files + ' file(s) compared byte for byte.');
console.log('Served-vs-built is enforced at deploy time by scripts/check-page-from-head.mjs, which builds');
console.log('this tree and compares it to the page it is about to push. For this tree that page is');
console.log('dist/index.html, sha256 ' + sha(page) + ', ' + page.length + ' bytes.');
if (!compareOnly) { rmSync(A, { recursive: true, force: true }); rmSync(B, { recursive: true, force: true }); }
