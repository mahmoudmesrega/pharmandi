// Builds dist/ from site/ (the static Pharmandi page). The news feed was removed with the
// News page, so this is a plain copy plus the CNAME for GitHub Pages, and one pass that minifies
// the inline scripts in the built page.
//
// PH-P3 (12 Dec 2026): site/index.html keeps its comments and its formatting, because it is the
// file people read and review. What ships is the same code with the inline scripts minified:
// 820,159 -> 711,296 bytes raw, 245,636 -> 215,137 gzipped, so every visitor downloads 30 KB less.
// Only the built copy is touched, so a change can never be made in dist/ and lost.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { minify } from 'terser';
import { buildCompanyPages } from './build-company-pages.mjs';
import { renderCards } from './render-cards.mjs';
import { buildSitemap } from './build-sitemap.mjs';

const root = new URL('../', import.meta.url).pathname;
rmSync(root + 'dist', { recursive: true, force: true });
mkdirSync(root + 'dist');
cpSync(root + 'site', root + 'dist', { recursive: true });
cpSync(root + 'public/CNAME', root + 'dist/CNAME');

// 17 Dec 2026: the directory cards are rendered from the records here, before minification.
const cardStats = renderCards(root);
console.log('directory cards rendered from the records: ' + cardStats.touched + (cardStats.missing.length ? ', no record for: ' + cardStats.missing.join(', ') : ''));

mkdirSync(root + 'dist/js', { recursive: true });
const pagePath = root + 'dist/index.html';
const source = readFileSync(pagePath, 'utf8');
const parts = [];
const scriptFiles = [];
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
  /* 18 Dec 2026: the file name carries a hash of its own bytes, so a page can never pair with a
     JavaScript file it was not built against. GitHub Pages serves js/*.js with max-age 14400 under a
     name that never changed, so a returning visitor could hold new HTML and four-hour-old scripts -
     and since the split boundaries move when the page changes, "old scripts" can mean the wrong code
     in the wrong file. With the hash in the name the page fetches exactly what it was built with, and
     the deploy keeps the previous generation's files so a page still in a visitor's cache keeps
     working. The build refuses to emit an unhashed name below. */
  const hash = createHash('sha256').update(out.code).digest('hex').slice(0, 8);
  const file = 'js/p' + (minified + 1) + '.' + hash + '.js';
  const isModule = /type\s*=\s*["']?module/i.test(m[1] || '');
  writeFileSync(root + 'dist/' + file, out.code);
  scriptFiles.push(file);
  parts.push(source.slice(pos, m.index));
  parts.push('<script' + (isModule ? ' type="module"' : '') + ' src="/' + file + '"' + (isModule ? '' : ' defer') + '></script>');
  pos = m.index + m[0].length;
  minified++;
}
parts.push(source.slice(pos));
const built = parts.join('');
writeFileSync(pagePath, built);

/* 18 Dec 2026: a script tag without a content hash is the fault this build change exists to remove,
   so the build refuses to write one rather than trusting the code above to stay correct. */
{
  const unhashed = [...built.matchAll(/src="\/js\/(p[0-9]+)\.js"/g)].map((x) => x[1]);
  if (unhashed.length) throw new Error('script tags with no content hash in their name: ' + unhashed.join(', '));
  const missing = scriptFiles.filter((f) => !existsSync(root + 'dist/' + f));
  if (missing.length) throw new Error('script files referenced but not written: ' + missing.join(', '));
}

const gz = (s) => gzipSync(Buffer.from(s, 'utf8'), { level: 9 }).length;
console.log('built dist/ from site/');
console.log('script files: ' + scriptFiles.join(', '));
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
