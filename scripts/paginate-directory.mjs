/* AUD-13 (27 Dec 2026): the home page carried the whole company directory as 1,002 rendered cards, about
   30,000 of the document's 36,000 DOM nodes. This pass keeps the crawl path exactly as it is - every company
   stays in the served HTML as a plain link, and the sitemap is untouched - while the cards themselves leave
   the document.
   build-site.mjs runs it with --write after the cards have been rendered from the records, so the served
   page always matches this script. Run it by hand without --write to see the numbers for the current build.
   Usage: node scripts/paginate-directory.mjs [--write]

   30 Dec 2026, the Companies page rebuild: that page now draws its own cards in the browser - his layout,
   15 to a page, with the country, type and specialty panels beside them - so the cards are no longer kept
   in the document at all. They are rendered from the records by render-cards first, and this pass reads
   those rendered cards into dist/data/companies-30dec.json and takes them out of the page. The data is
   therefore still the records' own: a record change reaches the card on the next build, exactly as before.
   The 1,001 plain links stay inline, which is what the crawler and the sitemap need. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const root = new URL('../', import.meta.url).pathname;
const FILE = root + 'dist/index.html';
const write = process.argv.includes('--write');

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
/* the block that holds them, so the page can lose the wrapper too */
const blockStart = html.lastIndexOf('<div class="cogrid">', open);
const blockEnd = html.indexOf('</div>', cardsEnd - endMark.length) + '</div>'.length;

const attr = (c, name) => (new RegExp(name + '="([^"]*)"').exec(c) || [])[1] || '';
const text = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
function span(block, cls) {
  const m = new RegExp('class="' + cls + '[^"]*">([\\s\\S]*?)</span>').exec(block);
  return m ? text(m[1]) : '';
}
const lastSeg = (s) => {
  const parts = String(s || '').split(/[،,]/).map((x) => x.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
};

function parseCard(c) {
  const slug = attr(c, 'data-slug');
  const nameAr = span(c, 'nm t-ar') || attr(c, 'data-coname');
  const nameEn = span(c, 'nm t-en') || nameAr;
  const iniM = /<div class="ph"><span class="ini">([^<]*)<\/span>/.exec(c);
  const logoM = /class="lt[^"]*"><span class="ini">[^<]*<\/span><img src="([^"]+)"/.exec(c);
  const flag = /flags\/([a-z]{2})\.svg/.exec(c);
  const locM = /class="loc">[\s\S]*?class="t-ar">([^<]*)<\/span><span class="t-en">([^<]*)<\/span>/.exec(c);
  const role = attr(c, 'data-role');
  const roleM = /class="chip role"[^>]*><span class="t-ar">([^<]*)<\/span><span class="t-en">([^<]*)<\/span>/.exec(c);
  const descArM = /<p class="t-ar" dir="rtl">([\s\S]*?)<\/p>/.exec(c);
  const descEnM = /<p class="t-en" dir="auto">([\s\S]*?)<\/p>/.exec(c);
  return {
    s: slug,
    a: nameAr,
    e: nameEn,
    i: iniM ? iniM[1] : nameEn.slice(0, 2).toUpperCase(),
    lg: logoM ? logoM[1].replace(/^\//, '') : '',
    cc: flag ? flag[1] : '',
    car: locM ? text(locM[1]) : '',
    cen: locM ? text(locM[2]) : '',
    rk: role,
    rar: roleM ? text(roleM[1]) : role,
    ren: roleM ? text(roleM[2]) : role,
    sec: text(attr(c, 'data-sector')),
    dar: descArM ? text(descArM[1]) : '',
    den: descEnM ? text(descEnM[1]) : '',
    u: attr(c, 'data-cosite'),
  };
}

const SPEC = [
  ['api', /active pharmaceutical ingredient|\bapi\b|apis/],
  ['supplement', /supplement|nutraceutical|dietary|health food/],
  ['veterinary', /veterinary|animal health/],
  ['packaging', /packag|capsule shell|blister|label|printing/],
  ['equipment', /equipment|machine|instrument/],
];
function specialty(sector) {
  const s = String(sector || '').toLowerCase();
  for (const [k, re] of SPEC) if (re.test(s)) return k;
  return 'drug';
}
function kind(role, sector) {
  const s = String(sector || '').toLowerCase();
  if (role === 'equipment brand') return /quality|\bqc\b|lab|inspection|analytical/.test(s) ? 'qc-equipment' : 'production-equipment';
  if (role === 'manufacturer') return /supplement|nutraceutical|dietary|health food/.test(s) ? 'supplement' : 'drug';
  if (role === 'API supplier') return 'API supplier';
  if (role === 'API manufacturer') return 'API manufacturer';
  return '';
}

const rows = cards.map((c) => {
  const r = parseCard(c);
  return { s: r.s, a: r.a, e: r.e, i: r.i, lg: r.lg, cc: r.cc, k: kind(r.rk, r.sec), sp: specialty(r.sec), rk: r.rk, d: r.dar, de: r.den, u: r.u, car: r.car, cen: r.cen };
});

/* the country names the panel prints: the shortest form the cards use for that code, so "القاهرة, مصر"
   and "مدينة بدر, مصر" both become "مصر" */
const count = (key) => {
  const m = {};
  for (const r of rows) {
    const v = lastSeg(r[key]);
    if (v) m[v] = (m[v] || 0) + 1;
  }
  return m;
};
const cn_ar = {}, cn_en = {};
const arCount = {}, enCount = {};
for (const r of rows) {
  if (!r.cc) continue;
  const a = lastSeg(r.car), e = lastSeg(r.cen);
  if (a) { arCount[r.cc] = arCount[r.cc] || {}; arCount[r.cc][a] = (arCount[r.cc][a] || 0) + 1; }
  if (e) { enCount[r.cc] = enCount[r.cc] || {}; enCount[r.cc][e] = (enCount[r.cc][e] || 0) + 1; }
}
const top = (o) => Object.entries(o).sort((x, y) => y[1] - x[1])[0][0];
for (const cc of Object.keys(arCount)) cn_ar[cc] = top(arCount[cc]);
for (const cc of Object.keys(enCount)) cn_en[cc] = top(enCount[cc]);

const clean = rows.map(({ car, cen, ...rest }) => rest);
const data = JSON.stringify({ cn_ar, cn_en, rows: clean });

/* the crawl path: one plain link per company, in the served HTML */
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const links = rows.map((r) => `<li><a href="/co/${r.s}.html">${esc(r.e || r.a)}</a></li>`).join('');
const block = `<ul id="co-all-links" class="co-all-links" hidden>${links}</ul>`;

console.log('directory records:', rows.length);
console.log('static links kept:', (links.match(/<a href=/g) || []).length);
console.log('data block KB:', Math.round(data.length / 1024), 'card markup removed KB:', Math.round((cardsEnd - open) / 1024));
if (write) {
  const out = html.slice(0, blockStart) + block + html.slice(blockEnd);
  mkdirSync(root + 'dist/data', { recursive: true });
  writeFileSync(root + 'dist/data/companies-30dec.json', data);
  writeFileSync(FILE, out);
  const total = (out.match(/href="\/co\/[a-z0-9-]+\.html"/g) || []).length;
  console.log('written. company hrefs in the file now:', total);
}
