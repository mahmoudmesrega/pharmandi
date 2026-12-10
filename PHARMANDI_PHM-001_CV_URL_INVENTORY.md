# PHARMANDI — PHM-001 CV-URL dry-run inventory

Phase One deliverable for the mission *PHARMANDI — Master Remediation, Security Hardening & Launch Readiness*.
Read-only. Produced 10 December 2026, 07:02 EET, on branch `remediation/audit-2026-12`.

## 1. What was read, and what was not

Read, with the project's deploy service account, over the Firestore REST API:

- `cvs` (2 documents)
- `cvs_private` (2 documents)
- `applications` (1 document)

Read from each document, for classification only: the document id, `applicantUid`, `cvUrl`, `status`, and the presence of a job reference on the application. No email, phone, name or file content was read or recorded.

Not done: no `cvUrl` was opened or fetched, no record was written, no record was deleted, no collection was listed through the public web API key, no R2 object was touched. This is a dry run in the mission's sense: identify and classify, change nothing.

## 2. Classification rules

Each `cvUrl` was tested in this order, first match wins. The target shape is the one the deployed rules enforce in `cvFileOk(u, uid)`:

```
^https://pharmandi-upload\.pharmandi9\.workers\.dev/file/cv/<applicantUid>/[A-Za-z0-9-]{1,64}\.(pdf|doc|docx)$
```

| Category | Test |
|---|---|
| `UNSAFE_TOKEN_OR_QUERY` | the URL contains `?`, `#`, `token`, `expires` or `signature` |
| `UNSAFE_NOT_HTTPS` | the URL does not start `https://` |
| `UNSAFE_FOREIGN_HOST` | the host is not `pharmandi-upload.pharmandi9.workers.dev` |
| `UNSAFE_WRONG_PATH` | the host is right but the path is not `/file/cv/` |
| `UNSAFE_OTHER_UID` | the path's uid segment is not the record's `applicantUid` |
| `UNSAFE_SHAPE` | uid matches but the full pattern does not |
| `SAFE` | the URL matches the pattern exactly |
| `SAFE_EMPTY` | no `cvUrl` field at all |

The same test was applied to the private half (`cvs_private`) of each `cvs` record.

## 3. Results

| Collection | Documents | SAFE | SAFE_EMPTY | Any UNSAFE category |
|---|---|---|---|---|
| `cvs` | 2 | 2 | 0 | **0** |
| `cvs_private` | 2 | 2 | 0 | **0** |
| `applications` | 1 | 0 | 1 | **0** |
| **Total** | **5** | **4** | **1** | **0** |

Record identifiers and risk category only, as the mission requires:

| Collection | Document id | Category | Notes |
|---|---|---|---|
| `cvs` | `9zPRZhdAQeaqLxxBHoJK` | SAFE | `cvUrl` 125 chars, uid segment equals `applicantUid`, no query or token; status `approved` |
| `cvs` | `FUjyQoTZutAah9BK1YzY` | SAFE | same shape, 125 chars; status `approved` |
| `cvs_private` | `9zPRZhdAQeaqLxxBHoJK` | SAFE | private half of the first record, same shape |
| `cvs_private` | `FUjyQoTZutAah9BK1YzY` | SAFE | private half of the second record, same shape |
| `applications` | `v6xCGBmfMFTFcm9F061g` | SAFE_EMPTY | no `cvUrl` field; carries a job reference |

**Counts to quote:** 0 unsafe, 0 foreign-host, 0 token-bearing, 0 uid-mismatched. Two CV records and their two private halves, all four on the exact approved shape. One application, with no CV URL to classify.

## 4. Validation evidence

- The deployed ruleset `89249aae-c8ab-40a3-a8a0-e3b018223c7f` (32,047 bytes, sha256 `a4a853f1…`) enforces the shape above in `cvFileOk(u, uid)`, and both the `cvs` and `cvs_private` create rules carry `hasOnly` lists that include `cvUrl`. A new write cannot introduce a foreign host, a token, a query string or another user's uid.
- Both live URLs are 125 characters: the fixed prefix, the record's own uid, and a 12-character file id with the extension. No query string, no expiry token, nothing that would let the link outlive the record's access rule.
- The private half's `cvUrl` equals the public half's, so the two records cannot disagree about which file belongs to the applicant.
- `photo` appears zero times in the deployed ruleset, which is why the CV batch that wrote it was denied (PH-01) and why the field is out of the served page today.

## 5. Quarantine and remediation strategy

Nothing to quarantine today: the dry run found no record in any unsafe category, so no URL needs blanking, no record needs moving and no file needs rotating on this evidence.

The strategy that would apply if a record did fall into an unsafe category, recorded now so the trigger is not improvised later:

1. **Detect.** Rerun this inventory on the same rules after any rules change, and before any launch gate is marked pass. The script is deterministic and read-only.
2. **Contain.** The unsafe field is the reference, not the file. Blank `cvUrl` on the affected record inside a batch that preserves every other field, so the page cannot hand the link to anyone. This is a production write and needs the owner's approval per record set.
3. **Report.** Name the record ids and categories to the owner, never the URLs, and never open the URL to test it.
4. **Repair.** Only the owner's record holder can supply a valid file again, through the normal upload path, which now enforces the shape.
5. **Verify.** Rerun the inventory and require zero unsafe categories before the finding is touched again.

Step 2 and step 4 are owner actions. I have not taken them.

## 6. Status

**PHM-001: PARTIALLY FIXED.**

- Conditions satisfied, with evidence: the inventory exists and is clean (§3, §4); new writes cannot introduce an unsafe URL because the deployed rules enforce the shape and the `hasOnly` lists (§4).
- Conditions still open: the access half of the finding, "private CV access is authorized and mediated correctly", is PH-03, and the deployed ruleset still lets any `verified:true` account read an approved CV. That is wider than the owner's rule and remains open until the badge gate ships.
- Owner decision pending: D1, whether any action is wanted on the two existing records at all. My recommendation is none beyond keeping the links inside the access rule, since both are already on the approved shape, but that is his call and not mine to close.

It is not CLOSED AND VERIFIED, and it will not be marked so on the strength of this document: the mission requires the inventory and the production-side remediation to be completed and independently verified first, and the access half is not done.

## 7. Reproducing this inventory

Script: `/tmp/cvinv.mjs` (read-only; prints the JSON this document summarises). It signs a Google JWT with the deploy service account, requests the `datastore` scope, reads the three collections page by page, classifies each `cvUrl` by §2's rules, and prints counts plus one row per record with the id and category only.

```
node /tmp/cvinv.mjs
```

A clean re-run on 10 December 2026 at 07:02 EET returned the same counts as the first run: 2 `cvs`, 2 `cvs_private`, 1 `applications`, 0 unsafe.

## 8. Limits of this inventory

- Field-level classification only. I did not fetch any CV file, so I have not verified that the object behind each URL exists in R2, nor its size or type. Confirming that needs the Worker, which is a separate read with its own authorisation.
- Production data, read once, read-only. The counts are as of 07:02 EET on 10 December 2026 and will change with the next submission.
- The classification is only as good as the deployed rules' own definition of a safe URL. If the owner wants a stricter shape (a signed, expiring link, for example), the inventory has to be rerun against that shape.
