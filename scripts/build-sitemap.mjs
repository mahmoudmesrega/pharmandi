// 18 Dec 2026, the audit's sitemap finding: the file listed two addresses, one of them a page the
// owner had already taken off the site (medicine-data.html), and it named none of the 160 company
// pages. A sitemap is the list of pages that exist; it is generated here from the build's own output,
// so it cannot list a page that was not built and cannot miss one that was.
//
// The language versions of the home page are listed as alternates of each other, the same pair the
// page's own hreflang declares. Pages that ask not to be indexed - the 404 and auth.html - are left
// out, because a sitemap is a request to index.
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const SITE = 'https://pharmandi.com';
const ALTERNATES = [
  ['en', SITE + '/'],
  ['ar', SITE + '/?lang=ar'],
  ['x-default', SITE + '/'],
];

/* 19 Dec 2026: the stamp used to be the wall clock, so the same commit built a different sitemap before
   and after UTC midnight - check-build-parity flapped red for nothing, and a gate that goes red for
   nothing teaches everyone to ignore it. The date is now the commit's own date: the build is a function
   of the tree, and the stamp only moves when something is actually committed. */
function commitDate() {
  try {
    const iso = execFileSync('git', ['show', '-s', '--format=%cI', 'HEAD'], { encoding: 'utf8' }).trim();
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) return d;
  } catch (e) { /* not a git checkout: fall through to the clock */ }
  return new Date();
}

export function buildSitemap(distDir, date = commitDate()) {
  const lastmod = date.toISOString().slice(0, 10);
  const alt = ALTERNATES.map(([h, href]) => `    <xhtml:link rel="alternate" hreflang="${h}" href="${href}" />`).join('\n');
  const urls = [];

  urls.push(`  <url>\n    <loc>${SITE}/</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n${alt}\n  </url>`);
  urls.push(`  <url>\n    <loc>${SITE}/?lang=ar</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n${alt}\n  </url>`);

  const coDir = join(distDir, 'co');
  const pages = readdirSync(coDir).filter((f) => f.endsWith('.html')).sort();
  /* 26 Dec 2026, the deep audit's sitemap finding: every one of the 1001 company pages carried the same
     lastmod, the build's own date, so the stamp said "all of these changed today" on every deploy and told
     a crawler nothing. The build cannot know when a record changed without asking git for each file, so a
     company page carries no lastmod at all: the field is optional, and a missing one is honest where a
     wrong one is not. The home pair keeps it, because the home page really is rebuilt on every deploy. */
  for (const f of pages) {
    urls.push(`  <url>\n    <loc>${SITE}/co/${f}</loc>\n    <changefreq>monthly</changefreq>\n    <priority>0.7</priority>\n  </url>`);
  }
  urls.push(`  <url>\n    <loc>${SITE}/disclaimer.html</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>yearly</changefreq>\n    <priority>0.3</priority>\n  </url>`);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`;
  writeFileSync(join(distDir, 'sitemap.xml'), xml);
  return { urls: urls.length, companyPages: pages.length };
}
