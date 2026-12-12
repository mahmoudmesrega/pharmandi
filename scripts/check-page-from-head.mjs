// Refuses a page that is not the build of the source tree in front of it.
//   node scripts/check-page-from-head.mjs dist/index.html
//   node scripts/check-page-from-head.mjs /tmp/some-page.html --quiet
//
// PH-17 (12 Dec 2026): the guard we had compared the build to artifacts/gh-pages, a snapshot of the
// same build committed beside it. That catches a source change nobody rebuilt, but it cannot catch
// the failure that actually shipped on 12 Dec: a deploy built from a tree older than main. The page
// and the snapshot agreed with each other and both were behind. This check asks the only question
// that catches it - is the file you are about to push the build of this tree? - and answers with the
// two hashes when it is not.
//
// Exit 0 means the page is this tree's build. Exit 1 means do not push it. Exit 2 means the check
// could not run.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const page = process.argv[2];
const quiet = process.argv.includes('--quiet');
if (!page) {
  console.error('usage: node scripts/check-page-from-head.mjs <page.html> [--quiet]');
  process.exit(2);
}

let candidate;
try { candidate = readFileSync(page); } catch (e) { console.error('cannot read ' + page); process.exit(2); }

const sha = (b) => createHash('sha256').update(b).digest('hex');

let built;
try {
  execFileSync('node', [new URL('./build-site.mjs', import.meta.url).pathname], { stdio: quiet ? 'pipe' : 'inherit' });
  built = readFileSync(new URL('../dist/index.html', import.meta.url).pathname);
} catch (e) {
  console.error('the build did not run, so nothing can be compared: ' + String(e && e.message || e).slice(0, 200));
  process.exit(2);
}

const a = sha(candidate), b = sha(built);
if (a === b) {
  if (!quiet) console.log('page is this tree\'s build: sha256 ' + a + ', ' + built.length + ' bytes');
  process.exit(0);
}

console.error('DO NOT PUSH: ' + page + ' is not the build of this tree.');
console.error('  page     : ' + candidate.length + ' bytes, sha256 ' + a);
console.error('  this tree: ' + built.length + ' bytes, sha256 ' + b);
console.error('Rebuild from the tree you mean to ship (node scripts/build-site.mjs) and push dist/index.html.');
process.exit(1);
