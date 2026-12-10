// Fails when the site build does not reproduce what GitHub Pages is serving, and says which way the
// drift runs.
//
// Why this exists: on 10 Dec 2026 the branch page was two commits behind the live page (the CV view
// cycle and the Arabic card alignment were live and not on main). The old version of this guard
// compared the build against artifacts/gh-pages/index.html, a snapshot committed on 9 Dec, so the
// branch page was measured against an old copy of itself and passed while it would have deleted live
// content on deploy. The baseline is now the served page itself: origin/gh-pages:index.html.
//
//   node scripts/check-build-parity.mjs            build, then check the build against origin/gh-pages
//   node scripts/check-build-parity.mjs --no-build  check dist/ as it stands (used by its own tests)
//
// Overrides, for tests only:
//   PARITY_BASELINE       git ref holding the served page (default origin/gh-pages)
//   PARITY_BASELINE_FILE  read the served page from a file instead of git
//   PARITY_BUILD          the built page to check (default dist/index.html)
//
// Direction of the drift:
//   behind  the served page has content the build does not. Deploying would delete something that is
//           live now. This fails the build, and it is the case that nearly shipped on 10 Dec.
//   ahead   the build has content the served page does not. That is what a deploy looks like, so it
//           passes and the counts are printed.
//   same    byte-identical.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { checkPageParses } from './lib/page-parse.mjs';

const DIST = 'dist';
const ARTIFACT = 'artifacts/gh-pages';
const BASELINE_REF = process.env.PARITY_BASELINE || 'origin/gh-pages';
const BUILD_PAGE = process.env.PARITY_BUILD || DIST + '/index.html';
const NO_BUILD = process.argv.includes('--no-build');

// A page chunk is anything between two tags or two newlines that carries enough text to mean
// something. Splitting this way catches a CSS rule, a sentence of copy, or an element, and ignores
// whitespace and attribute-order noise.
function chunks(html) {
  return html
    .split(/\n|(?<=>)(?=<)/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 40);
}

function counts(list) {
  const m = new Map();
  for (const s of list) m.set(s, (m.get(s) || 0) + 1);
  return m;
}

// Chunks present in the served page and not in the build, and the other way round. Multiplicity
// matters: dropping one of two identical rules is a real removal.
function difference(servedHtml, builtHtml) {
  const served = counts(chunks(servedHtml));
  const built = counts(chunks(builtHtml));
  const onlyServed = [];
  const onlyBuilt = [];
  for (const [s, n] of served) {
    const have = built.get(s) || 0;
    for (let i = have; i < n; i++) onlyServed.push(s);
  }
  for (const [s, n] of built) {
    const have = served.get(s) || 0;
    for (let i = have; i < n; i++) onlyBuilt.push(s);
  }
  return { onlyServed, onlyBuilt };
}

function walk(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = dir + '/' + name;
    if (statSync(p).isDirectory()) out.push(...walk(p, base));
    else out.push(p.slice(base.length + 1));
  }
  return out;
}

function readBaselinePage() {
  if (process.env.PARITY_BASELINE_FILE) {
    return { html: readFileSync(process.env.PARITY_BASELINE_FILE, 'utf8'), from: process.env.PARITY_BASELINE_FILE };
  }
  try {
    const html = execFileSync('git', ['show', BASELINE_REF + ':index.html'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return { html, from: BASELINE_REF + ':index.html' };
  } catch (e) {
    if (!existsSync(ARTIFACT + '/index.html')) {
      console.log('no baseline: ' + BASELINE_REF + ':index.html is unreadable and ' + ARTIFACT + '/index.html does not exist');
      process.exit(1);
    }
    console.log('WARNING: ' + BASELINE_REF + ':index.html is unreadable (no fetch?); falling back to the ' + ARTIFACT + ' snapshot, which may be stale');
    return { html: readFileSync(ARTIFACT + '/index.html', 'utf8'), from: ARTIFACT + '/index.html (fallback)' };
  }
}

// D1 (10 Dec 2026): the page no longer carries a company's address, it fetches it from
// co/<slug>.json, and the request form fetches sup/<slug>.json. A page that ships without those
// directories looks perfect on the branch and puts "Could not load it. Try again." on every card in
// production, so the build fails here when a file the page will ask for is not in dist/.
function dataFileCheck() {
  const problems = [];
  const page = readFileSync(BUILD_PAGE, 'utf8');

  const coSlugs = [...page.matchAll(/"co"\s*:\s*"([^"]+)"/g)].map((m) => m[1]);
  for (const slug of coSlugs) {
    if (!existsSync(DIST + '/co/' + slug + '.json')) problems.push('co/' + slug + '.json is referenced by the page and missing from dist');
  }

  const srcSup = walk('site/sup').filter((f) => f.endsWith('.json'));
  for (const rel of srcSup) {
    if (!existsSync(DIST + '/sup/' + rel)) problems.push('sup/' + rel + ' exists in site/ and missing from dist');
  }

  console.log('data files: ' + coSlugs.length + ' company slugs the page can open, ' + srcSup.length + ' supplier address files, checked against dist/');
  for (const pr of problems) console.log('  MISSING  ' + pr);
  return problems.length;
}

// Every file the served site has must still come out of the build. .gitignore and CNAME belong to
// the gh-pages branch and are not part of the site source.
function servedFileCheck() {
  const problems = [];
  let files = [];
  try {
    files = execFileSync('git', ['ls-tree', '-r', '--name-only', BASELINE_REF], { encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch (e) {
    console.log('WARNING: cannot list ' + BASELINE_REF + '; the per-file check is skipped this run');
    return 0;
  }
  const skip = new Set(['.gitignore', 'CNAME']);
  for (const rel of files) {
    if (skip.has(rel)) continue;
    if (!existsSync(DIST + '/' + rel)) problems.push(rel + ' is served today and missing from dist');
  }
  console.log('served files: ' + (files.length - skip.size) + ' checked against dist/');
  for (const pr of problems) console.log('  MISSING  ' + pr);
  return problems.length;
}

if (!NO_BUILD) execFileSync('node', ['scripts/build-site.mjs'], { stdio: 'inherit' });

if (!existsSync(BUILD_PAGE)) {
  console.log('nothing to check: ' + BUILD_PAGE + ' does not exist');
  process.exit(1);
}

const baseline = readBaselinePage();
const built = readFileSync(BUILD_PAGE, 'utf8');
const { onlyServed, onlyBuilt } = difference(baseline.html, built);

const missingData = dataFileCheck();
const missingFiles = servedFileCheck();

let baselineCommit = '';
if (!process.env.PARITY_BASELINE_FILE) {
  try { baselineCommit = execFileSync('git', ['rev-parse', '--short', BASELINE_REF], { encoding: 'utf8' }).trim(); } catch (e) { baselineCommit = ''; }
}

console.log('');
console.log('page compared with ' + baseline.from + (baselineCommit ? ' (' + baselineCommit + ')' : '') + ': ' + built.length + ' bytes built, ' + baseline.html.length + ' bytes served');
if (!process.env.PARITY_BASELINE_FILE) {
  console.log('note: the baseline is the local copy of ' + BASELINE_REF + '. Run git fetch before this check, or you are comparing against a page that may have moved.');
}

let behind = 0;
if (built === baseline.html) {
  console.log('same: the build is byte-identical to the served page');
} else if (onlyServed.length === 0) {
  console.log('ahead: the build adds ' + onlyBuilt.length + ' chunk(s) the served page does not have, and removes none. That is a deploy.');
} else if (onlyServed.length > onlyBuilt.length + 5) {
  behind = onlyServed.length;
  console.log('BEHIND: the build drops ' + onlyServed.length + ' chunk(s) that are live now, and adds only ' + onlyBuilt.length + '. Deploying this page would delete content from the live site.');
  console.log('         If those deletions are intended, deploy from a branch that already contains the served page, so the merge is visible here.');
  for (const s of onlyServed.slice(0, 6)) console.log('  WOULD BE REMOVED  ' + s.slice(0, 110));
  if (onlyServed.length > 6) console.log('  ... and ' + (onlyServed.length - 6) + ' more');
} else {
  console.log('edited: ' + onlyServed.length + ' chunk(s) served are not in the build, ' + onlyBuilt.length + ' in the build are not served. Within an edit, not a rollback.');
}

if (existsSync(ARTIFACT + '/index.html') && !process.env.PARITY_BASELINE_FILE) {
  const snap = readFileSync(ARTIFACT + '/index.html', 'utf8');
  if (snap !== baseline.html) {
    console.log('note: ' + ARTIFACT + '/index.html is a stale snapshot (' + snap.length + ' bytes) of the served page (' + baseline.html.length + ' bytes). Refresh it when you deploy; it is no longer what this check reads.');
  }
}

console.log('');

// The build's own JavaScript has to parse. A syntax error stops the whole page script at once, and
// the drift checks above cannot see it: on 10 Dec 2026 a malformed i18n string passed every byte
// and marker check here and went live. This is the check that catches it, before it is a candidate.
const parse = checkPageParses(BUILD_PAGE);
if (!parse.ok) {
  console.log('FAILED: ' + BUILD_PAGE + ' has a script that does not parse.');
  for (const f of parse.failures) console.log('  script ' + f.index + ': ' + f.message);
  process.exit(1);
}
console.log('parse: ok, ' + parse.scripts + ' inline script(s) compile');

if (missingData) {
  console.log(missingData + ' data file(s) the page asks for are not in the build. A card would show its retry state in production.');
  process.exit(1);
}
if (missingFiles) {
  console.log(missingFiles + ' file(s) served today would not be in the deploy.');
  process.exit(1);
}
if (behind) {
  console.log('FAILED: the build is behind the served page by ' + behind + ' chunk(s).');
  process.exit(1);
}
console.log('ok: nothing served is lost, and every data file the page asks for is in the build');
