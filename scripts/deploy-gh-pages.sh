#!/bin/bash
# Push one page file to the gh-pages branch, and refuse to do it if the page's own JavaScript does
# not parse. The gate runs on the exact bytes that are about to be committed.
#
#   GH_PAT=... scripts/deploy-gh-pages.sh /path/to/index.html "commit message"
#
# The token is read from the environment and never echoed. Nothing else in the branch is touched.
set -e
PAGE="$1"
MSG="${2:-Deploy page}"
WT="${GH_WORKTREE:-/tmp/gp}"

if [ -z "$PAGE" ] || [ ! -f "$PAGE" ]; then
  echo "usage: GH_PAT=... $0 <page.html> [commit message]" >&2
  exit 2
fi
if [ -z "$GH_PAT" ]; then
  echo "GH_PAT is not set; refusing to push" >&2
  exit 2
fi

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
node "$REPO_ROOT/scripts/predeploy-check.mjs" "$PAGE"
# PH-17 (12 Dec 2026): a page built from a tree older than main was pushed on 12 Dec and the parity
# guard could not see it, because it compared the build to a snapshot of the same build. The page
# about to be pushed must be the build of the tree we are standing in.
if [ "$(basename "$PAGE")" = "index.html" ]; then
  node "$REPO_ROOT/scripts/check-page-from-head.mjs" "$PAGE"
fi
# PH-07 (12 Dec 2026): CI was red on every run for three days while deploys proceeded around it.
# This script pushes to gh-pages directly, around any merge gate, so it carries its own gate:
# no green CI run for the exact commit this tree stands on, no push. The check runs before the
# worktree is touched, so a refusal leaves the served branch exactly as it was.
# DEPLOY_SKIP_CI_CHECK=1 is the emergency override (for example GitHub Actions itself is down and
# a broken page must come down now); it is loud in the output so the deploy record shows it.
if [ "$DEPLOY_SKIP_CI_CHECK" = "1" ]; then
  echo "WARNING: DEPLOY_SKIP_CI_CHECK=1; deploying without a green CI run for HEAD" >&2
else
  HEAD_SHA="$(git -C "$REPO_ROOT" rev-parse HEAD)"
  if ! node "$REPO_ROOT/scripts/check-ci-green.mjs" "$HEAD_SHA"; then
    echo "refusing to deploy: CI is not green for $HEAD_SHA" >&2
    exit 4
  fi
fi

cd "$WT"
cp "$PAGE" index.html
# 10 Dec 2026: this script shipped index.html alone, so a page that referenced a new image pointed at a
# file that was never published and the home page showed a broken-image glyph. Ship the site's files too,
# and refuse the deploy if the page references an asset that is not there.
SITE_DIR="$REPO_ROOT/site"
ASSETS=""
if [ -d "$SITE_DIR" ]; then
  ASSETS="$(cd "$SITE_DIR" && find . -type f ! -name 'index.html' ! -path './logos-review/*' ! -path './sup/*' ! -name '.*' | sed 's|^\./||')"
  for f in $ASSETS; do
    mkdir -p "$WT/$(dirname "$f")"
    cp "$SITE_DIR/$f" "$WT/$f"
  done
fi
# 16 Dec 2026: the generated company pages live in dist/, and this script shipped site/ only, so the
# 160 pages needed a second commit after the deploy. Ship them, but stage the exact list that was
# copied rather than the whole directory, so a stray file sitting in the worktree cannot ride along.
DIST_DIR="$REPO_ROOT/dist"
SHIPPED_CO=""
if [ -d "$DIST_DIR/co" ]; then
  SHIPPED_CO="$(cd "$DIST_DIR" && find co -type f ! -name '.*' | sed 's|^|./|')"
  for f in $SHIPPED_CO; do
    mkdir -p "$WT/$(dirname "$f")"; cp "$DIST_DIR/$f" "$WT/$f"
  done
fi
# 18 Dec 2026: the page's scripts are no longer inline, they are files under js/. Ship them with the
# page, or every visitor gets a page with no behaviour.
SHIPPED_JS=""
if [ -d "$DIST_DIR/js" ]; then
  SHIPPED_JS="$(cd "$DIST_DIR" && find js -type f ! -name '.*' | sed 's|^|./|')"
  for f in $SHIPPED_JS; do
    mkdir -p "$WT/$(dirname "$f")"; cp "$DIST_DIR/$f" "$WT/$f"
  done
fi
# 28 Dec 2026: the directory's cards moved out of index.html into data/co-cards.json (the page went from
# 1.97 MB to 482 KB), and this script shipped site/, dist/co, dist/js and the sitemap but not dist/data -
# so data/co-cards.json 404'd on the live site, the rest of the directory never loaded, and a search fell
# back to a bare card. Ship the generated data with the page.
if [ -d "$DIST_DIR/data" ]; then
  SHIPPED_DATA="$(cd "$DIST_DIR" && find data -type f ! -name '.*' | sed 's|^|./|')"
  for f in $SHIPPED_DATA; do
    mkdir -p "$WT/$(dirname "$f")"; cp "$DIST_DIR/$f" "$WT/$f"
  done
fi
# 19 Dec 2026: the sitemap was never shipped, so its lastmod said 2026-12-18 through six deploys - two of
# them made on the 19th - and a new or removed company page never reached it. It travels with the page.
if [ -f "$DIST_DIR/sitemap.xml" ]; then cp "$DIST_DIR/sitemap.xml" "$WT/sitemap.xml"; fi


MISSING=""
for ref in $(grep -oE '(src|href)="[A-Za-z0-9_./-]+\.(webp|jpg|jpeg|png|svg|ico)"' index.html | sed -E 's/^(src|href)="//; s/"$//' | sort -u); do
  case "$ref" in http*|//*) continue ;; esac
  [ -f "$WT/$ref" ] || MISSING="$MISSING $ref"
done
if [ -n "$MISSING" ]; then
  echo "refusing to deploy: the page references assets that are not in the branch:$MISSING" >&2
  exit 3
fi
# Parity gate: every company page index.html links must exist in this commit, and any co/*.html the
# build no longer produces is removed from gh-pages, so a dropped page cannot stay live forever.
LINKED="$(grep -oE 'href="/co/[A-Za-z0-9._-]+\.html"' index.html | sed -E 's|href="/co/||; s|\.html"||' | sort -u)"
NOPAGE=""
for slug in $LINKED; do [ -f "$WT/co/$slug.html" ] || NOPAGE="$NOPAGE $slug"; done
if [ -n "$NOPAGE" ]; then
  echo "refusing to deploy: index.html links company pages the build does not produce:$NOPAGE" >&2
  exit 5
fi
# 16 Dec 2026 (deploy review): the case pattern below needs the shipped list on one line. SHIPPED_CO
# is newline-separated, so matching it directly deleted every page instead of only the dropped ones.
SHIPPED_SPACED=" $(echo "$SHIPPED_CO" | tr '\n' ' ') "
for f in $(cd "$WT" && ls co/*.html 2>/dev/null || true); do
  case "$SHIPPED_SPACED" in
    *" ./$f "*) ;;
    *) rm -f "$WT/$f"; git -C "$WT" rm --cached -q -- "$f" 2>/dev/null || true ;;
  esac
done
# 18 Dec 2026: the API data moved into Firestore behind a verified-company rule, so the public file
# must leave gh-pages in the same deploy that stops linking it.
if [ -f "$WT/data/suppliers.json" ]; then rm -f "$WT/data/suppliers.json"; git -C "$WT" rm --cached -q -- data/suppliers.json 2>/dev/null || true; fi
# 31 Dec 2026: the directory's cards moved into the page, so the build stopped producing
# data/co-cards.json - but the branch still carries the copy an older deploy put there, and the parity
# gate compares the build with the branch, so that one stale file kept the gate red on its own. The page
# no longer asks for it either. It leaves with this deploy.
if [ -f "$WT/data/co-cards.json" ]; then rm -f "$WT/data/co-cards.json"; git -C "$WT" rm --cached -q -- data/co-cards.json 2>/dev/null || true; fi
# 21 Dec 2026, his word: the supplier contact files must not be on the public host. They are out of the
# source tree in this commit, and the copies a previous deploy already put on gh-pages leave with it,
# because the page ships by adding files and never by deleting what the build no longer has.
if [ -d "$WT/sup" ]; then rm -rf "$WT/sup"; git -C "$WT" rm -r -q --cached -- sup 2>/dev/null || true; fi
git add index.html
if [ -f "$WT/sitemap.xml" ]; then git add sitemap.xml; fi
if [ -n "$ASSETS" ]; then git add -- $ASSETS; fi
if [ -n "$SHIPPED_CO" ]; then git add -- $SHIPPED_CO; fi
if [ -n "$SHIPPED_JS" ]; then git add -- $SHIPPED_JS; fi
# 30 Dec 2026: the 28 Dec change copied dist/data into the worktree but never staged it, so the data the
# page fetches stayed at whatever the branch already held. The Companies page now reads its 1,001 cards
# from data/companies-30dec.json, and an unstaged copy means the live page shows its load-failure line.
if [ -n "$SHIPPED_DATA" ]; then git add -- $SHIPPED_DATA; fi

# 30 Dec 2026: the page's data is a second file now, so the deploy fails loudly if a data file the page
# fetches is not in the commit, instead of serving a page that renders its load-failure line.
DATA_MISSING=""
for ref in $(grep -ohE 'data/[A-Za-z0-9_.-]+\.json' index.html js/*.js 2>/dev/null | sort -u); do
  if [ ! -f "$WT/$ref" ]; then DATA_MISSING="$DATA_MISSING $ref"; fi
  if ! git -C "$WT" ls-files --error-unmatch "$ref" >/dev/null 2>&1; then DATA_MISSING="$DATA_MISSING [not staged: $ref]"; fi
done
if [ -n "$DATA_MISSING" ]; then
  echo "refusing to deploy: the page fetches data that is not in this commit:$DATA_MISSING" >&2
  exit 7
fi
git -c user.name=pharmandi-bot -c user.email=bot@pharmandi.com commit -q -m "$MSG"
git log --oneline -1
git push "https://x-access-token:${GH_PAT}@github.com/mahmoudmesrega/pharmandi.git" HEAD:gh-pages

# 17 Dec 2026, his rule: a deploy moves main with it. gh-pages had run four days ahead of main, so
# everything deployed since 13 Dec sat outside the CI and the CodeQL that run on main. The same
# commit that is now served goes to main, and then this checks that main really holds it: if it does
# not, the deploy fails loudly instead of leaving the two apart again.
SOURCE_SHA="$(git -C "$REPO_ROOT" rev-parse HEAD)"
if ! git -C "$REPO_ROOT" push "https://x-access-token:${GH_PAT}@github.com/mahmoudmesrega/pharmandi.git" "$SOURCE_SHA:main"; then
  echo "DEPLOY FAILED: the page is on gh-pages, but main could not be moved to $SOURCE_SHA" >&2
  exit 6
fi
# 17 Dec 2026: main is protected - changes come through a pull request and five status checks - so a
# merge makes main a different commit from the source it deploys. The test is therefore that main
# CONTAINS the deployed source, not that it equals it: main may not be behind what is served.
REMOTE_MAIN="$(git -C "$REPO_ROOT" ls-remote "https://x-access-token:${GH_PAT}@github.com/mahmoudmesrega/pharmandi.git" refs/heads/main | awk '{print $1}')"
git -C "$REPO_ROOT" fetch -q "https://x-access-token:${GH_PAT}@github.com/mahmoudmesrega/pharmandi.git" main 2>/dev/null || true
if ! git -C "$REPO_ROOT" merge-base --is-ancestor "$SOURCE_SHA" FETCH_HEAD 2>/dev/null; then
  echo "DEPLOY FAILED: main ($REMOTE_MAIN) does not contain the deployed source $SOURCE_SHA" >&2
  exit 6
fi
echo "main contains $SOURCE_SHA, the commit gh-pages now serves"

# 19 Dec 2026: release/live-source sat three commits behind main three days running, so a deploy from it
# would have been a revert. This push is best effort: when it fails the ref keeps an older commit and
# nothing else notices, which is the state it was found in on 31 Dec (it held d92fa7d from 25 Dec while
# gh-pages served the build of fdc69c11). So the name CAN go stale, a check that reads it proves nothing
# until the deploy that wrote it printed the line below, and a failure here is the one thing to fix
# before the next deploy.
if git -C "$REPO_ROOT" push "https://x-access-token:${GH_PAT}@github.com/mahmoudmesrega/pharmandi.git" "$SOURCE_SHA:release/live-source" >/dev/null 2>&1; then
  echo "release/live-source now holds $SOURCE_SHA"
else
  echo "DEPLOY WARNING: the page is served, but release/live-source could not be moved to $SOURCE_SHA" >&2
fi
