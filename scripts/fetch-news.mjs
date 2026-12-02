// Fetches Egyptian/Arab + global pharma industry news from RSS feeds and writes src/news.json.
// Every item is stored with both an Arabic and an English title so the site can show
// all-Arabic in Arabic mode and all-English in English mode (machine-translated when the
// original is in the other language).
// Run: node scripts/fetch-news.mjs  (runs automatically before `npm run build`)
import { writeFileSync } from 'node:fs';

// Arabic sources first; items must match a pharma keyword unless the feed is pharma-only.
const FEEDS = [
  // Arabic Egyptian sources.
  { source: 'اليوم السابع - صحة وطب', sourceAr: 'اليوم السابع - صحة وطب', url: 'https://www.youm7.com/rss/SectionRss?SectionID=245', take: 4, scan: 60, titleOnly: true },
  { source: 'جريدة البورصة', sourceAr: 'جريدة البورصة', url: 'https://alborsaanews.com/feed', take: 4, scan: 60 },
  { source: 'هابي جورنال', sourceAr: 'هابي جورنال', url: 'https://hapijournal.com/feed/', take: 3, scan: 60 },
  { source: 'المواطن', sourceAr: 'المواطن', url: 'https://www.almowaten.net/feed/', take: 3, scan: 60 },
  { source: 'اليوم السابع - اقتصاد وبورصة', sourceAr: 'اليوم السابع - اقتصاد وبورصة', url: 'https://www.youm7.com/rss/SectionRss?SectionID=297', take: 2, scan: 60, titleOnly: true },
  { source: 'سكاي نيوز عربية', sourceAr: 'سكاي نيوز عربية', url: 'https://www.skynewsarabia.com/rss', take: 2, scan: 64, titleOnly: true },
  { source: 'CNN بالعربية', sourceAr: 'CNN بالعربية', url: 'https://arabic.cnn.com/rss', take: 2, scan: 40, titleOnly: true },
  // Google News Arabic searches (source name taken from each item's <source> tag).
  { gnews: true, source: 'أخبار Google', sourceAr: 'أخبار Google', url: 'https://news.google.com/rss/search?q=%D8%B5%D9%86%D8%A7%D8%B9%D8%A9%20%D8%A7%D9%84%D8%AF%D9%88%D8%A7%D8%A1&hl=ar&gl=EG&ceid=EG:ar', take: 8, scan: 30, noFilter: true },
  { gnews: true, source: 'أخبار Google', sourceAr: 'أخبار Google', url: 'https://news.google.com/rss/search?q=%D9%87%D9%8A%D8%A6%D8%A9%20%D8%A7%D9%84%D8%AF%D9%88%D8%A7%D8%A1&hl=ar&gl=EG&ceid=EG:ar', take: 5, scan: 25, noFilter: true },
  { gnews: true, source: 'أخبار Google', sourceAr: 'أخبار Google', url: 'https://news.google.com/rss/search?q=%D8%A3%D8%AF%D9%88%D9%8A%D8%A9&hl=ar&gl=EG&ceid=EG:ar', take: 5, scan: 25, noFilter: true },
  { gnews: true, source: 'أخبار Google', sourceAr: 'أخبار Google', url: 'https://news.google.com/rss/search?q=%D9%84%D9%82%D8%A7%D8%AD&hl=ar&gl=EG&ceid=EG:ar', take: 3, scan: 20, noFilter: true },
  // Egypt in English (titles translated to Arabic below).
  { source: 'Daily News Egypt - Pharmaceuticals', sourceAr: 'ديلي نيوز إيجيبت - أدوية', url: 'https://www.dailynewsegypt.com/tag/pharmaceuticals/feed/', take: 3, scan: 20, noFilter: true, maxAgeDays: 210 },
  { source: 'Daily News Egypt', sourceAr: 'ديلي نيوز إيجيبت', url: 'https://www.dailynewsegypt.com/feed/', take: 2, scan: 60 },
  // Global pharma (titles translated to Arabic below).
  { source: 'Pharmaceutical Technology', sourceAr: 'فارماسيوتيكال تكنولوجي', url: 'https://www.pharmaceutical-technology.com/feed/', take: 2, scan: 30, noFilter: true },
  { source: 'PharmaTimes', sourceAr: 'فارما تايمز', url: 'https://pharmatimes.com/feed/', take: 2, scan: 30, noFilter: true },
  { source: 'WHO News', sourceAr: 'منظمة الصحة العالمية', url: 'https://www.who.int/rss-feeds/news-english.xml', take: 2, scan: 30, titleOnly: true },
  { gnews: true, source: 'Google News', sourceAr: 'أخبار Google', url: 'https://news.google.com/rss/search?q=pharmaceutical%20industry&hl=en-US&gl=US&ceid=US:en', take: 4, scan: 25, noFilter: true },
  { gnews: true, source: 'Google News', sourceAr: 'أخبار Google', url: 'https://news.google.com/rss/search?q=FDA%20drug%20approval&hl=en-US&gl=US&ceid=US:en', take: 3, scan: 20, noFilter: true },
];

// Pharma / drug-industry keywords, Arabic + English.
const KEYWORDS = [
  'دواء', 'أدوية', 'ادوية', 'صيدل', 'لقاح', 'تطعيم', 'هيئة الدواء', 'تصنيع دوائي', 'فارما',
  'pharma', 'drug', 'medicine', 'medication', 'vaccine', 'FDA', 'Egyptian Drug Authority', 'عقار',
  'دوائية', 'لقاحات', 'الدواء', 'الأدوية', 'صناعة الدواء', 'تسعيرة', 'صيدلية',
];

// Parse Arabic-locale pubDates like "السبت، 28 نوفمبر 2026 04:00 م".
const AR_MONTHS = { 'يناير': 0, 'فبراير': 1, 'مارس': 2, 'أبريل': 3, 'مايو': 4, 'يونيو': 5, 'يوليو': 6, 'أغسطس': 7, 'سبتمبر': 8, 'أكتوبر': 9, 'نوفمبر': 10, 'ديسمبر': 11 };
const parseDate = (raw) => {
  const d = new Date(raw);
  if (!isNaN(d)) return d;
  const m = raw.match(/(\d{1,2})\s+([\u0600-\u06FF]+)\s+(\d{4})\s+(\d{1,2}):(\d{2})\s*([صم])?/);
  if (!m) return new Date();
  let h = +m[4];
  if (m[6] === 'م' && h < 12) h += 12;
  if (m[6] === 'ص' && h === 12) h = 0;
  return new Date(Date.UTC(+m[3], AR_MONTHS[m[2]] ?? 0, +m[1], h - 2, +m[5])); // feed times are Cairo (UTC+2)
};
const AR_BOUND = (k) => new RegExp(`(^|[^\\u0621-\\u064A])${k}([^\\u0621-\\u064A]|$)`);
const matches = (t) => {
  const s = t.toLowerCase();
  return KEYWORDS.some((k) => /[\u0621-\u064A]/.test(k) ? AR_BOUND(k.toLowerCase()).test(s) : s.includes(k.toLowerCase()));
};

const UA = 'Mozilla/5.0';
const MAX_AGE_DAYS = 45;
const MAX_ITEMS = 24;

const strip = (s) => (s ?? '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/\s+/g, ' ')
  .trim();

const tag = (block, name) => {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? m[1] : '';
};

async function fetchFeed(feed) {
  const res = await fetch(feed.url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${feed.source}: HTTP ${res.status}`);
  const xml = await res.text();
  const items = [...xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/gi)].map((m) => m[1]);
  return items.slice(0, feed.scan ?? 30).map((b) => ({
    title: feed.gnews ? strip(tag(b, 'title')).replace(/ - [^-]*$/, '') : strip(tag(b, 'title')),
    link: strip(tag(b, 'link')),
    source: feed.gnews ? (strip(tag(b, 'source')) || feed.source) : feed.source,
    sourceAr: feed.gnews ? (strip(tag(b, 'source')) || feed.sourceAr) : feed.sourceAr,
    _desc: strip(tag(b, 'description')).slice(0, 300),
    date: parseDate(tag(b, 'pubDate') || tag(b, 'dc:date') || '').toISOString(),
  })).filter((it) => it.title && it.link.startsWith('http'))
    .filter((it) => feed.noFilter || matches(feed.titleOnly ? it.title : `${it.title} ${it._desc ?? ''}`))
    .filter((it) => Date.now() - new Date(it.date).getTime() < (feed.maxAgeDays ?? MAX_AGE_DAYS) * 864e5)
    .slice(0, feed.take);
}

const isArabic = (s) => /[\u0600-\u06FF]/.test(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Free Google Translate endpoint; best effort, caller falls back to the original title.
async function translate(text, tl) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${tl}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`translate HTTP ${res.status}`);
  const data = await res.json();
  return (data?.[0] ?? []).map((seg) => seg?.[0] ?? '').join('').trim();
}

import { readFileSync } from 'node:fs';
let OLD = {};
try { for (const o of JSON.parse(readFileSync(new URL('../src/news.json', import.meta.url), 'utf8')).items || []) OLD[o.link] = o; } catch {}
const results = await Promise.allSettled(FEEDS.map(fetchFeed));
const items = results.flatMap((r, i) => {
  if (r.status === 'rejected') { console.warn('feed failed:', r.reason.message); return []; }
  console.log(`${FEEDS[i].source}: ${r.value.length} matching items`);
  return r.value;
});
if (items.length === 0) throw new Error('all feeds failed - keeping existing news.json');

// Deduplicate near-identical headlines.
const seen = new Set();
const unique = items.filter((it) => { const k = it.title.slice(0, 40); if (seen.has(k)) return false; seen.add(k); return true; });

unique.sort((a, b) => b.date.localeCompare(a.date));

// Store both languages for every headline: Arabic mode shows titleAr only,
// English mode shows titleEn only. Missing side is machine-translated.
const finalItems = [];
for (const it of unique.slice(0, MAX_ITEMS)) {
  const ar = isArabic(it.title);
  let titleAr = ar ? it.title : '';
  let titleEn = ar ? '' : it.title;
  try {
    if (ar) titleEn = await translate(it.title, 'en');
    else titleAr = await translate(it.title, 'ar');
  } catch (e) { console.warn('translate failed:', e.message); }
  const old = OLD[it.link];
  if (old) { if (!titleAr || titleAr === it.title && !ar) titleAr = old.titleAr || titleAr; if (!titleEn || (ar && titleEn === it.title)) titleEn = old.titleEn || titleEn; }
  if (!titleAr) titleAr = it.title;
  if (!titleEn) titleEn = it.title;
  let titleDe = '';
  try { titleDe = await translate(titleEn, 'de'); } catch (e) { console.warn('de translate failed:', e.message); }
  if ((!titleDe || titleDe === titleEn) && old && old.titleDe) titleDe = old.titleDe;
  if (!titleDe) titleDe = titleEn;
  let titleIt = '';
  try { titleIt = await translate(titleEn, 'it'); } catch (e) { console.warn('it translate failed:', e.message); }
  if ((!titleIt || titleIt === titleEn) && old && old.titleIt) titleIt = old.titleIt;
  if (!titleIt) titleIt = titleEn;
  finalItems.push({ titleAr, titleEn, titleDe, titleIt, link: it.link, source: it.source, sourceAr: it.sourceAr, date: it.date });
  await sleep(250);
}

const out = { generatedAt: new Date().toISOString(), items: finalItems };
writeFileSync(new URL('../src/news.json', import.meta.url), JSON.stringify(out, null, 2));
console.log(`news.json: ${out.items.length} items, newest ${out.items[0]?.date}`);
