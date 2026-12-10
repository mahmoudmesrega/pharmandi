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

cd "$WT"
cp "$PAGE" index.html
git add index.html
git -c user.name=pharmandi-bot -c user.email=bot@pharmandi.com commit -q -m "$MSG"
git log --oneline -1
git push "https://x-access-token:${GH_PAT}@github.com/mahmoudmesrega/pharmandi.git" HEAD:gh-pages
