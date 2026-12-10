// Fails when the site build stops reproducing the page we actually serve.
// PH-17 (10 Dec 2026): the reference used to be artifacts/gh-pages, a copy committed on the same
// branch, so a change made in both site/ and artifacts/ compared the branch to a snapshot of itself
// and proved nothing. The reference is now the deployed tree on origin/gh-pages, fetched at run time:
// the question this answers is "does this source tree build the bytes that are being served?".
// artifacts/gh-pages is still kept as the reviewed copy, and it is checked against origin/gh-pages
// so a stale copy is reported instead of quietly passing.
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16);
// the served page is over a megabyte, past execFileSync's 1 MB default buffer
const git = (...a) => execFileSync('git', a, { encoding: 'buffer', maxBuffer: 128 * 1024 * 1024 });

execFileSync('node', ['scripts/build-site.mjs'], { stdio: 'inherit' });

let fetched = true;
try { git('fetch', '--quiet', 'origin', 'gh-pages'); } catch (e) { fetched = false; }
if (!fetched) {
  console.log('parity: could not fetch origin/gh-pages, so there is nothing to compare against.');
  console.log('parity: refusing to pass. A check that cannot see the served tree proves nothing.');
  process.exit(2);
}

const servedFiles = git('ls-tree', '-r', '--name-only', 'origin/gh-pages').toString().trim().split('\n');
let bad = 0;
for (const rel of servedFiles) {
  if (!existsSync('dist/' + rel)) continue;              // the build covers the page and its data files
  const served = git('show', 'origin/gh-pages:' + rel);
  const built = readFileSync('dist/' + rel);
  if (!built.equals(served)) {
    console.log('differs from the served copy: ' + rel + ' (built ' + sha(built) + ', served ' + sha(served) + ')');
    bad++;
  }
}
if (!bad) console.log('parity: the build reproduces the served page byte for byte (' + sha(readFileSync('dist/index.html')) + ').');

// The reviewed copy on the branch must match what is deployed, or it is not a review of anything.
const art = 'artifacts/gh-pages/index.html';
if (existsSync(art)) {
  const a = readFileSync(art), s = git('show', 'origin/gh-pages:index.html');
  if (!a.equals(s)) {
    console.log('artifacts/gh-pages/index.html is stale: ' + sha(a) + ' on the branch, ' + sha(s) + ' served.');
    bad++;
  }
}
if (bad) {
  console.log('');
  console.log(bad + ' mismatch(es). The source tree does not reproduce what origin/gh-pages serves.');
  process.exit(1);
}
