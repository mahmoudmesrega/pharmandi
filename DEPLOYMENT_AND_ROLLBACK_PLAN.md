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

> **18 Dec 2026: read `RULES_PROVENANCE.md` before using anything in this section.** The ruleset quoted
> below (`03ed54f7…`) predates the security fixes and is not known-good: rolling back to it re-opens
> SEC-03, SEC-05, SEC-09 and SEC-10. The authoritative release is read with
> `node scripts/deploy-rules.mjs status`.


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

## The deploy order, 18 Dec 2026 (PH-75 and PH-77)

Everything below is one step. Shipping any part of it alone breaks a company that is already sealed,
which is why the order is written down rather than remembered.

1. **Seed the owner rows.** For every company that carries a badge, write `companyOwners/{slug}` with
   `approvedUid`, `approvedBy` and `approvedAt`, in the same batch that writes the badge. Production
   holds zero company documents today, so this set is empty right now - which is exactly why this is
   the moment to move the binding. If a badge exists at deploy time and its owner row does not, that
   company loses its CV file downloads the moment the rules land.
2. **Deploy the rules.** `firebase/firestore.rules` from the same commit as the page. The rules move
   the owner binding to `companyOwners` and let the approved owner read its own row, which is what the
   upload Worker needs.
3. **Purge the Cloudflare cache for `/`.** The page and its scripts are cached at the edge; a purge
   after the rules and before the page means no visitor gets new rules against an old page or the
   other way round.
4. **Deploy the page.** The built `dist/` tree, in the same step: `index.html`, `js/p*.js`, the 160
   company pages under `co/`, the new `og-cover.jpg`, the generated `sitemap.xml`, the new `404.html`,
   and the removal of `medicine-data.html` from the served branch.
5. **Deploy the upload Worker.** `workers/pharmandi-upload/worker.js`, which reads the badge from
   `companies` and the owner from `companyOwners` and fails closed when the owner row is missing or
   unreadable. It must never ship ahead of the rules: with the old rules the owner row is admin-only,
   so the Worker's read fails and every sealed company is refused.

What breaks in each wrong order: rules first and Worker old, and the Worker still reads
`companies.approvedUid`, so a sealed company on a free plan is refused; Worker first and rules old,
and the owner cannot read its own row, so the same company is refused. Both halves are one change.

Rollback: the rules and the Worker revert together, to the same commit; the page reverts on its own
and takes the old sitemap and the old share image with it.

## Mail records for pharmandi.com (PH-78), prepared and not applied

Measured on 18 Dec 2026 with a public DNS lookup: the domain is on Cloudflare nameservers and has no
MX, no TXT and no DMARC record at all. Nothing sends mail from the domain and nothing can receive it;
the site publishes a Gmail address for contact. Two options, and he chooses:

**Option A - the domain sends and receives nothing (today's state, made explicit).**
| Type | Name | Value | Why |
|---|---|---|---|
| MX | `pharmandi.com` | `0 .` | RFC 7505 null MX: tells every sender the domain accepts no mail, instead of leaving them to guess. |
| TXT | `pharmandi.com` | `v=spf1 -all` | Nothing is authorised to send as the domain. |
| TXT | `_dmarc.pharmandi.com` | `v=DMARC1; p=reject; rua=mailto:pharmandi9@gmail.com; adkim=s; aspf=s; pct=100` | Reject anything claiming to be the domain, and report it to the address he actually reads. |

**Option B - mail at the domain (needs a mailbox provider, a cost, and his decision).** The SPF and
DMARC above become `v=spf1 include:_spf.google.com ~all` and `p=quarantine` while the first weeks of
reports are read, with Google's five MX records added. Not prepared further because it commits him to
a paid provider he has not chosen.

Either option also wants `p=none` for the first week if he wants to see reports before enforcing.
Nothing in this section has been applied.
