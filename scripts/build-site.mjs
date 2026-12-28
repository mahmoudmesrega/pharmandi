import { createHash } from 'node:crypto';
// Builds dist/ from site/ (the static Pharmandi page). The news feed was removed with the
// News page, so this is a plain copy plus the CNAME for GitHub Pages, and one pass that minifies
// the inline scripts in the built page.
//
// PH-P3 (12 Dec 2026): site/index.html keeps its comments and its formatting, because it is the
// file people read and review. What ships is the same code with the inline scripts minified:
// 820,159 -> 711,296 bytes raw, 245,636 -> 215,137 gzipped, so every visitor downloads 30 KB less.
// Only the built copy is touched, so a change can never be made in dist/ and lost.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { minify } from 'terser';
import { buildCompanyPages } from './build-company-pages.mjs';
import { renderCards } from './render-cards.mjs';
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
      if (slug && name) rows.push({ s: slug, n: name, d: String(r.website || r.site || '').trim() });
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
rmSync(root + 'dist', { recursive: true, force: true });
mkdirSync(root + 'dist');
cpSync(root + 'site', root + 'dist', { recursive: true });
/* 26 Dec 2026, his decision: the working preview page does not ship. The source file stays where it is
   in site/, and only the built copy is dropped, so nothing of his is deleted - the deployed tree simply
   does not carry it. Checked before removing: no page, script or build step links to it. */
rmSync(root + 'dist/preview.html', { force: true });
rmSync(root + 'dist/preview', { recursive: true, force: true });
cpSync(root + 'public/CNAME', root + 'dist/CNAME');

// 17 Dec 2026: the directory cards are rendered from the records here, before minification.
const cardStats = renderCards(root);
console.log('directory cards rendered from the records: ' + cardStats.touched + (cardStats.missing.length ? ', no record for: ' + cardStats.missing.join(', ') : ''));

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

// 16 Dec 2026: one company page per record, from the same records the cards use, written into dist/co.
const builtPages = await buildCompanyPages(root, root + 'dist/co');

/* 18 Dec 2026, finding PH-84: one directory card linked to a page that was never built, so a visitor
   who clicked it landed on a 404. A record can legitimately have no page - that is what page:false
   means - but then its card must not exist either. The build refuses to ship the mismatch rather
   than leave the card pointing at nothing. */
{
  const page = readFileSync(root + 'dist/index.html', 'utf8');
  const slugs = [...page.matchAll(/<article class="cocard"[^>]*data-slug="([^"]+)"/g)].map((m) => m[1]);
  const missing = slugs.filter((slug) => !existsSync(root + 'dist/co/' + slug + '.html'));
  if (missing.length) throw new Error('directory cards with no page behind them: ' + missing.join(', '));
  const orphans = builtPages.report.map((r) => r.slug).filter((slug) => !slugs.includes(slug));
  console.log('directory cards: ' + slugs.length + ' cards, ' + builtPages.report.length + ' pages, 0 cards without a page' +
    (orphans.length ? ', ' + orphans.length + ' page(s) with no card: ' + orphans.join(', ') : ''));
}

// 18 Dec 2026: the sitemap is written from what the build just produced, so it lists the real pages.
const sm = buildSitemap(root + 'dist');
console.log('sitemap: ' + sm.urls + ' addresses, ' + sm.companyPages + ' company pages');
console.log('company index: ' + writeCompanyIndex(root) + ' names');
