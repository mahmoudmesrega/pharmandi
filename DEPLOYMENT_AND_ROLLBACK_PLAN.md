# Pharmandi — deployment and rollback plan

Nothing in this document has been executed. No production deploy was made by this audit.

## The rule that matters most

`main` and production diverged badly: for the site HTML, the Firestore rules and the upload Worker,
production was ahead of every branch. Until this branch merges, **a deploy from `main` is a
downgrade** — it would re-open PHM-002, PHM-007, PHM-014, PHM-015, PHM-016, PHM-017, PHM-029,
PHM-034 and PHM-039 in one step. Merge first, deploy second, never the other way round.

## Release contents

| Component | Source of truth on this branch | Identity |
|---|---|---|
| Site | `artifacts/gh-pages/index.html` | 968,954 bytes, sha256 `2194658f…1088a` |
| Rules | `firebase/firestore.rules` | this branch's file (23,571 bytes with the counter fix) |
| Upload Worker | `workers/pharmandi-upload/worker.js` | 19,620 bytes, sha256 `398fedcf…3dcb2` |
| Backup receiver | `workers/pharmandi-backup/worker.js` | unchanged |
| CI | `.github/workflows/{ci,codeql,firestore-backup}.yml` | this branch |

## Order of operations

1. **Merge the branch** through a pull request. CI must be green: syntax, rules compile, and the
   security suite (38/38, with the two documented residuals printed).
2. **Backup first.** Confirm last night's backup object exists (`GET /list` with a token) before
   touching rules.
3. **Deploy the rules** (`firebase deploy --only firestore:rules` from the merged commit) and run the
   read-only smoke check: anonymous read of `cvs` still 403, published ad still 200, a synthetic ad
   post in the emulator only.
4. **Deploy the Worker** only if its file changed. It does not change in this release; if it is
   redeployed, it must come from this commit, not from `main`.
5. **Republish the site** only if the HTML changed. It does not change in this release.
6. **Verify** with the checklist in SECURITY_TEST_RESULTS.md, live section.

## Rollback

- Rules: `git show <previous-commit>:firebase/firestore.rules > firebase/firestore.rules` and deploy.
  Keep the exported live ruleset (`03ed54f7…`) as the known-good file; it is the one this audit
  tested. Rollback cost is one deploy and no data change.
- Worker: Cloudflare keeps every deployed version; roll back in the dashboard to the version
  identified by sha256 `398fedcf…`. Do not roll back to anything built from `main` before the merge.
- Site: `gh-pages` keeps history; `git revert` the deploy commit and push. Pages rebuilds in about a
  minute.

## Known-good release to preserve

`gh-pages` `1dc85a0` (site 968,954 bytes), rules `03ed54f7…`, Worker `398fedcf…`. Tag them before
merging so the rollback target has a name.
