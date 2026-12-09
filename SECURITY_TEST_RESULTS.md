# Pharmandi — security test results

Run on 9 December 2026 against the ruleset exported from the production console
(`firebase/firestore.rules`, 22,316 bytes, sha256 `03ed54f7…77c24`) and against the same file
with this branch's counter fix applied. Firebase emulator 13.35.1, Java 11, Node 22. No test
wrote anything to the production project.

## How to reproduce

```
cd firebase
firebase emulators:exec --only firestore --project demo-pharmandi \
  --config firebase.json "node security-tests.mjs"
# against another ruleset: RULES_FILE=/path/to/rules firebase emulators:exec ... 
```

## Summary

| Suite | Rules under test | Result |
|---|---|---|
| `security-tests.mjs` (this audit's suite) | live production ruleset | 34 pass, 4 fail |
| `security-tests.mjs` | this branch (counter fix) | 38 pass, 0 fail |
| `test.mjs` (pre-existing suite) | live production ruleset | 47 pass, 7 fail |
| `test.mjs` | this branch (counter fix) | 47 pass, 7 fail |

The two suites fail on **exactly the same seven `test.mjs` cases** against the live ruleset and
against this branch, so the counter fix introduces no regression. Those seven are stale
expectations in `test.mjs` (company-keyed counters, `favorites`, anonymous stats, an ad with no
server timestamp), not a defect in the rules — NEW-2 in the register.

## Tests that fail on the live ruleset and pass on this branch

These are the reproduction of PHM-017. Each one was run twice, once per ruleset.

| Test | Live ruleset | This branch |
|---|---|---|
| PHM-017 user cannot bump the pending counter past the 20-ad ceiling (expected DENY) | FAIL (allowed) | PASS (denied) |
| PHM-017 user cannot reset their own daily ad counter to buy more allowance (expected DENY) | FAIL (allowed) | PASS (denied) |
| PHM-017 user cannot touch another account daily counter (expected DENY) | FAIL (allowed) | PASS (denied) |
| PHM-017 user cannot reset the CV daily cap (expected DENY) | FAIL (allowed) | PASS (denied) |

## Full suite, this branch (38 pass, 0 fail)

```
PASS PHM-002 anonymous visitor cannot create a stats day (expected DENY)
PASS PHM-002 anonymous visitor cannot bump views on an existing day (expected DENY)
PASS PHM-002 signed-in user cannot write the visit counter either (expected DENY)
PASS PHM-007 user cannot create a three-level subcollection under their profile (expected DENY)
PASS PHM-007 user can still save their own lists document (expected ALLOW)
PASS PHM-007 user cannot write an arbitrary document under users/{uid} (expected DENY)
PASS PHM-008 application cannot carry fields the form never sends (expected DENY)
PASS PHM-008 plan request cannot pick its own status (expected DENY)
PASS PHM-014 ad cannot carry a client-supplied day in the past (expected DENY)
PASS PHM-015 ad cap cannot be keyed on a company the caller does not own (expected DENY)
PASS PHM-016 ad cannot be posted under a company other than the profile company (expected DENY)
PASS PHM-017 user cannot bump the pending counter past the 20-ad ceiling (expected DENY)
PASS PHM-017 user cannot reset their own daily ad counter to buy more allowance (expected DENY)
PASS PHM-017 user cannot touch another account daily counter (expected DENY)
PASS PHM-017 user cannot reset the CV daily cap (expected DENY)
PASS PHM-002b user cannot inflate the registered-accounts counter (expected DENY)
RESIDUAL-OPEN PHM-029 admin can still decrement the pending counter by one with no ad changing
PASS PHM-029 pending counter cannot be pushed above the ceiling by anyone (expected DENY)
PASS PHM-025 anonymous visitor cannot list CVs (expected DENY)
PASS PHM-025 anonymous visitor cannot read the private half of a CV (expected DENY)
PASS PHM-025 unverified company cannot read an approved CV (expected DENY)
PASS PHM-025 verified premium company can read an approved CV profile (expected ALLOW)
PASS PHM-025 verified premium company cannot read a pending CV (expected DENY)
PASS PHM-025 verified premium company cannot read contact details of a pending CV (expected DENY)
PASS PHM-025 free account cannot read any CV (expected DENY)
PASS PHM-003 user cannot make themselves an admin (expected DENY)
PASS PHM-003 admin without a verified email cannot approve an ad (expected DENY)
PASS PHM-003 user cannot give themselves a paid plan (expected DENY)
PASS PHM-003 user cannot edit their own accounts row (expected DENY)
PASS PHM-016 user cannot write the verified companies list (expected DENY)
PASS PHM-040 admin cannot delete a counter with no audit trail (expected DENY)
RESIDUAL-OPEN PHM-040b admin delete of a published ad leaves no audit record
PASS AC-1 bob cannot read alice profile (expected DENY)
PASS AC-2 bob cannot read alice application (expected DENY)
PASS AC-3 bob cannot delete alice ad (expected DENY)
PASS AC-4 anonymous cannot list ads (published only, one at a time) (expected DENY)
PASS AC-5 anonymous can read one published ad (expected ALLOW)
PASS AC-6 anonymous cannot read a pending ad (expected DENY)
PASS AC-7 verified email is required for a CV application write (expected DENY)
PASS PHM-005 user cannot inflate cv_stats directly (expected DENY)
```

## Accepted residuals, exercised but not failed

```
RESIDUAL-OPEN PHM-029 admin can still decrement the pending counter by one with no ad changing
RESIDUAL-OPEN PHM-040b admin delete of a published ad leaves no audit record
```

## Live production checks (read-only)

| Check | Expected | Observed | Result |
|---|---|---|---|
| `GET https://pharmandi.com/` headers | CSP, nosniff, XFO, Referrer-Policy, Permissions-Policy, HSTS | all present, CSP enforced | PASS |
| `GET /preview/`, `/preview/v15/` | 404 | 404 | PASS |
| `OPTIONS` upload Worker, Origin `https://mahmoudmesrega.github.io` | no ACAO for that origin | ACAO `https://pharmandi.com` | PASS |
| `GET /file/cv/abc/x.pdf` with no token | 403 | 403 | PASS |
| `GET /file/photo/2026/12/x.png` (missing object) | 404 with nosniff | 404 | PASS |
| Anonymous Firestore list of `cvs`, `cvs_private`, `applications`, `users`, `accounts`, `ads`, `counters`, `adCounters`, `plan_requests`, `requests`, `admins`, `stats` | 403 on every one | 403 on every one | PASS |
| Anonymous Firestore read of `companies` | 200, empty | 200, `{}` | PASS |
| Anonymous Firestore read of `cv_stats` | aggregate only, no personal data | 200 with `n` and a CV document id in `via` | RESIDUAL-OPEN (RES-2) |
| `GET https://pharmandi-backup-receiver.pharmandi9.workers.dev/list` with no token | 401 | 401 | PASS |
| `accounts:signInWithPassword` from a non-site origin | refused by key restriction | 403 PERMISSION_DENIED | PASS |
| Production HTML vs `artifacts/gh-pages/index.html` | identical apart from edge rewriting | only Cloudflare email obfuscation differs | PASS |

## Tests not performed

- Live authenticated flows (company registration, CV upload, application, ad post, admin approve).
  Writing to production was forbidden; these are covered in the emulator only.
- End-to-end Worker CV read with a real verified-company token.
- App Check enforcement, admin MFA, billing plan, DNS/TLS configuration: console settings.
- Lighthouse / mobile performance: no browser available in this environment.
- Load, DoS, fuzzing of the upload Worker, and any destructive test.
