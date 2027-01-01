/* AUD-01 / AUD-02 / AUD-03 / AUD-04 coverage report (27 Dec 2026).
   Reads the company records the site is built from and counts, without changing anything, what each page
   carries and what it does not. Nothing here writes to a record: the brief forbids inventing contact
   details, descriptions or names, so the report says what is missing and stops there.
   Run: node scripts/company-coverage.mjs [--json] */
import { readdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
const ROOT = new URL('../', import.meta.url).pathname;
const DIR = ROOT + 'company-pages/records/';
const FLAGS = ROOT + 'site/flags/';
const ARABIC = /[\u0600-\u06FF]/;
const arr = (v) => Array.isArray(v) ? v : (v ? [v] : []);

const rows = [];
for (const f of readdirSync(DIR)) {
  if (!f.endsWith('.json')) continue;
  let r;
  try { r = JSON.parse(readFileSync(DIR + f, 'utf8')); } catch (e) { rows.push({ slug: f, broken: true }); continue; }
  if (r.page === false) continue;
  const c = r.contact || {};
  const cc = String(r.country_code || '').toLowerCase();
  rows.push({
    slug: r.slug || f.replace(/\.json$/, ''),
    site: String(c.site || '').trim(),
    emails: arr(c.email).filter(Boolean).length,
    phones: arr(c.phone).filter(Boolean).length,
    address: String(c.address_en || '').trim() || String(c.address_ar || '').trim(),
    note: String(c.note_en || '').trim() || String(c.note_ar || '').trim(),
    about: (Array.isArray(r.about_en) ? r.about_en : (r.about_en ? [r.about_en] : [])).filter((p) => String(p || '').trim()).length,
    oneLine: String(r.one_line_en || '').trim(),
    nameEn: String(r.name_en || '').trim(),
    nameAr: String(r.name_ar || '').trim(),
    country: cc,
    flag: cc ? existsSync(FLAGS + cc + '.svg') : false,
  });
}

const n = rows.length;
const has = (k) => rows.filter((r) => r[k]).length;
const noContact = rows.filter((r) => !r.site && !r.emails && !r.phones && !r.address && !r.note);
const noDesc = rows.filter((r) => !r.about && !r.oneLine);
const badFlag = rows.filter((r) => r.country && !r.flag);
const noFlag = rows.filter((r) => !r.country);
const arabicTitle = rows.filter((r) => ARABIC.test(r.nameEn));
const sameName = rows.filter((r) => r.nameEn && r.nameEn === r.nameAr);
const out = {
  generated: new Date().toISOString(),
  pages: n,
  contact: {
    withSite: has('site'), withEmail: rows.filter((r) => r.emails).length, withPhone: rows.filter((r) => r.phones).length,
    withAddress: has('address'), withNote: has('note'),
    withNoContactAtAll: noContact.length,
    slugsNoContact: noContact.map((r) => r.slug),
  },
  description: { withAbout: has('about'), withOneLineOnly: rows.filter((r) => !r.about && r.oneLine).length, withNeither: noDesc.length, slugsNeither: noDesc.map((r) => r.slug) },
  naming: { arabicInEnglishName: arabicTitle.length, slugsArabic: arabicTitle.map((r) => r.slug), englishEqualsArabic: sameName.length },
  flags: { missingAsset: badFlag.length, slugsMissingAsset: badFlag.map((r) => `${r.slug}:${r.country}`), noCountryCode: noFlag.length },
};
if (process.argv.includes('--json')) { process.stdout.write(JSON.stringify(out, null, 1) + '\n'); }
else {
  console.log(`company pages: ${n}`);
  console.log(`contact: site ${out.contact.withSite}, email ${out.contact.withEmail}, phone ${out.contact.withPhone}, address ${out.contact.withAddress}, note ${out.contact.withNote}, none at all ${out.contact.withNoContactAtAll}`);
  console.log(`description: about paragraphs ${out.description.withAbout}, one-line only ${out.description.withOneLineOnly}, neither ${out.description.withNeither}`);
  console.log(`naming: Arabic inside the English name ${out.naming.arabicInEnglishName}, English identical to Arabic ${out.naming.englishEqualsArabic}`);
  console.log(`flags: country with no asset ${out.flags.missingAsset}, no country code ${out.flags.noCountryCode}`);
}
writeFileSync(ROOT + 'audit/2026-12-27/company-coverage.json', JSON.stringify(out, null, 1));
