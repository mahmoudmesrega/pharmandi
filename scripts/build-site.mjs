import { createHash } from 'node:crypto';
// Builds dist/ from site/ (the static Pharmandi page). The news feed was removed with the
// News page, so this is a plain copy plus the CNAME for GitHub Pages, and one pass that minifies
// the inline scripts in the built page.
//
// PH-P3 (12 Dec 2026): site/index.html keeps its comments and its formatting, because it is the
// file people read and review. What ships is the same code with the inline scripts minified:
// 820,159 -> 711,296 bytes raw, 245,636 -> 215,137 gzipped, so every visitor downloads 30 KB less.
// Only the built copy is touched, so a change can never be made in dist/ and lost.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { minify } from 'terser';
import { checkDirectoryIntegrity } from './lib/index-integrity.mjs';
import { readCopyManifest } from './lib/read-copy-manifest.mjs';
import { buildCompanyPages } from './build-company-pages.mjs';
import { renderCards, ROLE_AR, primaryRole } from './render-cards.mjs';
import { buildSitemap } from './build-sitemap.mjs';
/* 27 Dec 2026, his brief: a claim must work for a company that exists in the data, not only for the ones
   whose card happens to be in the directory. The records are the source of truth for every company, so
   the build publishes the slug-to-name index the claim page reads when the page carries no card. */
import { readdirSync as pmReaddir, readFileSync as pmRead } from 'node:fs';
function writeCompanyIndex(root) {
  const dir = root + 'company-pages/records';
  const rows = [];
  const dashboards = {};
  for (const f of pmReaddir(dir)) {
    if (!f.endsWith('.json')) continue;
    try {
      const r = JSON.parse(pmRead(dir + '/' + f, 'utf8'));
      const slug = String(r.slug || f.replace(/\.json$/, '')).trim();
      const name = String(r.name_en || r.name_ar || '').trim();
      /* 27 Dec 2026: a record with page:false has no company page, so it must not be claimable -
         the claim would be approved for a company whose badge points at a 404. append-cards already
         skips these; the index did not, which is how one extra name got in. */
      if (r.page === false) continue;
      /* 1 Jan 2027, the owner's word on the first-screen panel: the grey line after a name was the
         slug, which says nothing to a reader. It now carries the country and the role the record
         already holds, in the same five role words the cards and company pages print. */
      if (slug && name) {
        const role = primaryRole(r.roles);
        rows.push({ s: slug, n: name, d: String(r.website || r.site || '').trim(),
          ce: String(r.country_en || '').trim(), ca: String(r.country_ar || '').trim(),
          r: role, ra: role ? String(ROLE_AR[role] || '') : '' });
      }
      /* 28 Dec 2026, the dashboard's data-loss bug: the dashboard read only companyProfiles, which is empty
         for every company that has never saved from it, so it opened with every field blank over a record
         full of content - and a save from that form wrote the blanks over fields the company never saw.
         The build now publishes the record's own page fields next to the page, so the dashboard can open
         with what the company actually has and save only what the person changed. */
      if (slug && r.page !== false) {
        const c = r.contact || {};
        const one = (a, b) => [String(a || '').trim(), String(b || '').trim()].filter(Boolean).join(', ');
        dashboards[slug] = {
          nameAr: String(r.name_ar || '').trim(),
          nameEn: String(r.name_en || '').trim(),
          oneLineAr: String(r.one_line_ar || '').trim(),
          oneLineEn: String(r.one_line_en || '').trim(),
          addressAr: String(c.address_ar || '').trim(),
          addressEn: String(c.address_en || '').trim(),
          site: String(c.site || '').trim(),
          phone: Array.isArray(c.phone) ? c.phone.filter(Boolean) : [],
          email: Array.isArray(c.email) ? c.email.filter(Boolean) : [],
          founded: String(r.founded || '').trim(),
          logo: String(r.logo || '').trim(),
          claimed: r.claimed === true,
          badge: String(r.badge || '').trim(),
          city: one(r.city_ar, r.city_en),
        };
      }
    } catch (e) { /* a broken record must not stop the build */ }
  }
  rows.sort((a, b) => a.s.localeCompare(b.s));
  mkdirSync(root + 'dist/data', { recursive: true });
  writeFileSync(root + 'dist/data/companies-index.json', JSON.stringify(rows));
  const coDir = root + 'dist/data/co';
  mkdirSync(coDir, { recursive: true });
  for (const slug of Object.keys(dashboards)) writeFileSync(coDir + '/' + slug + '.json', JSON.stringify(dashboards[slug]));
  return rows.length;
}

const root = new URL('../', import.meta.url).pathname;

/* 28 Dec 2026: the build is split into named stages. Without arguments it runs every stage from a clean
   dist/, exactly as before. With --stage cards,pages,paginate,sitemap,index it runs only those, into the
   dist/ that is already there, so the whole build fits inside a short command window and a slow stage can
   be measured instead of guessed at. Every stage prints its own wall time, and the run ends with the table. */
const STAGES = ['copy', 'cards', 'minify', 'pages', 'paginate', 'guard', 'sitemap', 'index'];
const argv = process.argv.slice(2);
const sIdx = argv.indexOf('--stage');
let selected = STAGES;
if (sIdx !== -1) {
  const list = (argv[sIdx + 1] || '').split(',').map((s) => s.trim()).filter(Boolean);
  const unknown = list.filter((s) => !STAGES.includes(s));
  if (unknown.length) {
    console.error('unknown stage(s): ' + unknown.join(', ') + ' - known: ' + STAGES.join(', '));
    process.exit(2);
  }
  if (!list.length) {
    console.error('--stage needs a comma-separated list - known: ' + STAGES.join(', '));
    process.exit(2);
  }
  selected = STAGES.filter((s) => list.includes(s));
}
const run = (name) => selected.includes(name);
const timings = [];
const stage = async (name, fn) => {
  if (!run(name)) return undefined;
  const t0 = process.hrtime.bigint();
  const out = await fn();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  timings.push({ name, ms });
  /* printed as each stage ends, so a run that is killed still says where it had got to and what it cost */
  console.log('stage ' + name + ': ' + ms.toFixed(0) + ' ms');
  return out;
};

/* 28 Dec 2026: the copy stage was the whole cost of the build on a slow filesystem - deleting the previous
   dist/ took 34 s on a 2,000-file tree and 100 s once it held the 1,002 company pages, against 5 s to copy
   site/ itself. So the default is now incremental: copy over the dist/ that is there, leave unchanged files
   alone (same size and mtime, both preserved on copy), and prune only files this stage copied last time and
   that no longer exist in site/. Generated trees (co/, data/, js/, sitemap) are never touched by the prune,
   because they are not in the manifest. --clean keeps the old behaviour for CI: build from nothing. */
const MANIFEST = root + '.build-copy-manifest.json';
function walkFiles(dir, base) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? base + '/' + e.name : e.name;
    if (e.isDirectory()) out.push(...walkFiles(dir + '/' + e.name, rel));
    else out.push(rel);
  }
  return out;
}
await stage('copy', () => {
  const clean = argv.includes('--clean') || !existsSync(root + 'dist/index.html');
  const files = walkFiles(root + 'site', '');
  if (clean) {
    rmSync(root + 'dist', { recursive: true, force: true });
    mkdirSync(root + 'dist');
  }
  let copied = 0;
  let kept = 0;
  for (const rel of files) {
    const src = root + 'site/' + rel;
    const dst = root + 'dist/' + rel;
    if (!clean && existsSync(dst)) {
      const a = statSync(src);
      const b = statSync(dst);
      if (a.size === b.size && Math.abs(a.mtimeMs - b.mtimeMs) < 2000) { kept++; continue; }
    }
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(src, dst, { preserveTimestamps: true });
    copied++;
  }
  let pruned = 0;
  const prev = readCopyManifest(MANIFEST);
  const now = new Set(files);
  for (const rel of prev) {
    if (now.has(rel)) continue;
    rmSync(root + 'dist/' + rel, { force: true });
    pruned++;
  }
  writeFileSync(MANIFEST, JSON.stringify(files));
  /* 26 Dec 2026, his decision: the working preview page does not ship. The source file stays where it is
     in site/, and only the built copy is dropped, so nothing of his is deleted - the deployed tree simply
     does not carry it. Checked before removing: no page, script or build step links to it. */
  rmSync(root + 'dist/preview.html', { force: true });
  rmSync(root + 'dist/preview', { recursive: true, force: true });
  cpSync(root + 'public/CNAME', root + 'dist/CNAME');
  console.log('copy: ' + (clean ? 'clean' : 'incremental') + ', ' + copied + ' copied, ' + kept + ' unchanged, ' + pruned + ' pruned');
});

if (run('cards') && !existsSync(root + 'dist/index.html')) {
  console.error('dist/index.html is not there - run the copy stage first, or run the build without --stage');
  process.exit(2);
}

// 17 Dec 2026: the directory cards are rendered from the records here, before minification.
await stage('cards', () => {
  const cardStats = renderCards(root);
  console.log('directory cards rendered from the records: ' + cardStats.touched + (cardStats.missing.length ? ', no record for: ' + cardStats.missing.join(', ') : ''));
});

await stage('minify', async () => {
  mkdirSync(root + 'dist/js', { recursive: true });
  const pagePath = root + 'dist/index.html';
  const source = readFileSync(pagePath, 'utf8');
  const parts = [];
  let pos = 0;
  let minified = 0;
  const inline = /<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = inline.exec(source)) !== null) {
    const body = m[2];
    if (body.trim().length < 400) continue;
    // 18 Dec 2026, finding F: a script marked data-keep stays inline. The load-failure guard has to run
    // before the deferred files, and it cannot do that from a deferred file of its own.
    if (/data-keep/.test(m[1] || '')) continue;
    // never minify a data block: JSON-LD is not JavaScript
    if (/type\s*=\s*["']?application\/(ld\+json|json)/i.test(m[1] || '')) continue;
    const out = await minify(body, { compress: true, mangle: true, format: { ascii_only: false } });
    if (!out.code) throw new Error('terser returned nothing for an inline script at ' + m.index);
    // 18 Dec 2026: the scripts leave the document. Inline they made the page 1.18 MB, so the browser
    // could not paint the directory until it had parsed and executed all of them. Each block becomes
    // its own file under js/, loaded with defer, which keeps document order and lets the markup paint
    // first. A module keeps its type, which is deferred anyway.
    const file = 'js/p' + (minified + 1) + '.js';
    const isModule = /type\s*=\s*["']?module/i.test(m[1] || '');
    writeFileSync(root + 'dist/' + file, out.code);
    parts.push(source.slice(pos, m.index));
    /* 19 Dec 2026: GitHub Pages serves js/ with cache-control max-age=14400, so a fixed URL kept the old
       script alive at the CDN for four hours after a deploy - the page was new and its behaviour was not.
       The address now carries a hash of the file's own bytes, so a changed script is a different URL and
       a visitor cannot be served yesterday's code under today's page. */
    const v = createHash('sha256').update(out.code).digest('hex').slice(0, 10);
    parts.push('<script' + (isModule ? ' type="module"' : '') + ' src="/' + file + '?v=' + v + '"' + (isModule ? '' : ' defer') + '></script>');
    pos = m.index + m[0].length;
    minified++;
  }
  parts.push(source.slice(pos));
  const built = parts.join('');
  writeFileSync(pagePath, built);

  const gz = (s) => gzipSync(Buffer.from(s, 'utf8'), { level: 9 }).length;
  console.log('built dist/ from site/');
  console.log('minified ' + minified + ' inline script(s): ' + source.length + ' -> ' + built.length +
    ' bytes raw, ' + gz(source) + ' -> ' + gz(built) + ' gzipped');
});

// 16 Dec 2026: one company page per record, from the same records the cards use, written into dist/co.
let builtPages;
await stage('pages', async () => {
  builtPages = await buildCompanyPages(root, root + 'dist/co');
  /* AUD-04: name every country whose flag asset is missing, so a broken flag is a build message, not a 404
     a visitor finds. It does not fail the build - the page is correct without the flag - but it is never quiet. */
  if (builtPages.missingFlags && builtPages.missingFlags.length) console.warn('WARNING flags: no asset for ' + builtPages.missingFlags.join(', ') + ' - those pages carry no flag');
});

/* AUD-13 (27 Dec 2026): the directory's cards beyond the first page move out of the document into
   dist/data/co-cards.json, fetched on first need. Every company stays in the served HTML as a plain link,
   so the crawl path and the sitemap do not depend on the fetch. */
await stage('paginate', () => {
  execFileSync('node', [root + 'scripts/paginate-directory.mjs', '--write'], { stdio: 'inherit' });
});

/* 18 Dec 2026, finding PH-84: one directory card linked to a page that was never built, so a visitor
   who clicked it landed on a 404. A record can legitimately have no page - that is what page:false
   means - but then its card must not exist either. The build refuses to ship the mismatch rather
   than leave the card pointing at nothing. */
await stage('guard', () => {
  /* 27 Dec 2026, AUD-07: the counts printed here are the ones the check measured. The old line wrote
     "0 cards without a page" into the message as a string, so a build that had refused nothing looked
     the same as one that had checked nothing. The check itself lives in scripts/lib/index-integrity.mjs so a
     test can fire it without building the site. */
  const page = readFileSync(root + 'dist/index.html', 'utf8');
  /* The guard can run on its own against a dist/ the pages stage already wrote, so when that stage did not
     run in this process the page list comes from dist/co itself. */
  const pageSlugs = builtPages
    ? builtPages.report.map((r) => r.slug)
    : readdirSync(root + 'dist/co').filter((f) => f.endsWith('.html')).map((f) => f.replace(/\.html$/, ''));
  /* PM_ORPHAN_TEST: a test-only hook. With it set the build deletes one built page before the guard runs,
     which is how the refusal is proved end to end. It cannot fire in a normal build. */
  if (process.env.PM_ORPHAN_TEST) {
    const victim = pageSlugs[0];
    if (victim) rmSync(root + 'dist/co/' + victim + '.html', { force: true });
  }
  const check = checkDirectoryIntegrity({
    html: page,
    pageExists: (slug) => existsSync(root + 'dist/co/' + slug + '.html'),
    pages: pageSlugs,
  });
  console.log('directory cards: ' + check.cards + ' cards, ' + check.pages + ' pages, ' + check.missing +
    ' cards without a page' +
    (check.linked ? ', ' + check.linked + ' linked from the directory list' : '') +
    (check.orphans.length ? ', ' + check.orphans.length + ' page(s) with no card and no link: ' + check.orphans.join(', ') : ''));
});

// 18 Dec 2026: the sitemap is written from what the build just produced, so it lists the real pages.
await stage('sitemap', () => {
  const sm = buildSitemap(root + 'dist');
  console.log('sitemap: ' + sm.urls + ' addresses, ' + sm.companyPages + ' company pages');
});
await stage('index', () => {
  console.log('company index: ' + writeCompanyIndex(root) + ' names');
});

const total = timings.reduce((a, t) => a + t.ms, 0);
console.log('stage timings (ms): ' + timings.map((t) => t.name + ' ' + t.ms.toFixed(0)).join(', ') + ', total ' + total.toFixed(0));
