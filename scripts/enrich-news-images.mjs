// One-off/manual: adds "image" to each item in src/news.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { ogImage } from './news-images.mjs';
const f = new URL('../src/news.json', import.meta.url);
const d = JSON.parse(readFileSync(f, 'utf8'));
await Promise.all(d.items.map(async (it) => { if (it.image === undefined) it.image = await ogImage(it.link); }));
writeFileSync(f, JSON.stringify(d, null, 2));
console.log(d.items.filter((i) => i.image).length + '/' + d.items.length + ' items have an image');
