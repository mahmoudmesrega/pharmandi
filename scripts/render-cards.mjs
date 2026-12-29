// 17 Dec 2026: the directory cards carried their own copy of every record field, so a record change
// reached the company page and not the card. This pass renders the card's data from the records at
// build time: the card markup stays the template, but the name in both languages, the description,
// the country and city chip, the official site and the claim target all come from the record.
//
// It rewrites only the fields a record owns. Structure, classes and attributes stay exactly as they
// are in site/index.html, so the page cannot move.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/* 24 Dec 2026: a card now says what the record's roles say. The five words are the same ones the
   company page prints, so a reader meets one vocabulary in both places; only the size of the chip is
   the card's. A record can hold several roles and the card has room for one, so the primary role is
   the first match in this fixed order: the makers first, then the ingredient makers and suppliers,
   then the machine brands, then the distributors. The order is the directory's own question - who
   makes medicines - and it does not depend on how the array happens to be written in the record. */
const ROLE_AR = {
  'manufacturer': 'مُصنّع',
  'equipment brand': 'علامة معدات',
  'API supplier': 'مورّد مواد فعالة',
  'API manufacturer': 'مُصنّع مواد فعالة',
  'distributor / service provider': 'موزّع / مقدّم خدمات'
};
const ROLE_ORDER = ['manufacturer', 'API manufacturer', 'API supplier', 'equipment brand', 'distributor / service provider'];
function primaryRole(roles) {
  const have = (roles || []).filter((r) => ROLE_AR[r]);
  for (const r of ROLE_ORDER) if (have.includes(r)) return r;
  return '';
}

/* The same rule as append-cards.mjs and coInitials in the page: industry words do not count as the
   second initial, and an Al-/El-/ال prefix is the A with the word after it as the distinctive one. */
const CO_LEGAL = /^(ltd|limited|co|inc|llc|pvt|private|gmbh|ag|sa|srl|spa|plc|corp|corporation|company|the|and|of|for|de|di|bv|nv|ab|as|oy|kg|sl|sas|ooo|jsc|pjsc)$/i;
const CO_GENERIC = /^(pharmaceutical|pharmaceuticals|pharma|pharmachem|pharmaseuticals|industries|industry|ind|laboratories|laboratory|labs|lab|chemicals|chemical|drugs|drug|healthcare|health|group|holdings|international|intl|trading|import|export|imports|exports|manufacturing|mfg|sciences|science|biotech|biosciences|life|lifesciences|medical|medicines|medicine|products|cosmetics|nutrition|foods|food|agro|vet|veterinary|advanced|general|national|united|global|modern|arab|arabian|middle|east)$/i;
function initialsFor(name) {
  const all = String(name || '').replace(/[(),.&/]/g, ' ').split(/\s+/).filter(Boolean);
  let w = all.filter((x) => !CO_LEGAL.test(x));
  if (!w.length) w = all.length ? all : ['?'];
  const first = w[0] || '';
  const m = first.match(/^(al|el)[-\s]?(.+)$/i) || first.match(/^\u0627\u0644(.+)$/);
  if (m && m[2]) {
    const rest = [m[2], ...w.slice(1)].filter((x) => !CO_GENERIC.test(x));
    return ('A' + (rest[0] || m[2]).charAt(0)).toUpperCase();
  }
  const sig = w.filter((x) => !CO_GENERIC.test(x));
  const use = sig.length ? sig : w;
  const a = use[0].charAt(0);
  const b = use.length > 1 ? use[1].charAt(0) : (use[0].charAt(1) || '');
  return (a + b).toUpperCase();
}

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// the text inside the card's location chip: from just after its opening tag to its own closing tag,
// matched by counting nested spans so the claim link after the chip is never included
function locInner(card) {
  const open = card.indexOf('<span class="loc"');
  if (open < 0) return null;
  const bodyStart = card.indexOf('>', open) + 1;
  let depth = 1, i = bodyStart;
  while (i < card.length) {
    const nextOpen = card.indexOf('<span', i);
    const nextClose = card.indexOf('</span>', i);
    if (nextClose < 0) return null;
    if (nextOpen >= 0 && nextOpen < nextClose) { depth++; i = nextOpen + 5; continue; }
    depth--; i = nextClose + 7;
    if (depth === 0) return card.slice(bodyStart, nextClose);
  }
  return null;
}

export function renderCards(root) {
  const recDir = join(root, 'company-pages', 'records');
  const records = {};
  for (const f of readdirSync(recDir)) {
    if (!f.endsWith('.json')) continue;
    const rec = JSON.parse(readFileSync(join(recDir, f), 'utf8'));
    if (rec.slug) records[rec.slug] = rec;
  }
  // the tile surface is the same measured decision the company pages use, so a card cannot carry a
  // white logo on a white tile (or dark ink on the navy one) just because the markup said so
  const surfacePath = join(root, 'company-pages', 'assets-logo-surface.json');
  const SURFACE = existsSync(surfacePath) ? JSON.parse(readFileSync(surfacePath, 'utf8')) : {};
  // the same manifest the company page draws its logo from, so a card and its page cannot disagree
  const manifestPath = join(root, 'site', 'companies', 'manifest.json');
  const MANIFEST = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};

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
    /* 26 Dec 2026: the kind chips filter on the record's sector as well as its role, so the card
       carries the sector as an attribute rather than the page guessing it from the card's text. */
    out = out.replace('<article class="cocard"', '<article class="cocard" data-sector="' + esc((rec.sector_en || '').toLowerCase()) + '"');
    const nameEn = (rec.name_en || '').trim();
    const nameAr = (rec.name_ar || rec.name_en || '').trim();
    /* 24 Dec 2026: a record whose English name is empty is one whose source lists it in Arabic only -
       the NFSA roster rows for the Egyptian supplement plants, for instance. The English slot then
       carries the Arabic name rather than nothing: an empty heading reads as a broken card, and an
       Arabic name printed there is a fact, not an invented English one. */
    const nameEnOut = nameEn || nameAr;
    const lineEn = (rec.one_line_en || '').trim();
    const lineAr = (rec.one_line_ar || rec.one_line_en || '').trim();

    /* 29 Dec 2026: the two letters in the avatar come from the record's own name, by the rule in
       append-cards.mjs, so the card and the page cannot disagree. The initials were baked in when the
       card was first written, which is why a name like AL-Kindi Pharmaceutical Industries sat there
       reading AP: the P came from "Pharmaceutical". */
    const ini = initialsFor(nameEnOut || nameAr);
    out = out.replace(/(<span class="ini">)[\s\S]*?(<\/span>)/g, '$1' + esc(ini) + '$2');

    // the two names in the heading
    out = out.replace(/(<span class="nm t-ar">)[\s\S]*?(<\/span>)/, '$1' + esc(nameAr) + '$2');
    out = out.replace(/(<span class="nm t-en">)[\s\S]*?(<\/span>)/, '$1' + esc(nameEnOut) + '$2');
    // the other-language line under the name: .t-ar there holds the English name, .t-en the Arabic one
    out = out.replace(/(<div class="en en-ar-page">)([\s\S]*?)(<\/div>)/, (m0, open, inner, close) =>
      open + '<span class="t-ar">' + esc(nameEnOut) + '</span><span class="t-en">' + esc(nameAr) + '</span>' + close);

    // the description, in both languages; a record with no line leaves the card without one
    const hasAr = /<p class="t-ar"/.test(out), hasEn = /<p class="t-en"/.test(out);
    if (lineEn) {
      if (hasEn) out = out.replace(/(<p class="t-en"[^>]*>)[\s\S]*?(<\/p>)/, '$1' + esc(lineEn) + '$2');
      else out = out.replace(/(<div class="site">)/, '<p class="t-ar" dir="rtl">' + esc(lineAr) + '</p><p class="t-en" dir="auto">' + esc(lineEn) + '</p>$1');
    }
    if (lineAr) {
      if (hasAr) out = out.replace(/(<p class="t-ar"[^>]*>)[\s\S]*?(<\/p>)/, '$1' + esc(lineAr) + '$2');
    }
    /* 26 Dec 2026, the deep audit's source-label finding: a record with no description left the card's
       committed paragraph in place, and every one of those paragraphs carried the same attribution -
       "listed from the NFSA roster", Egypt's food-safety list - so 326 companies in Algeria, Morocco,
       the Gulf and India were credited to a list they are not on. A card now carries its record's line
       or no line at all; the build never leaves text behind that the record does not hold. */
    if (!lineEn && !lineAr) {
      out = out.replace(/<p class="t-ar"[^>]*>[\s\S]*?<\/p>/g, '');
      out = out.replace(/<p class="t-en"[^>]*>[\s\S]*?<\/p>/g, '');
    }

    // the country and city chip
    const countryAr = (rec.country_ar || '').trim(), countryEn = (rec.country_en || '').trim();
    const cityAr = (rec.city_ar || '').trim(), cityEn = (rec.city_en || '').trim();
    const placeAr = [cityAr, countryAr].filter(Boolean).join(', ');
    const placeEn = [cityEn, countryEn].filter(Boolean).join(', ');
    if (placeEn) {
      // the chip is a flag plus the place. Some cards hold the place in two language spans, others in
      // one plain span; either way only the text inside the chip is replaced. The claim link that
      // follows the chip has language spans of its own, so the chip's own close is found first and
      // nothing past it is touched.
      const inner = locInner(out);
      if (inner) {
        let place = inner;
        if (/<span class="t-ar">/.test(place)) {
          place = place.replace(/(<span class="t-ar">)([\s\S]*?)(<\/span>)/, (m0, a, x, b) => a + esc(placeAr || placeEn) + b);
          place = place.replace(/(<span class="t-en">)([\s\S]*?)(<\/span>)/, (m0, a, x, b) => a + esc(placeEn) + b);
        } else {
          place = place.replace(/(<span>)([\s\S]*?)(<\/span>)/, (m0, a, x, b) => a + esc(placeEn) + b);
        }
        if (place !== inner) out = out.replace(inner, () => place);
      }
    }

    // the official site, when the record has one. Only http(s) reaches an href: a record is data, and
    // a javascript: or data: URL in it must never become a link the page carries.
    const rawSite = ((rec.contact || {}).site || '').trim();
    const site = /^https?:\/\/[^\s"'<>]+$/i.test(rawSite) ? rawSite : '';
    /* 26 Dec 2026, the deep audit's wrong-source finding: a card with no site kept the committed line
       "No official website found - listed from the NFSA roster", Egypt's food-safety list, so 326
       companies in Algeria, Morocco, the Gulf and India were credited to a list they are not on. The
       card now says only what is true of every record without a site, and the record's own sources are
       named on its page, where they belong. */
    if (!site) {
      out = out.replace(/(<div class="site">)([\s\S]*?)(<\/div>)/, (m0, open, inner, close) =>
        open + '<span class="t-ar">لا يوجد موقع رسمي</span><span class="t-en">No official website found</span>' + close);
    }
    if (site) {
      out = out.replace(/data-cosite="[^"]*"/, 'data-cosite="' + esc(site) + '"');
      out = out.replace(/(<div class="site">[\s\S]*?<a href=")[^"]*(")/, '$1' + esc(site) + '$2');
      /* 24 Dec 2026: the card's site row names the domain beside the link, as it did before the grid
         rebuild; the span was left empty, so 67 cards read "official site ·" with nothing after it. */
      const host = (() => { try { return new URL(site).hostname.replace(/^www\./, ''); } catch (e) { return ''; } })();
      if (host) out = out.replace(/(<span class="dom"[^>]*>)([\s\S]*?)(<\/span>)/, (m0, a, b, c) => a + esc(host) + c);
      out = out.replace(/(<div class="site">[\s\S]*?<a [^>]*>[\s\S]*?<\/a>)/, (seg) =>
        seg.includes(site) ? seg : seg);
    }
    /* 24 Dec 2026: the card tile carries the company's logo again - the same img the old grid used,
       with the same attributes. The initials stay underneath it, and the img removes itself if the
       file does not load, so a missing or broken logo falls back to the initials rather than an empty
       tile. The surface map holds exactly the logos that shipped, so the card and the company page
       agree about who has one. */
    const logoFile = ((MANIFEST[slug] || {}).logo || {}).file || '';
    if (logoFile && SURFACE['/' + logoFile]) {
      out = out.replace(/(<div class="lt[^"]*">)([\s\S]*?)<\/div>/, (m0, open, inner) =>
        open + inner + '<img src="' + esc(logoFile) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()" />' + '</div>');
    }

    // the logo tile's surface follows the logo's own pixels
    out = out.replace(/<div class="(lt[^"]*)">([\s\S]*?)<\/div>/, (m0, cls, inner) => {
      const im = /<img src="([^"]+)"/.exec(inner);
      if (!im) return m0;
      const surf = (SURFACE['/' + im[1]] || {}).surface;
      if (!surf) return m0;
      const want = surf === 'dark' ? 'lt dark' : 'lt';
      return want === cls ? m0 : '<div class="' + want + '">' + inner + '</div>';
    });

    // the type chip, in the card's foot beside the place chip
    const role = primaryRole(rec.roles);
    if (role) {
      const chip = '<span class="chip role" data-role="' + esc(role) + '">' +
        '<span class="t-ar">' + esc(ROLE_AR[role]) + '</span>' +
        '<span class="t-en">' + esc(role) + '</span></span>';
      const at = out.indexOf('<a class="claim"');
      if (at > -1) out = out.slice(0, at) + chip + out.slice(at);
    }

    touched++;
    return out;
  });

  page = page.slice(0, start) + block + page.slice(end);
  writeFileSync(pagePath, page);
  return { touched, missing };
}
