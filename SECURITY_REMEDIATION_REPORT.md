# Pharmandi — pre-launch security remediation report

Audit date: 9 December 2026. Branch: `security/final-prelaunch-hardening`.
Baseline report `pharmandi-final-verification-2026-12-07-7c94fa45.pdf` was **not** supplied and did not
reach the auditor. Every PHM item in the brief was therefore re-tested from the live system and the
repository directly; the brief's PHM list is the only baseline used here.

## 1. What is actually deployed (verified, not assumed)

| Artifact | Identity | How it was verified |
|---|---|---|
| Site HTML | `artifacts/gh-pages/index.html`, 968,954 bytes, sha256 `2194658f…1088a` | `curl https://pharmandi.com/` returns 969,445 bytes; the only differences are Cloudflare rewriting the three `pharmandi9@gmail.com` occurrences into `/cdn-cgi/l/email-protection` links and injecting `email-decode.min.js`. Nothing else differs. |
| Firestore rules | `firebase/firestore.rules`, 22,316 bytes, sha256 `03ed54f7…77c24` | Exported from the Firebase console at 08:04 on 9 Dec (commit `ba1353c`) and hashed. The ruleset used in the emulator tests below is that exact file. |
| Upload Worker | `workers/pharmandi-upload/worker.js`, 19,620 bytes, sha256 `398fedcf…3dcb2` | Exported from Cloudflare (commit `d8aba61`). Live behaviour re-checked by HTTP. |
| Backup receiver | `workers/pharmandi-backup/worker.js` | In the repository. Rejects an unauthenticated `GET /list` with 401 (live check). |
| Backup cron | Cloudflare Worker `pharmandi-backup-cron` | **Not in the repository.** Unversioned infrastructure. |

Production is materially hardened. The single largest risk found is not a live vulnerability but a
release-engineering one, and it is now mostly closed:

> Before 9 December the repository could not rebuild production on any of the three artifacts. `main`
> carried 10,612 bytes of rules (pre-hardening), a 14,670-byte Worker that still trusted
> `https://mahmoudmesrega.github.io` and buffered the body before the size check, and a
> 1,614,816-byte `site/index.html` that still contained the deleted visit counter. A deploy from
> `main` would have silently reverted PHM-002, PHM-007, PHM-014, PHM-015, PHM-016, PHM-017, PHM-029,
> PHM-034 and PHM-039 at once. The export on this branch closes that gap; it must be merged and the
> old branches retired, or the trap reopens.

## 2. Deployment parity (phase 1 output)

Verified with `git ls-tree`/`git cat-file` across every remote branch and by byte comparison:

- `main` (e5f5b3c1e9) rules 10,612 B, worker 14,670 B, site source 1,614,816 B.
- No branch held the live ruleset (largest was `security-release-a` at 17,402 B) or the live Worker.
- The deployed HTML is produced by a minify pass that exists nowhere in the repository: gh-pages
  `da47426` drops from 1,637,315 to 962,483 bytes with no corresponding source change, and
  `scripts/build-site.mjs` only copies `site/` to `dist/`. Reproducible builds require that build
  step to be committed, or `artifacts/gh-pages/index.html` to be treated as the reviewed artifact
  (which is what this branch does).
- Client code in the deployed bundle writes `counters/adDay_<uid>_<day>`, `counters/lastAd_<uid>`,
  `adCounters/<adId>`, `cv_stats/<qual>` and `signups/<uid>`. `main`'s rules knew none of them, so a
  rules deploy from `main` would also have denied every ad post.
- Two codebases live in the repo: the hand-written single-file site in `site/` (what ships) and a
  React/Vite app in `src/` (not built, not deployed, `src/auth.tsx` still carries a localStorage demo
  user). The dead app is the only reason the repository has npm dependencies at all; it contributes
  every one of the 7 npm advisories below and nothing to the live site.

## 3. Live controls re-tested (read-only, no production writes)

- `https://pharmandi.com/` — CSP **enforced** (`default-src 'self'`, `frame-ancestors 'self'`,
  `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`), `nosniff`, `X-Frame-Options:
  SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy`, and
  `Strict-Transport-Security: max-age=86400`.
- `GET /preview/` and `/preview/v15/` → 404, and no `preview/` directory exists on `gh-pages`
  (PHM-013 closed).
- Upload Worker: `OPTIONS` asked as `https://mahmoudmesrega.github.io` returns
  `access-control-allow-origin: https://pharmandi.com`, i.e. the Pages origin can no longer read an
  answer (PHM-034 closed). `GET /file/cv/<uid>/x.pdf` without a token → 403 (PHM-001/028 closed).
  `GET /file/photo/…` for a missing object → 404 with `nosniff`.
- Firestore REST as an anonymous caller: `cvs`, `cvs_private`, `applications`, `users`, `accounts`,
  `ads`, `counters`, `adCounters`, `plan_requests`, `requests`, `admins`, `stats` all → **403**.
  `companies` → 200 (empty; public by design). `cv_stats` → **200** with
  `{other: {n: 3, via: "Y8KzVgwQfuqeGv6Q6wzH"}}`, i.e. the aggregate counter is public by design
  but it also publishes a raw CV document id (PHM-025 residual, low).
- Firebase Auth: `accounts:signInWithPassword` from a non-site origin is refused by the API key
  restriction (`PERMISSION_DENIED`), which is the expected shape for a referrer-restricted browser
  key. It also means no password sign-in path is reachable for this key (PHM-021 largely N/A).
- Backup receiver `GET /list` unauthenticated → 401.

## 4. What this branch changes (code, reversible, not deployed)

1. **`firebase/firestore.rules`** — closes the one live hole this audit could reproduce: the generic
   `counters/{cid}` update accepted a ±1 change on *any* counter id, so one verified account could
   push `pendingGlobal` past the 20-ad ceiling (blocking every poster), reset another account's
   daily counters to buy unlimited ads, reset its own CV/application/plan-request daily caps, or
   inflate `counters/registered`. The rule is now limited to `pendingGlobal` (bounded 0–20),
   the caller's own `adDay_<uid>_<date>` and `lastAd_<uid>`, and the caller's own `cvDay`/`appDay`/
   `planDay` counters capped at 5/10/3. Proven by four emulator tests that fail on the live ruleset
   and pass on this one.
2. **`scripts/restore-firestore.mjs`** and **`.github/workflows/firestore-backup.yml`** — a restore
   drill can no longer reach production. `TARGET_PROJECT` is required, `pharmandi` is refused
   outright, `CONFIRM_RESTORE` must read exactly `restore <project> <collection>`, and `SCRATCH` must
   match `_restore_…` (previously `SCRATCH=ads` would have recreated and then deleted live ads).
   The workflow refuses the same way before it authenticates.
3. **`firebase/security-tests.mjs`** — a 40-test regression suite, one or more per PHM item, runnable
   against any rules file.
4. **`.github/workflows/ci.yml`** — runs the security suite in the emulator, so a rules change that
   reopens a finding fails the build.
5. **`.github/workflows/codeql.yml`** — CodeQL for JavaScript (PHM-020's missing piece).
6. **Admin audit trail (PHM-019)** — a new append-only `/audit` collection, written by the admin
   client on every ad approve/reject/delete, CV approve/reject, CV recount, application or request
   delete and company verification, with `actor`, `action`, `target`, `before`, `after` and server
   time. Rules allow an admin create only and refuse update and delete. 10 tests cover it.
7. **`firebase/test.mjs`** — refreshed to the current contract; it now passes 55/55 against this
   ruleset instead of failing 7 of 54 against the live one (NEW-2).

## 5. Launch decision

**B — READY ONLY FOR CONTROLLED BETA.**

| Function | Verdict |
|---|---|
| Public website browsing | A — ready |
| Company registration and profiles | A — ready |
| Advertisement posting (jobs, machines) | B — the counter hole above is live until the rules fix is deployed; admin approval still gates publication |
| Employee CV submission | B — controls test clean, but the live Worker path has not been exercised with a real verified-company token, and no retention period is published |
| Private CV storage | B — same as above; R2 access is Worker-mediated and correctly gated in code and rules |
| Recruitment / applications | A — ready |
| Administrator operations | B — the audit trail now exists in code (needs the site and rules deploy); admin MFA is **NOT VERIFIED** and cannot be turned on before 15 December because Google locks security changes for seven days after the 7 December password change |
| Paid subscriptions | N/A — paused, no payment is taken |
| Online payments | N/A — none on the site |

Paths to A: deploy the counters fix and the audit rules with the site (tested); confirm MFA on the
admin Google account on or after 15 December and record the date; publish a CV retention period; run
one full restore into a staging project; refresh the unused npm stack or delete `src/`; version the
cron Worker; raise HSTS to one year once subdomains are confirmed.

## 6. Tests not performed, and why

- No live authenticated testing: creating accounts, CVs, ads or applications in production was
  forbidden by the brief, so role-based tests ran in the Firebase emulator against the exact
  deployed ruleset. The worker's authenticated CV read path is unexercised end to end.
- No App Check, MFA, billing or DNS verification: those are console settings, marked NOT VERIFIED.
- No Lighthouse run: no browser in this environment; the owner's 6.7–6.9 s LCP figure is carried
  forward as reported, not re-measured.
- No load, DoS or destructive testing, and no writes of any kind to production.
