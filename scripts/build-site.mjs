// Builds dist/ from site/ (the static Pharmandi design) and injects the latest
// headlines from src/news.json (written by scripts/fetch-news.mjs) into the page.
import { readFileSync, writeFileSync, cpSync, rmSync, mkdirSync } from 'node:fs';
const root = new URL('../', import.meta.url).pathname;
rmSync(root + 'dist', { recursive: true, force: true });
mkdirSync(root + 'dist');
cpSync(root + 'site', root + 'dist', { recursive: true });
let items = [];
try { items = JSON.parse(readFileSync(root + 'src/news.json', 'utf8')).items ?? []; } catch (e) { console.warn('no news.json', e.message); }
// English display names for Arabic-named sources (English mode must not show Arabic).
const SRC_EN = { 'اليوم السابع - صحة وطب': 'Youm7 - Health', 'اليوم السابع - اقتصاد وبورصة': 'Youm7 - Economy', 'اليوم السابع': 'Youm7', 'جريدة البورصة': 'Al Borsa News', 'هابي جورنال': 'Happy Journal', 'المواطن': 'Almowaten', 'الوطن': 'Elwatan News', 'مباشر': 'Mubasher', 'سكاي نيوز عربية': 'Sky News Arabia', 'CNN بالعربية': 'CNN Arabic', 'هيئة الدواء المصرية': 'Egyptian Drug Authority', 'العربية': 'Al Arabiya', 'المصري اليوم': 'Al-Masry Al-Youm' };
const enSrc = (x) => (/[\u0600-\u06FF]/.test(x) ? (SRC_EN[x] ?? x) : x);
const news = items.map((n) => ({ en: n.titleEn, ar: n.titleAr, de: n.titleDe || n.titleEn, it: n.titleIt || n.titleEn, link: n.link, date: n.date, img: process.env.NEWS_IMAGES === '1' ? (n.image || '') : '', src: enSrc(n.source), srcAr: n.sourceAr }));
const safe = JSON.stringify(news).replace(/</g, '\\u003c');
let html = readFileSync(root + 'dist/index.html', 'utf8');
const re = /\/\*NEWS_START\*\/[\s\S]*?\/\*NEWS_END\*\//;
if (!re.test(html)) throw new Error('NEWS markers missing in site/index.html');
html = html.replace(re, () => `/*NEWS_START*/var NEWS = ${safe};/*NEWS_END*/`);
writeFileSync(root + 'dist/index.html', html);
cpSync(root + 'public/CNAME', root + 'dist/CNAME');
console.log(`built dist/ with ${news.length} headlines`);
