// Fetches Egyptian/Arabic pharma industry news from RSS feeds and writes src/news.json.
// Run: node scripts/fetch-news.mjs  (runs automatically before `npm run build`)
import { writeFileSync } from 'node:fs';

// Egyptian/Arabic sources first; each item must match a pharma keyword.
const FEEDS = [
  { source: 'Daily News Egypt - Pharmaceuticals', sourceAr: 'ديلي نيوز إيجيبت - أدوية', url: 'https://www.dailynewssegypt.com/tag/pharmaceuticals/feed/', take: 3, scan: 20, noFilter: true, maxAgeDays: 210 },
  { source: 'اليوم السابع - صحة وطب', sourceAr: 'اليوم السابع - صحة وطب', url: 'https://www.youm7.com/rss/SectionRss?SectionID=245', take: 4, scan: 60, titleOnly: true },
  { source: 'جريدة البورصة', sourceAr: 'جريدة البورصة', url: 'https://alborsaanews.com/feed', take: 3, scan: 60 },
  { source: 'اليوم السابع - اقتصاد وبورصة', sourceAr: 'اليوم السابع - اقتصاد وبورصة', url: 'https://www.youm7.com/rss/SectionRss?SectionID=297', take: 2, scan: 60, titleOnly: true },
  { source: 'هابي جورنال', sourceAr: 'هابي جورنال', url: 'https://hapijournal.com/feed/', take: 3, scan: 60 },
  { source: 'Daily News Egypt', sourceAr: 'ديلي نيوز إيجيبت', url: 'https://www.dailynewssegypt.com/feed/', take: 2, scan: 60 },
  { source: 'المواطن', sourceAr: 'المواطن', url: 'https://www.almowaten.net/feed/', take: 2, scan: 60 },
  { source: 'سكاي نيوز عربية', sourceAr: 'سكاي نيوز عربية', url: 'https://www.skynewsarabia.com/rss', take: 2, scan: 64, titleOnly: true },
  { source: 'CNN بالعربية', sourceAr: 'CNN بالعربية', url: 'https://arabic.cnn.com/rss', take: 2, scan: 40, titleOnly: true },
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
    title: strip(tag(b, 'title')),
    link: strip(tag(b, 'link')),
    source: feed.source,
    sourceAr: feed.sourceAr,
    _desc: strip(tag(b, 'description')).slice(0, 300),
    date: parseDate(tag(b, 'pubDate') || tag(b, 'dc:date') || '').toISOString(),
  })).filter((it) => it.title && it.link.startsWith('http'))
    .filter((it) => feed.noFilter || matches(feed.titleOnly ? it.title : `${it.title} ${it._desc ?? ''}`))
    .filter((it) => Date.now() - new Date(it.date).getTime() < (feed.maxAgeDays ?? MAX_AGE_DAYS) * 864e5)
    .slice(0, feed.take);
}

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
const out = { generatedAt: new Date().toISOString(), items: unique.slice(0, 14).map(({ _desc, ...it }) => it) };
writeFileSync(new URL('../src/news.json', import.meta.url), JSON.stringify(out, null, 2));
console.log(`news.json: ${out.items.length} items, newest ${out.items[0]?.date}`);
