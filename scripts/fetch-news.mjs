// Fetches pharma industry news RSS feeds and writes src/news.json.
// Run: node scripts/fetch-news.mjs  (runs automatically before `npm run build`)
import { writeFileSync } from 'node:fs';

const FEEDS = [
  { source: 'WHO', sourceAr: 'منظمة الصحة العالمية', url: 'https://www.who.int/rss-feeds/news-english.xml', take: 2 },
  { source: 'FDA', sourceAr: 'هيئة الدواء الأمريكية', url: 'https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/press-releases/rss.xml', take: 3 },
  { source: 'Pharmaceutical Technology', sourceAr: 'فارماسيوتيكال تكنولوجي', url: 'https://www.pharmaceutical-technology.com/feed/', take: 3 },
  { source: 'PharmaTimes', sourceAr: 'فارما تايمز', url: 'https://www.pharmatimes.com/feed', take: 2 },
  { source: 'Pharmaceutical Manufacturer', sourceAr: 'فارماسيوتيكال مانيوفاكتورر', url: 'https://pharmaceuticalmanufacturer.media/feed/', take: 2 },
];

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
  return items.slice(0, feed.take).map((b) => ({
    title: strip(tag(b, 'title')),
    link: strip(tag(b, 'link')),
    source: feed.source,
    sourceAr: feed.sourceAr,
    date: new Date(tag(b, 'pubDate') || tag(b, 'dc:date') || Date.now()).toISOString(),
  })).filter((it) => it.title && it.link.startsWith('http'))
    .filter((it) => Date.now() - new Date(it.date).getTime() < MAX_AGE_DAYS * 864e5);
}

const results = await Promise.allSettled(FEEDS.map(fetchFeed));
const items = results.flatMap((r, i) => {
  if (r.status === 'rejected') { console.warn('feed failed:', r.reason.message); return []; }
  return r.value;
});
if (items.length === 0) throw new Error('all feeds failed - keeping existing news.json');

items.sort((a, b) => b.date.localeCompare(a.date));
const out = { generatedAt: new Date().toISOString(), items: items.slice(0, 12) };
writeFileSync(new URL('../src/news.json', import.meta.url), JSON.stringify(out, null, 2));
console.log(`news.json: ${out.items.length} items, newest ${out.items[0]?.date}`);
