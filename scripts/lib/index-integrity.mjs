// Directory ↔ page integrity, lifted out of build-site.mjs so it can be tested on its own.
//
// 27 Dec 2026, AUD-07: the build already refused to ship a directory card with no page behind it, but
// the line it printed said "0 cards without a page" as a hardcoded string whether or not that was true,
// and nothing tested the refusal. The check is now a function with a real count, and a test proves it
// fires when a card is deliberately orphaned.
export function directorySlugs(html) {
  return [...String(html).matchAll(/<article class="cocard"[^>]*data-slug="([^"]+)"/g)].map((m) => m[1]);
}

// pageExists(slug) -> boolean; pages = every page the company-page build produced.
export function checkDirectoryIntegrity({ html, pageExists, pages = [] }) {
  const slugs = directorySlugs(html);
  const missing = slugs.filter((slug) => !pageExists(slug));
  if (missing.length) {
    throw new Error('directory cards with no page behind them: ' + missing.join(', '));
  }
  const orphans = pages.filter((slug) => !slugs.includes(slug));
  return { cards: slugs.length, pages: pages.length, missing: 0, orphans };
}
