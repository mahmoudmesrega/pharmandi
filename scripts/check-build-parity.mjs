// Fails when the site build stops reproducing the page we serve.
// artifacts/gh-pages/ holds the reviewed copy of what GitHub Pages serves. Every file in it must
// come out of `node scripts/build-site.mjs` byte for byte, so a change made only in site/ cannot
// ship, and a change made only in the served copy cannot silently stay the only copy.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const ARTIFACT = 'artifacts/gh-pages';
const DIST = 'dist';

execFileSync('node', ['scripts/build-site.mjs'], { stdio: 'inherit' });

function walk(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = dir + '/' + name;
    if (statSync(p).isDirectory()) out.push(...walk(p, base));
    else out.push(p.slice(base.length + 1));
  }
  return out;
}

let bad = 0;
const files = walk(ARTIFACT);
for (const rel of files) {
  const want = readFileSync(ARTIFACT + '/' + rel);
  let got = null;
  try { got = readFileSync(DIST + '/' + rel); } catch (e) { got = null; }
  if (!got) {
    console.log('missing from dist: ' + rel);
    bad++;
  } else if (!got.equals(want)) {
    console.log('differs from the served copy: ' + rel + ' (' + got.length + ' bytes built, ' + want.length + ' served)');
    bad++;
  }
}
if (bad) {
  console.log('');
  console.log(bad + ' file(s) in ' + ARTIFACT + ' do not match the build. The source tree has drifted from what is served.');
  process.exit(1);
}
console.log('build matches ' + ARTIFACT + ' (' + files.length + ' file(s) checked)');
