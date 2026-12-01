// Finds the publisher's own preview image (og:image) for a news link. Returns '' when none.
// Google News links are redirects with no usable image, so they are skipped.
export async function ogImage(link) {
  if (!link || link.includes('news.google.com')) return '';
  try {
    const res = await fetch(link, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; PharmandiBot/1.0)' }, signal: AbortSignal.timeout(12000) });
    if (!res.ok) return '';
    const h = (await res.text()).slice(0, 300000);
    const m = h.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i) || h.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image/i);
    if (!m) return '';
    const u = new URL(m[1].replace(/&amp;/g, '&'), link).href;
    return u.startsWith('https://') ? u : '';
  } catch { return ''; }
}
