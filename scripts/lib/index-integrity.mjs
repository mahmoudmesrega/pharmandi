// Directory ↔ page integrity, lifted out of build-site.mjs so it can be tested on its own.
//
// 27 Dec 2026, AUD-07: the build already refused to ship a directory card with no page behind it, but
// the line it printed said "0 cards without a page" as a hardcoded string whether or not that was true,
// and nothing tested the refusal. The check is now a function with a real count, and a test proves it
// fires when a card is deliberately orphaned.
export function directorySlugs(html) {
  return [...String(html).matchAll(/<article class="cocard"[^>]*data-slug="([^"]+)"/g)].map((m) => m[1]);
}

/* AUD-13 (27 Dec 2026): the directory's cards beyond the first page are fetched, but every company is still
   in the served HTML as a plain link. Coverage means "reachable from this page without JavaScript", so a
   company counts when it is a card OR one of those links - otherwise the pagination would look like 966
   orphaned pages to this check when nothing is orphaned at all. */
export function linkedSlugs(html) {
  return [...String(html).matchAll(/<li><a href="\/co\/([a-z0-9-]+)\.html"/g)].map((m) => m[1]);
}

// pageExists(slug) -> boolean; pages = every page the company-page build produced.
export function checkDirectoryIntegrity({ html, pageExists, pages = [] }) {
  const slugs = directorySlugs(html);
  const missing = slugs.filter((slug) => !pageExists(slug));
  if (missing.length) {
    throw new Error('directory cards with no page behind them: ' + missing.join(', '));
  }
  const linked = linkedSlugs(html);
  const orphans = pages.filter((slug) => !slugs.includes(slug) && !linked.includes(slug));
  return { cards: slugs.length, linked: linked.length, pages: pages.length, missing: 0, orphans };
}
