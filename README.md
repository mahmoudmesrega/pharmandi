# Pharmandi

Live site: https://pharmandi.com (GitHub Pages, branch `gh-pages`).

- `site/` is the website (single static page `index.html` + images). Edit it here.
- `src/news.json` is refreshed daily at 07:30 Cairo by `.github/workflows/news.yml`; `scripts/build-site.mjs` injects it into the page between the `NEWS_START` / `NEWS_END` markers.
- The `gh-pages` branch also holds `preview/` (older design previews). The deploy never touches it.

## Rollback to the previous (v10, dark React) site
The old site's source is tag `v10-final` (and branch `backup/v10-main`). Its built output is tag `v10-live-gh-pages`.
Quick restore of the old live site: `git checkout v10-live-gh-pages -- .` on a gh-pages checkout (index.html, assets/), commit, push.
Also revert the workflow (`git checkout v10-final -- .github package.json`) or the next news run redeploys the new design.
