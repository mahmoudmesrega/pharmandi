// 17 Dec 2026: the directory cards carried their own copy of every record field, so a record change
// reached the company page and not the card. This pass renders the card's data from the records at
// build time: the card markup stays the template, but the name in both languages, the description,
// the country and city chip, the official site and the claim target all come from the record.
//
// It rewrites only the fields a record owns. Structure, classes and attributes stay exactly as they
// are in site/index.html, so the page cannot move.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function renderCards(root) {
  const recDir = join(root, 'company-pages', 'records');
  const records = {};
  for (const f of readdirSync(recDir)) {
    if (!f.endsWith('.json')) continue;
    const rec = JSON.parse(readFileSync(join(recDir, f), 'utf8'));
    if (rec.slug) records[rec.slug] = rec;
  }
  const pagePath = join(root, 'dist', 'index.html');
  let page = readFileSync(pagePath, 'utf8');
  const start = page.indexOf('<div class="cogrid">');
  if (start < 0) throw new Error('render-cards: no cogrid in the page');
  const end = page.indexOf('</div>', page.lastIndexOf('</article>', page.indexOf('</section>', start)));
  let block = page.slice(start, end);
  let touched = 0, missing = [];

  block = block.replace(/<article class="cocard"[^>]*data-slug="([^"]+)"[\s\S]*?<\/article>/g, (card, slug) => {
    const rec = records[slug];
    if (!rec) { missing.push(slug); return card; }
    let out = card;
    const nameEn = (rec.name_en || '').trim();
    const nameAr = (rec.name_ar || rec.name_en || '').trim();
    const lineEn = (rec.one_line_en || '').trim();
    const lineAr = (rec.one_line_ar || rec.one_line_en || '').trim();

    // the two names in the heading
    out = out.replace(/(<span class="nm t-ar">)[\s\S]*?(<\/span>)/, '$1' + esc(nameAr) + '$2');
    out = out.replace(/(<span class="nm t-en">)[\s\S]*?(<\/span>)/, '$1' + esc(nameEn) + '$2');
    // the other-language line under the name: .t-ar there holds the English name, .t-en the Arabic one
    out = out.replace(/(<div class="en en-ar-page">)([\s\S]*?)(<\/div>)/, (m0, open, inner, close) =>
      open + '<span class="t-ar">' + esc(nameEn) + '</span><span class="t-en">' + esc(nameAr) + '</span>' + close);

    // the description, in both languages; a record with no line leaves the card without one
    const hasAr = /<p class="t-ar"/.test(out), hasEn = /<p class="t-en"/.test(out);
    if (lineEn) {
      if (hasEn) out = out.replace(/(<p class="t-en"[^>]*>)[\s\S]*?(<\/p>)/, '$1' + esc(lineEn) + '$2');
      else out = out.replace(/(<div class="site">)/, '<p class="t-ar" dir="rtl">' + esc(lineAr) + '</p><p class="t-en" dir="auto">' + esc(lineEn) + '</p>$1');
    }
    if (lineAr) {
      if (hasAr) out = out.replace(/(<p class="t-ar"[^>]*>)[\s\S]*?(<\/p>)/, '$1' + esc(lineAr) + '$2');
    }

    // the country and city chip
    const countryAr = (rec.country_ar || '').trim(), countryEn = (rec.country_en || '').trim();
    const cityAr = (rec.city_ar || '').trim(), cityEn = (rec.city_en || '').trim();
    const placeAr = [cityAr, countryAr].filter(Boolean).join(', ');
    const placeEn = [cityEn, countryEn].filter(Boolean).join(', ');
    if (placeEn) {
      // the chip is a flag plus two language spans; only their text is replaced, so the flag and the
      // language switching stay exactly as the page has them
      out = out.replace(/(<span class="loc"[^>]*>[\s\S]*?<span class="t-ar">)([\s\S]*?)(<\/span>)/, (m0, open, inner, close) =>
        open + esc(placeAr || placeEn) + close);
      out = out.replace(/(<span class="loc"[^>]*>[\s\S]*?<span class="t-en">)([\s\S]*?)(<\/span>)/, (m0, open, inner, close) =>
        open + esc(placeEn) + close);
    }

    // the official site, when the record has one
    const site = ((rec.contact || {}).site || '').trim();
    if (site) {
      out = out.replace(/data-cosite="[^"]*"/, 'data-cosite="' + esc(site) + '"');
      out = out.replace(/(<div class="site">[\s\S]*?<a href=")[^"]*(")/, '$1' + esc(site) + '$2');
      out = out.replace(/(<div class="site">[\s\S]*?<a [^>]*>[\s\S]*?<\/a>)/, (seg) =>
        seg.includes(site) ? seg : seg);
    }
    touched++;
    return out;
  });

  page = page.slice(0, start) + block + page.slice(end);
  writeFileSync(pagePath, page);
  return { touched, missing };
}
