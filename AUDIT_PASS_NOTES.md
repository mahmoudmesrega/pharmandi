# 17 Dec 2026, the audit pass he approved ("صلحهم")

State when this note was written: branch `feat/claim-verify-dashboard`, commits
`fe04c5c5` (flags, French, claim heading), `f2d1e940` (rules + free-domain suite),
`cd3de085` (deploy script moves main). Pushed. **Nothing from this pass is deployed.**
Live = package 3, source `461654d7`, gh-pages `5c396db2`. main = `461654d7`.

## Done
- Palestine flag: `country_code: PS` on the two records, `site/flags/ps.svg` added, and
  `company-pages/template/preview_page.py` no longer defaults a missing code to Egypt.
- Pharmaghreb `country_code` DZ -> TN.
- French -> English: Sothema, Pharmaghreb, Groupe Laprophan (one_line_en; Laprophan's whole
  about_en was French).
- Claim heading: the name slot is hidden until a company resolves (`site/index.html`).
- Rules: `freeMailDomain()` in `firebase/firestore.rules`, tested 8/8 by
  `firebase/claim-free-domain-test.mjs` (run with `RULES_FILE=rules-free.rules` and the
  firebase binary at `/tmp/emu/node_modules/.bin/firebase`, config `firebase.json`, port 8085).
- Deploy script pushes the source commit to main and reads it back; exits 6 if main != source.

## Still to do
1. **Six missing descriptions**: October Pharma, Marcyrl, SEDICO, AUG Pharma,
   Shanghai Pharmaceuticals (SPH), Life Trade. Each record has `contact.site`; write a
   one-line `one_line_en` + `one_line_ar` from the company's own site, add the source to
   `sources`, no invented content. `life-trade-egypt` also has no page (build says so).
2. **Five white logos render blank** (Amoun, Esteve, STADA, Uhlmann, Zambon). The surface is
   already recorded as `dark` / `white_ink: true` in `company-pages/assets-logo-surface.json`,
   and the co pages read it, so the blank tile is on the **home cards**: find the card build
   path (not `scripts/build-site.mjs`; likely `company-pages/template/build.py`) and make the
   card honour the same surface decision, or render white artwork on the navy tile.
3. **Two Facebook icons**: Orchidia and Bilim. `BAD_LOGO` in `scripts/build-company-pages.mjs`
   filters them for the co pages, but the home cards are built elsewhere and still embed
   `companies/orchidia-...-logo.webp` and `companies/bilim-i-la-logo.webp`. Fix at the manifest
   level (`site/companies/manifest.json`) so both paths drop them and the card shows initials,
   and delete the two files from `site/companies/` + `artifacts/gh-pages/companies/`.
4. **Two more wrong logos to look at by eye**: NPI's file came from `npioman.om/.../elixir.jpg`
   (an ELIXIR mark) and United Pharmatek's from `americares.org/globalassets/logo-color.png`
   (Americares). Hosokawa Alpine and Rich Packing came from their own sites, so the audit's
   "TEAM23" and "trade-fair photo" claims are not supported by the source URL - check the
   pixels before changing them.
5. **index.html.orig**: delete it in the gh-pages worktree `/tmp/gp` in the same deploy commit.
6. Then: `npm run build`, copy `dist/index.html` + `dist/co/` + `dist/flags/` into
   `artifacts/gh-pages/`, `node scripts/check-build-parity.mjs`, commit, push
   `HEAD:release/live-source`, wait for CI green, deploy gh-pages with
   `GH_PAT=... GH_WORKTREE=/tmp/gp bash scripts/deploy-gh-pages.sh /tmp/cv/dist/index.html "<msg>"`
   (the script now also moves main), then deploy the rules with
   `node scripts/deploy-rules.mjs deploy firestore` (needs the Firebase SA file written by
   `tools vault write-file --name 'Firebase service account (pharmandi deployer)'`).
7. Screenshots owed: the two Palestinian company pages + Pharmaghreb with the right flags
   (live), one fixed French card (live), and the rules test output.
8. Delete the PAT and SA key files from `/home/sandbox/.vault/...` afterwards and say so.

## 17 Dec, later: the deploy gate (read this before the next deploy)
- The rules ARE deployed: 773d9b4d live (replaced 7182cece, which replaced 6371e8bd).
- The site deploy of `f2186b14` is blocked, twice over:
  1. CI (`ci.yml`) only runs on `push: branches: [main]` and on pull requests, so a push to
     `release/live-source` produces no run, and `check-ci-green.mjs` correctly refuses.
  2. `workflow_dispatch` is refused: the deploy PAT answers 403 "Resource not accessible by
     personal access token" - it has no `actions: write`.
  3. `main` carries a repository ruleset: "Changes must be made through a pull request" plus five
     required status checks. A direct push is rejected (GH013). The earlier fast-forward to
     `461654d7` worked only because that commit already had a green CI run and its checks recorded.
- So the route is a pull request from `feat/claim-verify-dashboard` into `main`: the PR run supplies
  the checks, and merging satisfies the rule. Two consequences:
  a. a merge (or squash) makes `main` a different sha from the deployed source, so the deploy
     script's "main == source" check must become "main contains the source commit"
     (`git merge-base --is-ancestor <source> origin/main`), or it will fail on every deploy;
  b. merging into `main` is a change to his repository under his own rule - it needs his word.
- Alternative if he prefers no PRs: a PAT with `actions: write` and a rule that lets the bot push
  a fast-forward to `main`. That is his decision, not mine.
