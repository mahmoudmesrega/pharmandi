/* AUD-13 (27 Dec 2026): the home page carried the whole company directory as 1,002 rendered cards, about
   30,000 of the document's 36,000 DOM nodes. This pass keeps the crawl path exactly as it is - every company
   stays in the served HTML as a plain link, and the sitemap is untouched - while the cards themselves are
   rendered for the visible page only and the rest are written to dist/data/co-cards.json, fetched on first
   need by the page's own search and "show more" control.
   build-site.mjs runs it with --write after the company pages are built, so the served page always matches
   this script. Run it by hand without --write to see the numbers for the current build.
   Usage: node scripts/paginate-directory.mjs [--write] [--page 36] */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const root = new URL('../', import.meta.url).pathname;
const FILE = root + 'dist/index.html';
const write = process.argv.includes('--write');
const pageArg = process.argv.indexOf('--page');
const PAGE = pageArg > -1 ? Number(process.argv[pageArg + 1]) : 36;

const html = readFileSync(FILE, 'utf8');
const CARD = '<article class="cocard"';
const open = html.indexOf(CARD);
if (open < 0) throw new Error('no cards found in ' + FILE);
const endMark = '</article>';
const cards = [];
let i = open;
while (true) {
  if (html.slice(i, i + CARD.length) !== CARD) break;
  const close = html.indexOf(endMark, i);
  if (close < 0) throw new Error('unterminated card at ' + i);
  cards.push(html.slice(i, close + endMark.length));
  i = close + endMark.length;
  while (html[i] === '\n' || html[i] === ' ') i++;
}
const cardsEnd = i;
const slugOf = (c) => (/data-slug="([^"]*)"/.exec(c) || [])[1] || '';
const nameOf = (c) => (/data-coname="([^"]*)"/.exec(c) || [])[1] || slugOf(c);
const hrefOf = (c) => (/<h3><a href="([^"]+)"/.exec(c) || [])[1] || '';

const visible = cards.slice(0, PAGE);
const rest = cards.slice(PAGE);
/* NEW-09 (27 Dec 2026): the name is read from the card's own data-coname attribute, which is already
   HTML-escaped, so escaping it again produced "&amp;amp;" in the anchor text - the text a crawler reads and a
   no-JavaScript visitor sees. It goes in as it is. */
const links = cards.map((c) => `<li><a href="${hrefOf(c)}">${nameOf(c)}</a></li>`).join('');
const data = JSON.stringify(rest);
/* 27 Dec 2026: the card markup is NOT embedded in the page. It is written as a static asset and fetched the
   first time the page needs it - first search, first "show more" - so the document itself shrinks instead of
   carrying the same bytes under a different tag. The 1,002 links stay inline, which is what the crawler and
   the sitemap need. */
const block = visible.join('\n')
  + `\n<ul id="co-all-links" class="co-all-links" hidden>${links}</ul>`
  + `\n<button type="button" class="btn" id="co-more"><span class="t-ar">اعرض المزيد من الشركات</span><span class="t-en">Show more companies</span></button>`;

console.log('cards:', cards.length, 'visible:', visible.length, 'as data:', rest.length);
console.log('static links kept:', (links.match(/<a href=/g) || []).length);
console.log('data block KB:', Math.round(data.length / 1024), 'removed markup KB:', Math.round(cards.slice(PAGE).join('').length / 1024));
if (write) {
  const out = html.slice(0, open) + block + html.slice(cardsEnd);
  mkdirSync(root + 'dist/data', { recursive: true });
  writeFileSync(root + 'dist/data/co-cards.json', data);
  writeFileSync(FILE, out);
  const total = (out.match(/href="\/co\/[a-z0-9-]+\.html"/g) || []).length;
  console.log('written. company hrefs in the file now:', total);
}
