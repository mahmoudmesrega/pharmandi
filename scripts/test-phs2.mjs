// PH-S2: the page states what it is, in the shape search engines read, and says nothing it cannot prove.
//   node scripts/test-phs2.mjs
const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
import { readFileSync } from 'node:fs';
const DIR = process.env.PM_SITE_DIR || REPO + '/site';
const page = readFileSync(DIR + '/index.html', 'utf8');
let fails = 0;
const ok = (n, c, d = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${d ? '  [' + d + ']' : ''}`); };

const blocks = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => m[1]);
ok('the page carries structured data', blocks.length === 1, blocks.length + ' block(s)');
let d = null;
try { d = JSON.parse(blocks[0]); ok('it is valid JSON', true); } catch (e) { ok('it is valid JSON', false, String(e).slice(0, 80)); }
if (d) {
  const types = (d['@graph'] || []).map(n => n['@type']);
  ok('it declares the organisation and the site', types.includes('Organization') && types.includes('WebSite'), types.join(','));
  const flat = JSON.stringify(d);
  const invented = ['address', 'telephone', 'openingHours', 'aggregateRating', 'priceRange', 'review', 'sameAs'].filter(k => flat.includes(k));
  ok('it invents no address, phone, hours, rating or social profile', invented.length === 0, invented.join(',') || 'none');
  const site = (d['@graph'] || []).find(n => n['@type'] === 'WebSite');
  const langs = site.inLanguage || [];
  const uiLangs = ['en', 'ar', 'de', 'it', 'zh', 'hi', 'fr', 'es', 'tr', 'ko', 'ja', 'ru'];
  ok('it names the twelve languages the site actually offers', uiLangs.every(l => langs.includes(l)) && langs.length === uiLangs.length, langs.join(','));
  const org = (d['@graph'] || []).find(n => n['@type'] === 'Organization');
  ok('the organisation points at the site it is on', org.url === 'https://pharmandi.com/', org.url);
  ok('the site names the organisation as its publisher', site.publisher && site.publisher['@id'] === org['@id'], JSON.stringify(site.publisher || {}));
}
console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
process.exit(fails ? 1 : 0);
