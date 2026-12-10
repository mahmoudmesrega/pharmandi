# PHARMANDI — PHM-056 Firestore contract reconciliation

Phase Two deliverable, first pass. 10 December 2026, 07:10 EET, branch `remediation/audit-2026-12`.

Scope: every write the shipped page (`gh-pages` `8925fba`) sends, reconciled against the deployed ruleset `89249aae-c8ab-40a3-a8a0-e3b018223c7f` (32,047 bytes, sha256 `a4a853f1…`). The deployed ruleset is the authority, not the repository's 26,212-byte file, because production runs the deployed one.

Method: the client's write surface is one object, `BE`, in the page (lines 6068-6202 of the served page). Every write goes through it: 4 `setDoc` calls and 12 `writeBatch` calls, covering 16 distinct write operations. For each, the payload keys were read from the page's own literals, and the allowed keys from the deployed rules' `keys().hasOnly([...])` and `diff().affectedKeys().hasOnly([...])` lists. No payload was hand-written.

## Result

**16 client write operations checked. 0 disagree with the deployed `hasOnly` lists.**

The photo key that broke CV submission (PH-01) is the one mismatch that existed, and it left the page at `8925fba`. Since that deploy the page and the deployed rules agree on the shape of every batch.

| # | Operation | Documents in the batch | Keys the page writes | Rule's allowed keys | Result |
|---|---|---|---|---|---|
| 1 | Sign-up profile | `users/{uid}` create | name, email, phone, company, created | same five | MATCH |
| 2 | Profile edit | `users/{uid}` merge | name, phone, company | name, email, phone, company, created | MATCH (subset) |
| 3 | Saved lists | `users/{uid}/data/lists` | fav, cart | fav, cart | MATCH |
| 4 | Quote request | `requests/{idem}` + `counters/reqDay_<uid>_<day>` | requesterUid, requesterName, requesterEmail, items, ts, day + {count} | same six + {count} | MATCH |
| 5 | Plan request | `plan_requests/{auto}` + `counters/planDay_<uid>_<day>` | plan, planName, name, company, email, phone, note, status, ts, requesterUid, day + {count} | same eleven + {count} | MATCH |
| 6 | Job application | `applications/{idem}` + `counters/appDay_<uid>_<day>` | applicantUid, applicantName, applicantEmail, job, co, cv, cvUrl, ts, day + {count} | same nine + {count} | MATCH |
| 7 | CV submission | `cvs/{auto}` + `cvs_private/{id}` + `counters/cvDay_…` + `cv_stats/{qual}` + `cv_stats_private/{qual}` | 14 keys (name, city, gov, qual, qualOther, exp, role, expText, hasCv, cvUrl, ts, applicantUid, status, day); 6 keys (applicantUid, email, phone, cvName, cvUrl, ts); {count}; {n}; {via} | identical | MATCH |
| 8 | CV approve/reject (admin) | `cvs/{id}` update + `audit` | {status} + 6 audit keys | diff hasOnly([status]); audit six | MATCH |
| 9 | CV counter recount (admin) | `cv_stats/{q}` merge + `audit` | {n} + 6 audit keys | {n}; audit six | MATCH |
| 10 | CV delete (owner or admin) | delete `cvs/{id}` + `cvs_private/{id}` | none | delete allowed for `isSelf(applicantUid)` or admin | MATCH |
| 11 | Ad create | `ads/{auto}` + `counters/pendingGlobal` + `counters/adDay_<uid>` + `adCounters/{adId}` + `counters/lastAd_<uid>` + `audit` | 20 keys (machine ad) / 17 (job ad), all within the rule's 21; {count, ad}; {count, dayStart}; {uid, day}; {ts}; audit six | 21 keys; {count,ad}; {count,dayStart}; {uid,day}; {ts}; audit six | MATCH |
| 12 | Ad approve/reject (admin) | `ads/{id}` update + optional `counters/pendingGlobal` + `audit` | {status}; {count, ad}; audit six | diff hasOnly([status]); {count,ad}; audit six | MATCH |
| 13 | Ad delete by its owner | delete `ads/{id}` + optional `counters/pendingGlobal` + `audit` | {count, ad}; audit six | poster `ad.delete` branch exists in the deployed ruleset; {count,ad}; audit six | MATCH |
| 14 | Admin delete of an application or request | delete `{col}/{id}` + `audit` | audit six | admin delete; audit six | MATCH |
| 15 | Company verify (admin) | `companies/{key}` + `audit` | name, verified + audit six | **no field whitelist** (see below) | MATCH, but the rule is open |
| 16 | Audit row alone | `audit/{auto}` | actor, action, target, before, after, at | same six | MATCH |

The audit's own 18 emulator probes on this ruleset reach the same conclusion for the batches they cover (ad create, ad approve, owner delete, CV submit with and without `photo`, plan request, application, quote request). Probes 1, 5, 6, 8, 9, 11 and 12 are ALLOW; probe 7 was the only DENY and it was the `photo` key.

## Two contract gaps found, neither a batch mismatch

1. **`companies` has no field whitelist.** The rule is `allow read: if true; allow write: if isAdmin();`. Any admin session can write any field shape into a company record, and the page's `verify()` writes `{name, verified:true}` with no audit requirement of its own beyond the audit row it appends in the same batch. This is the one collection where the project's "whitelist every write" pattern is absent. It is not exploitable by a non-admin, but it means the company record's shape is only as disciplined as the client.
2. **`stats/{day}` has no client caller.** The rule allows any signed-in account to create or bump `stats/{day}` with keys `day, views, visits, pages, src` (PH-10), and the served page contains zero occurrences of `'stats'`. PH-10 is therefore a rule-level exposure with no shipped caller: it should be closed by requiring the day to be the server's date, but it cannot be reached from the site as it stands.

## One weakness inside the matching batches

The four record counters (`reqDay`, `planDay`, `appDay`, `cvDay`) match on shape and still trust the client's day string, because `dayIncOk` compares the counter document's id to a day the client supplies. The ad counter does not: `adDay_<uid>` carries `dayStart` and the rule proves it against the server clock. This is PH-05, and it lives inside batches that otherwise match. Fixing it changes both the page and the rules, which is why it is a paired change and not a rules-only edit.

## Status

**PHM-056: PARTIALLY FIXED.**

- Resolved: the client-versus-rules shape mismatch that PHM-056 names. Statically, 16 of 16 operations agree; by the audit's execution, every probed batch agrees.
- Not resolved: the contract has not been proved by a test run in this environment. The emulator has not been run here, and the mission's own rule is that a test counts only when it uses the payload the shipped page produces and actually runs.
- Not resolved: the `companies` whitelist gap and the client-dated counters above. Both are in scope for the contract report's next pass.

The mission requires "make frontend payloads and Firestore rules agree" and "add emulator tests using the exact payloads produced by the actual frontend". The first is true for the shipped page and the deployed rules; the second needs a working emulator, which is the next task on this branch.

## Reproducing this pass

```bash
# the client write surface: 4 setDoc + 12 writeBatch, one BE object
python3 - <<'EOF'
import re
s=open('site/index.html',encoding='utf-8').read()
print(len(re.findall(r'writeBatch\(',s)), len(re.findall(r'setDoc\(',s)))
EOF

# the allowed keys, per collection, from the deployed ruleset
python3 - <<'EOF'
import re
s=open('/downloads/notes/deployed-ruleset-89249aae.rules',encoding='utf-8').read()
for m in re.finditer(r'hasOnly\(\[',s):
    i=m.start(); j=s.find(']',i)
    print([x.strip().strip("'") for x in s[i+10:j].split(',')])
EOF
```
