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

// D1 (10 Dec 2026): the page no longer carries a company's address, it fetches it from
// co/<slug>.json, and the request form fetches sup/<slug>.json. A page that ships without those
// directories looks perfect on the branch and puts "Could not load it. Try again." on every card in
// production, so the build fails here when a file the page will ask for is not in dist/.
function dataFileCheck() {
  const problems = [];
  const page = readFileSync(DIST + '/index.html', 'utf8');

  // every company the page can open carries its slug in the directory data
  const coSlugs = [...page.matchAll(/"co"\s*:\s*"([^"]+)"/g)].map((m) => m[1]);
  for (const slug of coSlugs) {
    try { readFileSync(DIST + '/co/' + slug + '.json'); } catch (e) { problems.push('co/' + slug + '.json is referenced by the page and missing from dist'); }
  }

  // A supplier with no address has no file, and the form says so; what must never happen is a file
  // that exists in the source tree and not in the build, because that turns a real address into
  // "not collected yet" in production.
  const srcSup = walk('site/sup').filter((f) => f.endsWith('.json'));
  for (const rel of srcSup) {
    try { readFileSync(DIST + '/sup/' + rel); } catch (e) { problems.push('sup/' + rel + ' exists in site/ and missing from dist'); }
  }

  console.log('data files: ' + coSlugs.length + ' company slugs the page can open, ' + srcSup.length + ' supplier address files, checked against dist/');
  for (const pr of problems) console.log('  MISSING  ' + pr);
  return problems.length;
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
const missingData = dataFileCheck();
if (missingData) {
  console.log('');
  console.log(missingData + ' data file(s) the page asks for are not in the build. A card would show its retry state in production.');
  process.exit(1);
}

if (bad) {
  console.log('');
  console.log(bad + ' file(s) in ' + ARTIFACT + ' do not match the build. The source tree has drifted from what is served.');
  process.exit(1);
}
console.log('build matches ' + ARTIFACT + ' (' + files.length + ' file(s) checked)');
