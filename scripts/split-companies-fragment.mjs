// 29 Dec 2026, Phase Eight: split the companies view out of the built homepage.
// Runs after the build: finds <section id="companies" data-view="companies"> ... </section> in
// dist/index.html, writes its inner markup to dist/fragments/companies.html, and leaves the section
// empty in the page. The page stamps it on first visit (pmStampView in site/index.html).
// Deterministic: same input, same output; it only moves bytes, it never rewrites them.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

const PAGE = 'dist/index.html';
const OUT = 'dist/fragments/companies.html';
const OPEN = '<section id="companies" data-view="companies">';

const html = readFileSync(PAGE, 'utf8');
const start = html.indexOf(OPEN);
if (start < 0) throw new Error('split-companies: companies section not found');
// A second run on an already-split page is a no-op, so `--stage split` can be repeated safely.
if (!/id="co-static"/.test(html)) {
  console.log('split-companies: already split, nothing to do');
  process.exit(0);
}
const closeAt = html.indexOf('</section>', start + OPEN.length);
if (closeAt < 0) throw new Error('split-companies: no closing section for companies');

const inner = html.slice(start + OPEN.length, closeAt);
if (!/id="co-static"/.test(inner)) throw new Error('split-companies: section does not hold the companies markup');
if (inner.length < 100000) throw new Error('split-companies: section looks too small to be the companies view (' + inner.length + ' bytes)');

if (!existsSync('dist/fragments')) mkdirSync('dist/fragments', { recursive: true });
writeFileSync(OUT, inner);

const out = html.slice(0, start + OPEN.length) + html.slice(closeAt);
writeFileSync(PAGE, out);

console.log('split-companies: fragment ' + inner.length + ' bytes, page ' + html.length + ' -> ' + out.length);
