// 26 Dec 2026: the grid in site/index.html carries one card per company, written by hand as the
// directory grew. Records that arrived later (the 394 API suppliers and Quality equipment brands) got
// pages from the build but no card, so they never appeared in Companies: the build fills the fields of
// a card that exists, it does not create one.
//
// This appends a card for every record that has no card yet, using the shape of an existing card. The
// build's own card pass then fills the name, the description, the place, the role chip and the logo
// from the record, so the skeleton only has to be structurally right. Existing cards are never
// rewritten: a record that already has a card is skipped, whatever its markup looks like.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../', import.meta.url).pathname;
const pagePath = join(root, 'site', 'index.html');
const recDir = join(root, 'company-pages', 'records');
const flagDir = join(root, 'site', 'flags');

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* 29 Dec 2026: the same rule the page uses (coInitials in site/index.html). The two letters came from
   the first two words, so "AL-Kindi Pharmaceutical Industries" read AP, the P coming from a word that
   says nothing about which company it is. Industry words no longer count, and an Al-/El-/ال prefix is
   the A with the word after it as the distinctive one: AL-Kindi gives AK. */
const LEGAL = /^(ltd|limited|co|inc|llc|pvt|private|gmbh|ag|sa|srl|spa|plc|corp|corporation|company|the|and|of|for|de|di|bv|nv|ab|as|oy|kg|sl|sas|ooo|jsc|pjsc)$/i;
const GENERIC = /^(pharmaceutical|pharmaceuticals|pharma|pharmachem|pharmaseuticals|industries|industry|ind|laboratories|laboratory|labs|lab|chemicals|chemical|drugs|drug|healthcare|health|group|holdings|international|intl|trading|import|export|imports|exports|manufacturing|mfg|sciences|science|biotech|biosciences|life|lifesciences|medical|medicines|medicine|products|cosmetics|nutrition|foods|food|agro|vet|veterinary|advanced|general|national|united|global|modern|arab|arabian|middle|east)$/i;

function initials(name) {
  const all = String(name || '').replace(/[(),.&/]/g, ' ').split(/\s+/).filter(Boolean);
  let w = all.filter((x) => !LEGAL.test(x));
  if (!w.length) w = all.length ? all : ['?'];
  const first = w[0] || '';
  const m = first.match(/^(al|el)[-\s]?(.+)$/i) || first.match(/^\u0627\u0644(.+)$/);
  if (m && m[2]) {
    const rest = [m[2], ...w.slice(1)].filter((x) => !GENERIC.test(x));
    const pick = rest[0] || m[2];
    return ('A' + pick.charAt(0)).toUpperCase();
  }
  const sig = w.filter((x) => !GENERIC.test(x));
  const use = sig.length ? sig : w;
  const a = use[0].charAt(0);
  const b = use.length > 1 ? use[1].charAt(0) : (use[0].charAt(1) || '');
  return (a + b).toUpperCase();
}

function card(rec) {
  const slug = rec.slug;
  const nameEn = (rec.name_en || '').trim();
  const nameAr = (rec.name_ar || '').trim();
  const shown = nameEn || nameAr;
  const ini = initials(shown);
  const cc = (rec.country_code || '').toLowerCase();
  const flag = cc && existsSync(join(flagDir, cc + '.svg'))
    ? '<img src="flags/' + cc + '.svg" alt="" loading="lazy" />'
    : '';
  const site = ((rec.contact || {}).site || '').trim();
  const hasPlace = !!((rec.city_en || rec.city_ar || rec.country_en || rec.country_ar || '').toString().trim());
  return '<article class="cocard" data-coname="' + esc(shown.toLowerCase()) + '" data-slug="' + esc(slug) +
    '" data-cosite="' + esc(site) + '">' +
    '<div class="ph"><span class="ini">' + esc(ini) + '</span></div>' +
    '<div class="body">' +
      '<div class="lt"><span class="ini">' + esc(ini) + '</span></div>' +
      '<h3><a href="/co/' + esc(slug) + '.html"><span class="nm t-ar"></span><span class="nm t-en"></span></a>' +
        '<span class="co-seal" data-seal=""></span></h3>' +
      '<div class="en en-ar-page"><span class="t-ar"></span><span class="t-en"></span></div>' +
      '<p class="t-ar" dir="rtl"></p><p class="t-en" dir="auto"></p>' +
      (site ? '<div class="site"><a href="" target="_blank" rel="noopener"><span class="t-ar">الموقع الرسمي</span>' +
        '<span class="t-en">Official site</span> · <span class="dom" dir="ltr"></span></a></div>' : '') +
      '<div class="foot">' + (hasPlace ? '<span class="loc">' + flag +
        '<span><span class="t-ar"></span><span class="t-en"></span></span></span>' : '') +
        '<a class="claim" href="/#claim-' + esc(slug) + '" data-claim="' + esc(slug) + '" data-co="' + esc(shown) +
        '" data-domain=""><span class="t-ar">اطلب ملكية الصفحة ←</span><span class="t-en">Claim this page</span></a>' +
      '</div></div></article>';
}

const records = readdirSync(recDir).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(join(recDir, f), 'utf8')))
  .filter((r) => r.slug && r.page !== false);

let page = readFileSync(pagePath, 'utf8');
const start = page.indexOf('<div class="cogrid">');
if (start < 0) throw new Error('append-cards: no cogrid in site/index.html');
const sectionEnd = page.indexOf('</section>', start);
const inside = page.slice(start, sectionEnd);
const have = new Set([...inside.matchAll(/data-slug="([^"]+)"/g)].map((m) => m[1]));

const missing = records.filter((r) => !have.has(r.slug));
if (process.argv.includes('--dry')) {
  console.log(JSON.stringify({ cards: have.size, records: records.length, missing: missing.length,
    sample: missing.slice(0, 3).map((r) => r.slug) }));
  process.exit(0);
}
if (!missing.length) { console.log('append-cards: every record already has a card'); process.exit(0); }

const insertAt = start + inside.lastIndexOf('</article>') + '</article>'.length;
const html = missing.map(card).join('');
page = page.slice(0, insertAt) + html + page.slice(insertAt);
writeFileSync(pagePath, page);
console.log('append-cards: appended ' + missing.length + ' cards for ' + records.length + ' records');
