# Deploy runbook - cut/seal-dashboard at 98b1fcbd

His word given 28 Dec (relayed 12:57): deploy exactly that cut to production, plus the data clear of the
blank profile fields on the test company. Nothing else rides along: no rules change, no job-ad clause, no
API gate, no CV gate.

## Route (the only one that exists in the repo)

`scripts/deploy-gh-pages.sh <page> "<message>"` with `GH_PAT` in the environment and a gh-pages worktree
at `/tmp/gp`. It pushes to `gh-pages`, then moves `main` and `release/live-source` to the same source commit.

## Order

1. `git -C /workspace/pharmandi checkout cut/seal-dashboard` and confirm the tip is 98b1fcbd.
2. Build the tree we stand in: `node scripts/build-site.mjs` (named stages; the full build, not a partial).
   The page that gets pushed must be the build of HEAD - `check-page-from-head.mjs` refuses it otherwise.
3. Data clear first or after: clear the blank `nameAr` / `nameEn` on `companyProfiles/masragawy-test` so the
   dashboard opens on real values. This is a data change, not a code change, so it does not touch the cut.
4. `/tmp/gp` must be a checkout of `gh-pages` at the current remote tip. Then:
   `GH_PAT=... scripts/deploy-gh-pages.sh dist/index.html "Cut: seal, claim hiding, dashboard prefill"`
5. Read the exit code. 0 = served and main moved. 4 = CI not green for HEAD. 6 = served but main not moved.

## Gates that can refuse, and what each means

- **predeploy-check.mjs**: the page's own JavaScript must parse.
- **check-page-from-head.mjs**: the page must be the build of the commit we stand on. This is why the
  deploy runs from the cut branch, not from the preview branch.
- **check-ci-green.mjs 98b1fcbd**: a green CI run must exist for that exact commit. If the cut has no green
  run, this refuses with exit 4. `DEPLOY_SKIP_CI_CHECK=1` bypasses it, and that is a gate override - his
  decision, not mine. Check this BEFORE starting, so the run does not stop halfway.
- **asset and co/ parity**: index.html may not reference an image or a company page the build does not
  produce.

## Known consequence to state plainly

The script pushes the deployed source commit to `main`. `main` is protected (pull request plus five status
checks), so that push can be rejected: the page would then be live on gh-pages while `main` stays behind,
and the script exits 6 saying so. If that happens the deploy is real and the branch move is the follow-up,
reported as such rather than as a clean success.

## After the deploy - the five checks he asked for, in a fresh session

1. The sealed company's public page shows the yellow seal.
2. The claim box is gone from it.
3. The dashboard opens with the record's values; a changed line saves, survives a reload, and appears on
   the public page.
4. A second account still cannot edit.
5. The homepage is what it was, apart from the search fix.

Prove the served bytes, not the build: fetch with a unique query string and compare against the gh-pages
artifact. Cloudflare rewrites the live HTML (email obfuscation, mailto), so build-vs-CDN is not an honest
comparison; build-vs-gh-pages is.

## State at the time of writing

Nothing deployed. Preview branch at 1d0aed5f (probe plus its baseline committed). Cut untouched at
98b1fcbd. Live ruleset still f66041d5-4ba9-4f7b-a1a9-79a5eca3f561. No ruleset published.


## Deploy-order rule (28 Dec 2026, from the adCaps finding)

The rules and the page move together, always. The branch rules once demanded an `ad` field the live page does
not send, so rules-first would have refused the first ad of every company while an old page was cached, and
page-first would have written a shape the old rules refuse. The transition shapes are now accepted in both
directions; that does not remove the rule, it only widens the window. Any deploy that carries a rules change
carries the page that writes the new shape in the same release.
