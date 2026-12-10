# PHARMANDI — Baseline and repository reconciliation

Phase Zero deliverable for the mission *PHARMANDI — Master Remediation, Security Hardening & Launch Readiness* (owner message of 10 Dec 2026, 06:58 EET).

Branch: `remediation/audit-2026-12`, cut from `origin/main` `7627c30`. Nothing pushed. No production object was written, deployed or deleted to produce this document.

All values below were read live between 06:58 and 07:05 EET on 10 December 2026. Where the audit's historical pin and this reading disagree, both are shown and the reading governs. The audit's historical pins are recorded in §12.

Status vocabulary used here is the mission's eight values only.

---

## 0. The five Phase Zero questions, answered in one line each

1. **Repository state.** `main` is `7627c30` (two commits above the PR #12 merge), `gh-pages` is `8925fba`. Both read live.
2. **Exact reason build-parity fails.** The repository holds two copies of the page that differ by 30,265 bytes, and the CI guard compares only those two, never production. Measured failure, three causes: §4.
3. **Drift.** Production is ahead of the repository in three places: the Firestore rules (a whole generation), the upload Worker (76 diff lines), and the page (two deploys). §5.
4. **Source material.** The four documents the parent supplied are present. The mission's `sections/` (5 files) and `deliverables/` (14 files) are absent. Of 166 scoped items, 103 exist only as an ID inside a range sentence. §6.
5. **Patches 01–04.** Three patch files exist, four are referenced, and none applies to current `main`. None was applied. §8.

---

## 1. Current state, as measured

| Object | Value | How it was read |
|---|---|---|
| Repository `main` | `7627c303467fb49f86cf7d490a53ca2b7d5fa24a` | `git rev-parse origin/main` |
| `main` parents | `0b69a9f621aea691c1b3a0fe335c69f17957f5db` (restore-drill record) on `db4a69b47d4640a78f1d907f5a99f379f0402489` (PR #12 merge) | `git log` |
| `gh-pages` (production branch) | `8925fbad3e4063d08dddfa3937d7ad73320e8402` | `git rev-parse origin/gh-pages` |
| Previous `gh-pages` commits | `18142a3b73d36e5ff4aaa98b0cd2136bcd64391d` (the broken CV page), `b1e3b3b24496d7f5fca11d677530adef013909c7` (last page before the two CV deploys) | `git show` |
| Source page `site/index.html` | 1,001,300 bytes, sha256 `1531cbd49a33d41f64a0ab040d9ac6e4a10a734721cdd38f957dbfc098c71e6d`, md5 `35bfb576616ba563704a2b3b2706e4d6` | `sha256sum` |
| Committed "served copy" `artifacts/gh-pages/index.html` | 971,035 bytes, sha256 `ede6a0494b85263c71e294a00529c1bce10925d93861764a785f721b0b943cb8`, md5 `ec267b7c790ebab40df574bcb7080955` | `sha256sum` |
| Build output `dist/index.html` | 1,001,300 bytes, sha256 `1531cbd4…` (identical to `site/`) | `node scripts/build-site.mjs` |
| Page on `gh-pages` `8925fba` | 1,005,740 bytes, sha256 `a913e836afd37c5836ad51a63ab967b9df119b19de74741fd638bc2a8f3e9832`, md5 `22fa22acda2c9808bb3838e37d34b01a` | `git show 8925fba:index.html` |
| Page on `gh-pages` `18142a3` | 1,011,075 bytes, sha256 `2cec10d17ca8c2f963298884a3121faf4c3ccb2f0b2117a71685bf5f4f692b58` | `git show 18142a3:index.html` |
| Page on `gh-pages` `b1e3b3b` | 1,001,300 bytes, sha256 `1531cbd4…` (byte-identical to `main`'s source page) | `git show b1e3b3b:index.html` |
| Live page as served through Cloudflare | 1,006,231 bytes, sha256 `c2022f1bac0e6c41f38afb98203a5cd6e1ff0bf2a797f0af0ea3a918ebd84be0`, md5 `50054ebcf5acca7d9fa6965aa9738415` | HTTPS GET of `https://pharmandi.com/` |
| Firestore rules in the repository | 26,212 bytes, sha256 `7f6ee55e0ff91be663fd5037463b1f32fe8399355b4b9edf335236a8e90c1c9d`, 448 lines | `git show HEAD:firebase/firestore.rules` |
| Deployed Firestore ruleset | id `89249aae-c8ab-40a3-a8a0-e3b018223c7f`, 32,047 bytes, sha256 `a4a853f1aeda4b92e2384b6c3c73878f9f61f8f5870d738679897abe66f6b2ba`, updateTime `2026-12-09T20:16:11Z` | Firebase Rules release read |
| Deployed upload Worker | `pharmandi-upload`, 21,244 bytes, sha256 `e74eb5d55010be7b0e956fe080d8da8b5400628f38f2b9e63780eb56e618f424` | Cloudflare API, script body |
| Deployed backup cron Worker | `pharmandi-backup-cron`, 4,250 bytes, sha256 `2cef05abd3d761e1246eddf77dfae10b7571e32fc3dcff375507ddd08687f288` | Cloudflare API, script body |
| Deployed backup receiver Worker | `pharmandi-backup-receiver`, 6,200 bytes, sha256 `afa1fb90aac2dc22fb7951d51bc13b9b5c2cc87357b4fe8ebda23fe762be8c56` | Cloudflare API, script body |
| Deployed CV backup Worker | `pharmandi-cv-backup`, 3,926 bytes, sha256 `ea35f26f70754becc504c73bf0000f446650dbef24c34fd472a00cca4bddee73` | Cloudflare API, script body |

**On the ruleset id.** The audit register's PH-06 body still names `07625c76` at 30,231 bytes. That id is withdrawn: it came from a message, not from a read of the release, and the release points at `89249aae` at 32,047 bytes. The register's own status note carries the correction. This document cites `89249aae` only, and no other document I produce will cite `07625c76`.

---

## 2. Comparison matrix

| Comparison | Left | Right | Result |
|---|---|---|---|
| `main` vs `gh-pages` | source page 1,001,300 (`1531cbd4…`) | tip page 1,005,740 (`a913e836…`) | **Differ.** `main`'s page equals `gh-pages` at `b1e3b3b`, not at the tip. `main` is two page deploys behind production. |
| `main` vs live frontend | 1,001,300 | 1,005,740 in the branch, 1,006,231 served | **Differ.** 53 insertions, 6 deletions, all in the CVs section: the list/cycle toggle, the rectangle buttons, Arabic right alignment. The served copy is +491 bytes over the branch copy from Cloudflare Email Obfuscation, which is the known constant and holds at both snapshots. |
| Source vs published artifact (inside the repo) | `site/index.html` 1,001,300 | `artifacts/gh-pages/index.html` 971,035 | **Differ by 30,265 bytes.** This is the parity failure. |
| Repo rules vs deployed rules | 26,212 bytes | 32,047 bytes | **Differ by 5,835 bytes and a generation of features.** `cv_stats_private`, `reqDay`, `RES-2`, `dayStart`, the typed company and the poster `ad.delete` branch exist in the deployed ruleset and nowhere in `main`. |
| Upload Worker source vs deployed | repo `workers/pharmandi-upload/worker.js` 19,620 bytes, sha256 `398fedcf…` | deployed 21,244 bytes, sha256 `e74eb5d5…` | **Differ, 76 diff lines.** The deployed carries the contention fix: `RESERVE_TRIES` 8 → 20 with a jittered pause, and a single-object reservation that drops the count on day rollover. The fix exists only in production. |
| Backup cron Worker source vs deployed | repo 4,249 bytes | deployed 4,250 bytes | **Identical except a trailing newline.** Not a drift risk. |
| Backup receiver source vs deployed | repo `workers/pharmandi-backup/worker.js` 6,200 bytes | deployed `pharmandi-backup-receiver` 6,200 bytes | **Byte-identical**, sha256 `afa1fb90…`. |
| CV backup Worker source vs deployed | repo `workers/pharmandi-uploads-mirror/worker.js` 5,041 bytes, sha256 `4c5f4bcf…` | deployed `pharmandi-cv-backup` 3,926 bytes | **No byte-identical source in the repository.** The closest file differs. |

---

## 3. Branch state

- `remediation/audit-2026-12` is cut from `origin/main` `7627c30`, working tree clean, no commits yet, nothing pushed.
- Correction of my own error, recorded because it affects reproducibility: the branch was first cut from `db4a69b`, which is two commits behind `origin/main`. It was reset to `7627c30` before this document was written. No work was lost, because no commit had been made.
- `main` and `gh-pages` are untouched. No force-push, no history rewrite, no production write, no deploy.

---

## 4. The exact reason build-parity fails

Three layers. The first is the failure CI reports; the other two are why it is the wrong guard for the mission's criterion.

**4.1 Two copies of the page inside the repository disagree.** `scripts/check-build-parity.mjs` builds `dist/` from `site/` and compares every file with the committed `artifacts/gh-pages/`, which its own comment calls "the reviewed copy of what GitHub Pages serves". On `main` today:

```
$ node scripts/check-build-parity.mjs
differs from the served copy: index.html (1001300 bytes built, 971035 served)
1 file(s) in artifacts/gh-pages do not match the build. The source tree has drifted from what is served.
exit 1
```

The committed copy is 30,265 bytes smaller than the source: it is an older generation of the page, from before the CV rectangles, the admin CV list, buying without a subscription and the admin ad view.

**4.2 The guard never reads production.** It compares two files inside the same commit. A commit where both copies are equally stale passes. That is how `main` looked internally consistent while production moved twice underneath it: `18142a3` then `8925fba`, neither of which touched `main`. Today the artifact CI calls "the served copy" is 34,705 bytes away from what actually serves (971,035 against 1,005,740).

**4.3 Deployment does not go through the guard.** The page deploys were pushes to `gh-pages` directly. Nothing in CI stands between a hand-edited `index.html` on that branch and the public site, which is how a page writing a `photo` key the rules reject reached production on 9 December.

**What closes the mission's "CI build-parity is green" criterion**, in order: regenerate `artifacts/gh-pages/index.html` from the current source so the in-repo invariant holds; add a step that fetches the live page and compares it after normalising the 491 bytes of Cloudflare obfuscation, or make the deploy publish only the built artifact; and route deploys through PR plus CI. The first is a repository change I can make on the branch. The second and third are release-governance changes that need the owner's approval, and this mission forbids deploying them.

---

## 5. Drift analysis: production is ahead of the repository

| Feature | In the deployed ruleset / Worker / page | In `main` | Evidence |
|---|---|---|---|
| PHM-040, the poster's own `ad.delete` audit branch | yes | no | deployed ruleset; repo rules have no such branch |
| PHM-042, `dayStart` proved against the server clock | yes | no | deployed ruleset |
| PHM-043, company typed on the ad | yes | no | deployed ruleset |
| RES-2, `cv_stats_private` and its proof functions | yes | no, zero occurrences | deployed ruleset |
| `reqDay` counter | yes | no, zero occurrences | deployed ruleset |
| Upload Worker contention fix (NEW-6, 9 Dec) | yes, `RESERVE_TRIES` 20 with jitter | no, still 8 | 76 diff lines |
| Page: four approved CV changes (cycle toggle, rectangles, RTL) | yes | no | `8925fba` diff against `b1e3b3b`: 53 insertions, 6 deletions |
| Page: photo field removed | yes, gone | no | same diff |

Consequences, unchanged from the audit and confirmed here:

1. **The repository cannot be used to reason about production.** A review, an audit or a CI run against `main` describes a system nobody is using. Every statement in the register of the form "the rules do X" is a statement about the repository until the deployed text is in the tree.
2. **A page deploy can silently break a journey.** That is what happened on 9 December and it was not caught by anything.
3. **Rollback is unpaired.** Rolling the page back and rolling the rules back are independent acts with no record of which pair was ever known to work together.
4. **New risk this pass adds.** The deployed upload Worker's contention fix would be lost by any deploy made from the repository, because the repository does not contain it. Deploying the upload Worker from `main` today would be a regression.

What the drift is *not*, measured so the register is not overstated: the backup receiver and the backup cron Worker are effectively in the repository (byte-identical, and identical but for a trailing newline). The drift is the rules file, the upload Worker, and the page.

---

## 6. Source material: what is present, what is missing, and what that costs

### 6.1 Present

| Document | Size | What it actually contains |
|---|---|---|
| `PHARMANDI_EXECUTIVE_AUDIT_REPORT-9b6cb3ca.md` | 8,987 bytes | Verdict C, the central drift finding, a 12-row findings table (PH-01…PH-12), area readiness, the brief's 14 questions, limits |
| `PHARMANDI_COMPLETE_VULNERABILITY_REGISTER-ddc2ba2e.md` | 16,855 bytes | The 12 findings in full (category, severity, component, evidence, repro, impact, fix), the 18-probe live verification table against ruleset `89249aae`, and the withdrawn-id correction |
| `PHARMANDI_PUBLIC_LAUNCH_READINESS_CHECKLIST-f9eed777.md` | 5,469 bytes | Gates G1–G14 plus security, data, functionality and operations tables |
| `PHARMANDI_ARCHITECTURE_MAP-cfb7efcb.md` | 6,416 bytes | Hosting and delivery, identity and roles, data model, build and deploy path |

Total 37,727 bytes.

### 6.2 Missing, as the mission names it

- `sections/01-architecture-state.md` through `sections/05-privacy-backup-infra.md` (5 files)
- all 14 files under `deliverables/`
- "existing vulnerability registers and remediation packages" as separate artefacts

### 6.3 What that costs, counted rather than asserted

The mission scopes 166 items across nine families, plus D1–D11. I extracted every `<FAMILY>-NNN` token from the mission text with the scope range lines removed (lines matching `X-001 through X-0NN`), unioned with the four documents, and compared against each family's stated range.

| Family | Scoped | Appears with at least a one-line description | Appears only as an ID inside a range |
|---|---|---|---|
| PHM-001…062 | 62 | 38 | 24 |
| QA-001…020 | 20 | 16 | 4 (QA-011, 014, 015, 016) |
| BIZ-001…015 | 15 | 9 | 6 (BIZ-007, 008, 010, 012, 013, 014) |
| UX-001…020 | 20 | 0 | 20 |
| SEO-001…008 | 8 | 0 | 8 |
| PERF-001…006 | 6 | 0 | 6 |
| PRIV-001…012 | 12 | 0 | 12 |
| BKP-001…011 | 11 | 0 | 11 |
| INFRA-001…012 | 12 | 0 | 12 |
| **Total** | **166** | **63** | **103** |

PHM items with no description anywhere: PHM-004, 005, 006, 007, 008, 012, 013, 014, 015, 020, 023, 026, 027, 028, 030, 032, 033, 034, 035, 037, 038, 039, 051, 054. PHM-009 and PHM-010 are among the 38 that are named, but the mission forbids defining them, so they stay NOT VERIFIED.

Reading of the table, stated plainly so it is not overstated in either direction:

- For 103 items there is no per-item finding record in this environment: no severity, no evidence, no file and line, no reproduction, no recommended fix. The mission forbids inventing their contents, so each enters the register as NOT VERIFIED with the missing source named, and each is assessed fresh from the code and the deployed objects, with the assessment labelled as mine rather than the audit's.
- For UX, SEO, PERF, PRIV, BKP and INFRA the mission does carry thematic bullets without IDs (for example the PRIV section's five requirements, the BKP section's fifteen). The work is therefore definable even though the IDs are not. What is lost is the audit's own evidence, severity and fix for each ID.
- 63 items have a one-line description at best, never the full finding record the mission requires before changing anything.

---

## 7. Reconciliation: the audit's findings against the repository

The register carries 12 findings, PH-01…PH-12, proven by 18 emulator probes against ruleset `89249aae` using the payloads the served page actually builds. Those probes are the audit's; I have not re-run them in this pass (§11).

Rule applied throughout: where a probe result and a repository reading disagree, the probe result wins, and this document says which one it took.

| ID | Title | What the probe established (audit) | Repository reading | Status in this baseline |
|---|---|---|---|---|
| PH-01 | CV submission refused by the rules | probe 7 DENY with the page's payload; probe 8 ALLOW once `photo` is gone | the page no longer writes `photo` (`8925fba`) | Fixed in production at `8925fba`. Kept open as the proof of divergence, not as a live outage. |
| PH-02 | 500 KB photo inside two records | page-level, describes `18142a3` | field is out of the served page | Not a live defect. It is the reason the photo feature is parked until rules and page move together. |
| PH-03 | CV access gate wider than the owner's rule | probe 16 ALLOW for any `verified:true` account; no badge concept in the deployed ruleset | repo `verifiedCompany()` has no plan or badge check either | Confirmed live, and wider than the owner's stated rule. The owner has decided the target shape (§9). This is the gate to build as one paired rules plus frontend change, held on the branch. |
| PH-04 | Owner cannot delete their own ad | probe 6 ALLOW: the deployed audit rule has the poster branch | repo has no such branch, and the page hides the failure | Does not apply to production. A divergence item. Any fix must not be deployed blindly, because production already has the other half. |
| PH-05 | Daily caps bypassable with a client day | probe 4 DENY (ad cap proved against the server clock); probe 10 ALLOW with 2099-01-01 (record counters) | repo counters trust the client day string | Narrower live than the title suggests: the ad cap is closed, the four record counters (`planDay`, `appDay`, `cvDay`, `reqDay`) are not. |
| PH-06 | Deployed ruleset and Worker not in the repository | sizes and hashes | confirmed and sharpened: rules a generation behind; upload Worker 76 diff lines behind; backup receiver and cron Worker effectively present | Confirmed. Drift is narrower than "no Worker source exists": rules file, upload Worker, page. |
| PH-07 | Behaviour suite red on a stale payload | executed: 51 pass, 4 fail on `main` | `firebase/test.mjs` still writes `counters/pendingGlobal` with no `ad` field | Confirmed by execution. |
| PH-08 | Backup integrity recorded, never verified | repository source: the receiver stores `x-content-sha256` as metadata and never compares it; static `BACKUP_TOKEN` still accepted | the deployed receiver is byte-identical to the repo file | Confirmed in the repo's own code, so the defect is ours to fix, not a production-only artefact. |
| PH-09 | Deleting a CV leaves the R2 object | page plus Worker source | same | Confirmed. |
| PH-10 | Visit counter accepts any day id | repository rules | same | Confirmed. |
| PH-11 | Company contact addresses in plain text | live site: 222 distinct, 109 `info@`, 29 `sales@` | I re-measured the served page: 221 distinct case-insensitively, 222 case-sensitively, `info@` 109, `sales@` 28, `contact@` 9 | **Reconciled, not conflicting.** The two counts differ only by letter case: one address appears in two cases and five addresses have mixed-case local parts (`BD@`, `HR@`, `Careers@`, `Ask@`, `Pharmandi9@`). The case-insensitive 221 is the honest count of distinct inboxes. Content decision for the owner (D-series). |
| PH-12 | No staging environment; restore unproven | live probes: staging hosts 404, no staging database | `0b69a9f` records a drill I have not reproduced | Unverified and blocked. Owner action: a non-production database. |

**One further reconciliation.** The audit states the live homepage was "approximately 1,011,566 bytes and matched the `gh-pages` artifact at the audit snapshot". That was `18142a3`: 1,011,075 bytes in the branch, 1,011,566 served, the +491 difference being Cloudflare obfuscation. It no longer matches, because `8925fba` removed the photo field: 1,005,740 in the branch, 1,006,231 served. The +491 constant holds at both snapshots, which is what makes a live-page parity check implementable.

**One documentation defect in the audit's own register**, reported rather than edited: the PH-06 body still cites the withdrawn ruleset id and its 30,231-byte size. The register's status note corrects it. The original audit documents are historical evidence and are not edited by me.

---

## 8. Patches 01–04: decisions

Three patch files exist. The mission refers to four. None applies to current `main`, and none was applied.

| File | Size | `git apply --check` against `7627c30` | Decision |
|---|---|---|---|
| `0001-Security-append-only-admin-audit-trail-PHM-019-85dac69a.patch` | 34,822 B | fails at `SECURITY_CONFIGURATION_REQUIRED.md:9` | **Discard.** Its content is already on `main` as `c6938ba` (the admin audit trail), and that commit is what introduced PH-04's denial. Keep the finding, not the patch. |
| `0001-Security-enterprise-pre-launch-assessment-twelve-del-00f366c4.patch` | 156,399 B | fails at `BACKUP_AND_RECOVERY_RUNBOOK.md:1` | **Discard as a patch.** Mine it for report material only; it is an assessment deliverable, not a code change. |
| `retention-and-deletion-dc62b01e.patch` | 100,905 B | fails at `.github/workflows/ci.yml:84` | **Discard as a patch.** The retention and deletion requirements are re-derived from the finding against the current workflow files. |
| patch 04 | not present | cannot be checked | **Not assessable.** Recorded as a missing source; if the owner has it, it needs to be supplied before it can be judged. |

Why all three fail: each was cut against an older tree, and the three files they touch have all moved. `ci.yml` was rewritten in the PR #12 merge; the two Markdown files were replaced by the current security documentation. This matches the audit's own note that the four patches are "overlapping, stale, and not safely applicable as-is".

Rule I applied: never apply blindly, never rewrite history to make a patch fit, and record every discarded change (above).

---

## 9. Owner decisions

Only three definitions exist in the material I hold:

- **D1** the CV-URL / token-leak inventory and quarantine decision.
- **D2** pricing and currency.
- **D4** public versus gated supplier directory.

D3 and D5–D11 are not defined anywhere in the mission text or the four documents. The mission forbids inventing them, so they are recorded as OWNER ACTION REQUIRED with the missing source named, and they cannot be worked until the source is supplied.

**One decision is already made and it governs the CV gate work** (owner, via the parent at 06:59): Basic gets no CV access at all; Premium is the plan he grants the badge to himself; during the trial a badged company may open a CV and an unbadged company may not; he chose the tighter reading when the wider one was offered. Build to that as one paired rules and frontend change, held on the branch, not deployed.

---

## 10. First ten tasks

| # | Task | Phase | Gate or criterion it serves | Blocked |
|---|---|---|---|---|
| 1 | This baseline document | Zero | Phase Zero deliverable | no |
| 2 | PHM-001 dry-run inventory (counts, no URL opened) | One | PHM-001, D1 input | no |
| 3 | PHM-056 write-batch reconciliation against the deployed `hasOnly` lists, with the page's own payloads | Two | PHM-056, G1, G3 | no |
| 4 | Export the deployed ruleset and the four Worker bodies into the repository as reference objects | Two | PH-06, G1, G2 | no (branch only, no deploy) |
| 5 | Regenerate `artifacts/gh-pages/index.html` from `site/` | Zero | "CI build-parity is green" | no (repo only) |
| 6 | Add a live-page parity check, or a deploy that publishes only the built artifact | Zero | "Deployment is controlled through reviewed PRs and CI" | needs owner approval to change the deploy path |
| 7 | Fix the behaviour suite's stale payload so `main` is 55/0 | Three | PH-07, G13 | no |
| 8 | Build the paired CV gate change (rules plus frontend) and hold it on the branch | One | PH-03, G6, the owner's decided shape | build yes, deploy no |
| 9 | Prove the day against the server clock in the four record counters, with emulator tests using the page's payloads | Two | PH-05, G7 | no |
| 10 | Backup receiver digest verification and static-token removal; the restore drill question | Four | PH-08, G11, G12, PH-12 | code no; restore needs a non-production database (owner action) |

---

## 11. What this document does not establish

- No live authenticated browser pass, no mobile or accessibility pass, no load test, no restore. The audit's §7 limits stand unchanged.
- No staging project exists, so nothing here is staging-validated.
- The audit's 18 emulator probes are reported as the audit's, not re-run by me in this pass. The emulator's viability in this environment is untested.
- No production write, deploy, restore, credential rotation or record access. All production reads were release and API reads of deployed artefacts.
- 103 of 166 scoped items have no per-item source (§6.3). Their assessments will be mine, labelled as such, not the audit's.

---

## 12. Historical audit pins, for the record

The audit pinned `main` at `7627c30`, `gh-pages` at `18142a3`, the live homepage at approximately 1,011,566 bytes, build-parity failing on `main`, `git apply --check` on patch 01 failing at `site/index.html:4272`, the deployed rules version unknown, and the four patches stale. Three of those still hold (`main` is still `7627c30`; parity still fails; the patches still do not apply). Two are now resolved by direct reading: the deployed ruleset is `89249aae` at 32,047 bytes, and the deployed Worker hashes are in §1. `gh-pages` has moved on to `8925fba`.

---

## Appendix A: reproducible commands

```bash
# repository state
git rev-parse origin/main origin/gh-pages
git log --oneline -3 origin/main

# page hashes
git show origin/main:site/index.html | sha256sum            # 1531cbd4…, 1001300 bytes
git show origin/main:artifacts/gh-pages/index.html | sha256sum  # ede6a049…, 971035 bytes
git show origin/gh-pages:index.html | sha256sum             # a913e836…, 1005740 bytes
curl -s https://pharmandi.com/ | sha256sum                  # c2022f1b…, 1006231 bytes

# the parity failure itself
node scripts/check-build-parity.mjs                          # exit 1 today

# rules: repository against the deployed release
git show origin/main:firebase/firestore.rules | wc -c        # 26212
grep -c 'cv_stats_private\|reqDay\|RES-2' firebase/firestore.rules   # 0

# worker bodies as deployed (multipart; extract the worker.js part, then hash)
curl -s -H "Authorization: Bearer $CF_TOKEN" \
  "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT/workers/scripts/pharmandi-upload" \
  | python3 -c 'import sys,re,hashlib;b=sys.stdin.buffer.read();m=re.match(rb"--(\S+)\r\n",b);[print(hashlib.sha256(p.partition(b"\r\n\r\n")[2][:-2]).hexdigest()) for p in b.split(b"--"+m.group(1)) if b"name=\"worker.js\"" in p]'

# patch decisions
for p in /downloads/*.patch; do git apply --check "$p"; done  # all three fail
```

## Appendix B: evidence files

- Deployed ruleset text: `/downloads/notes/deployed-ruleset-89249aae.rules`
- Deployed Worker bodies: `/downloads/notes/deployed-pharmandi-upload-worker.js`, `-backup-cron-`, `-backup-receiver-`, `-cv-backup-`
- Served page and branch copies: `/tmp/served2.html` (through Cloudflare), `/tmp/live-8925fba.html` (branch copy at the tip)
- The four audit documents: `/downloads/PHARMANDI_*.md`, unmodified
