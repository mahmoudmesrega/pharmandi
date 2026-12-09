# Pharmandi — production readiness checklist

Overall verdict: **B — READY ONLY FOR CONTROLLED BETA**.
Each row is judged on the live system, not on intent.

| # | Control | State | Evidence | Blocker for |
|---|---|---|---|---|
| 1 | Site is HTTPS-only with HSTS | PASS (86400 s) | live header | — (raise to 1 year) |
| 2 | Content-Security-Policy enforced | PASS, with `'unsafe-inline'` for scripts | live header | — (RES-3) |
| 3 | No public build previews | PASS | `/preview/` 404 | — |
| 4 | Public reads cannot reach private data | PASS | 12 collections → 403 anonymous | — |
| 5 | Writes require a verified email | PASS | rules `verifiedUser()`; AC-7 | — |
| 6 | Admin is a console-created doc, not site-writable | PASS | rules 48 | — |
| 7 | Paid plans cannot be self-assigned | PASS | `accounts` write false; test | — |
| 8 | Ad posting needs a profile company and admin approval | PASS | rules 87–122 | — |
| 9 | Ad daily caps and gap are per account | PASS | rules 153–167 | — |
| 10 | Counters cannot be moved outside their feature | **FAIL on live** | PHM-017: any counter ±1 by any verified user | Ad posting, ads quota |
| 11 | CV upload needs a signed-in, verified account | PASS | rules 331 | — |
| 12 | CV files are private and Worker-mediated | PASS in code and rules; live path unexercised | worker `cvApprovedFor`, live 403 | CV storage (beta only) |
| 13 | CV contact details hidden from public and from pending views | PASS | tests PHM-025 ×7 | — |
| 14 | Applications are shape-checked, timestamped by the server, capped | PASS | rules 207–222 | — |
| 15 | Backup runs nightly and a failure is visible | PASS | workflow + proven failure alert | — |
| 16 | Restore has been proven end to end | **FAIL** | one 6-document scratch restore in production; no staging run | Disaster recovery claim |
| 17 | A restore cannot touch production | PASS in code, not deployed | this branch | — |
| 18 | Admin MFA | **NOT VERIFIED** | console setting | Admin operations |
| 19 | Admin actions are audited | **FAIL** | no audit collection; PHM-040b | Admin operations |
| 20 | CI runs the security suite | PASS in code, not merged | this branch | — |
| 21 | Dependency vulnerabilities | 6 high, 1 moderate in the unused `src/` stack | `npm audit` | — (clean up) |
| 22 | Every deployed component is versioned | **FAIL** | `pharmandi-backup-cron` has no source | — |
| 23 | Repository equals production | PASS once this branch merges | export hashes | — |
| 24 | Mobile performance | LCP 6.7–6.9 s reported, not re-measured | owner's figures | — (quality, not security) |
| 25 | Published retention and deletion policy | PARTIAL | privacy text states deletion route, no retention period | CV storage (policy) |

## Release gate

Do not open to the public until 10, 18, 19 and 23 are closed. 10 and 23 are one merge plus one rules
deploy away. 18 needs the owner in the Firebase console. 19 needs an `audit` collection written by
the admin client on approve, reject and delete.

## Controlled beta is acceptable today because

- every write needs a verified email, and every ad and CV is gated on admin approval;
- no anonymous read of any private collection succeeds;
- CV files are not at public URLs and the Worker refuses an unauthenticated read;
- the counter hole degrades ad posting (spam, a self-inflicted block) but exposes no personal data;
- no payment is taken anywhere on the site.
