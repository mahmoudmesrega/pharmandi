# Pharmandi: package state, 28 Dec 2026

Branch `preview/homepage-2026-12-25`, tip `b8e6ad4b`. Nothing deployed. The live ruleset is still
`f66041d5-4ba9-4f7b-a1a9-79a5eca3f561` from 26 Dec; the prepared one is `9e3e1a2a-ea2d-4376-a144-3eb63b39abeb`,
compiled and unpublished. Production data untouched since the CV test rows were created and removed.

## Verdict

**C - not ready to launch**, by the brief's own rule, and for one reason only: the release is his decision and
nothing has been deployed or verified against the live site since the branch work began. Everything that can
be settled without him is settled or has a test behind it.

## What is proved, with the numbers

| Area | State | Evidence |
|---|---|---|
| Directory weight | 205.5 KB -> 97.0 KB gzipped, all 1,002 company links kept in the served HTML | build output, `dist/index.html` |
| Nodes | 36,350 -> 9,348 | same |
| Full build | runs end to end in stages: 36 visible cards + 966 as data, 1,002 pages, 0 cards without a page, 1,002 linked, sitemap 1,005 / 1,002 company pages | `--stage` run this window |
| Build cost | clean copy 100.3 s, incremental warm 0.08 s | per-stage timings |
| CV access, real rules | 12/12 cases: seal opens, blue does not, suspended does not, applicant reads own, stranger and signed-out refused, admin reads all | `firebase/cv-acceptance-matrix.mjs` |
| CV delete | cross-account refused; owner's delete accepted with the counter down exactly one; replay refused | same matrix |
| Claims, caps, cap requests | 19/19: own-name creation, no self-approval, admin-only moderation and listing, AUD-08 reset hole closed | `firebase/claims-acceptance-matrix.mjs` |
| Job ads | a job must be bound to the poster's own sealed company page; no account can attach to another's card; a suspended sealed company is refused; marketplace ads unchanged | `tests/job-posting-binding.test.mjs` + two emulator cases |
| Repo hygiene | gate green on a clean checkout, and still fires on a planted key | fresh clone, exit 0 then exit 1 |
| Unit suite | 195 pass, 0 fail | `npm test` |

## What is open, and why

1. **One unexplained evaluation error in the ad-create rule.** A minimal ad create returns 403 with an
   "evaluation error" rather than a plain denial, after the counter reads were guarded. It is not a denial and
   it is not yet identified; the bisect plan is in the evidence file. Consequence: "a sealed owner posts a job
   and it is accepted" is not yet proved end to end, so AUD-20/AUD-23 stay open on evidence even though the
   rule now says what his rule says.
2. **The two questions in `APPROVAL-QUESTIONS.md`**: whether email verification for API reads stays implied by
   the seal or becomes explicit in the rule, and what happens to a company's pages, listings, CVs and job ads
   when a subscription-derived seal lapses.
3. **Ownership is a statement, not a migration.** Production holds zero `companies` documents with
   `approvedUid`, one `companyOwners` row and no conflicts - and that one row belongs to the test company that
   is scheduled for deletion. After cleanup the counts are 0, 0, 0. Model B is what the branch implements and
   what the approval path writes (`site/index.html:10682-10683`, one batch: the page document and the owner
   row).
4. **The release gate itself.**

## Test artefacts still to delete, when he says

The test company `masragawy-test` (page, owner row, card, claim), the four QA accounts, the claims created for
testing, and the local preview files. The auditor's pending `abg-pharma` claim is left alone.

## What he is being asked for

1. The release: nothing goes live without his word, and that includes the rules change that narrows CVs to the
   Gold Seal and the new job-ad binding.
2. The two answers above.
3. Confirmation that the test artefacts can be deleted now.
