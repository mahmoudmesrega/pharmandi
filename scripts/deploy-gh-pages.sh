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

cd "$WT"
cp "$PAGE" index.html
# 10 Dec 2026: this script shipped index.html alone, so a page that referenced a new image pointed at a
# file that was never published and the home page showed a broken-image glyph. Ship the site's files too,
# and refuse the deploy if the page references an asset that is not there.
SITE_DIR="$REPO_ROOT/site"
ASSETS=""
if [ -d "$SITE_DIR" ]; then
  ASSETS="$(cd "$SITE_DIR" && find . -type f ! -name 'index.html' ! -path './logos-review/*' ! -name '.*' | sed 's|^\./||')"
  for f in $ASSETS; do
    mkdir -p "$WT/$(dirname "$f")"
    cp "$SITE_DIR/$f" "$WT/$f"
  done
fi
MISSING=""
for ref in $(grep -oE '(src|href)="[A-Za-z0-9_./-]+\.(webp|jpg|jpeg|png|svg|ico)"' index.html | sed -E 's/^(src|href)="//; s/"$//' | sort -u); do
  case "$ref" in http*|//*) continue ;; esac
  [ -f "$WT/$ref" ] || MISSING="$MISSING $ref"
done
if [ -n "$MISSING" ]; then
  echo "refusing to deploy: the page references assets that are not in the branch:$MISSING" >&2
  exit 3
fi
git add index.html
if [ -n "$ASSETS" ]; then git add -- $ASSETS; fi
git -c user.name=pharmandi-bot -c user.email=bot@pharmandi.com commit -q -m "$MSG"
git log --oneline -1
git push "https://x-access-token:${GH_PAT}@github.com/mahmoudmesrega/pharmandi.git" HEAD:gh-pages
