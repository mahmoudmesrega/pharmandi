# Pharmandi — the seven, the CV gate pair, PH-14 and PH-16

Branch `remediation/audit-2026-12`, cut from `origin/main` `7627c30`. Nothing pushed, nothing
deployed. Every picture is a real render of the branch page in headless Chrome, desktop (1280×900)
and phone (390×844), English and Arabic.

Statuses use the mission's vocabulary only.

## D1 — an address is read from the company's own page, not from the list

Before: the page carried 33 company addresses in its directory data and a `SUP_MAIL` map of 200
supplier addresses, so one request lifted 233. After: each address lives in its own file,
`site/co/<slug>.json` or `site/sup/<slug>.json`, fetched only when that company is opened. The card
shows **Show email** (اعرض الإيميل) and fills in on click; the request form reads the supplier's
address before it opens the mail app. The search box no longer matches on an address.

Three states, no blank: **Loading the address…** while the file is in flight, **Could not load it.
Try again.** after ten seconds or on any failure (clickable again), and the existing "no verified
email on its website" line when a company has no address at all.

Coverage: 33 company slugs, 33 files, none missing, no orphans. 196 supplier files for the 200
supplier entries; four names appear twice with and without a full stop and carry the same address.
229 files for 233 addresses. A supplier with no address has no file and reads as "not collected yet",
which is the correct state.

Deploy risk, checked: `scripts/build-site.mjs` copies `site/` recursively, so `dist/` carries `co/`
(33 files) and `sup/` (196). A static server rooted at `dist/` answers `co/eipico.json` and
`sup/iol-chemicals-and-pharmaceuticals-ltd.json` at the exact paths the page asks for, so the fetch
resolves from the artifact rather than the source tree. `scripts/check-build-parity.mjs` now fails
the build when a data file the page fetches is missing from `dist/`, the same way it fails on a stale
page; before this it only compared `index.html` and would have let a deploy ship without them.

One address stays in the page on purpose: `pharmandi9@gmail.com`, twice, as the destination of a
quote request and as the footer mailto. It is the site's own address, not a company's, so it is not
part of what D1 protects. What remains besides it is an input placeholder (`hr@company.com`).

## D2 — retention: twelve months, reviewed yearly

The privacy page now says a CV is kept for twelve months from the day it is sent, and that once a
year we review what we hold and delete what is no longer needed, keeping the existing "remove it
yourself at any time". English and Arabic.

## D3 — ads expire after 90 days, with one-click renewal and an expiry notice

`AD_TTL_DAYS = 90`; a card in its last seven days reads "فاضل N يوم", an expired one reads "منتهي"
and is dimmed, and **جدّد 90 يوم** renews it in one click. The renewal writes only `ts` and `day`,
stamped with the server's time, and the rules accept only those two keys on a published ad.

## D4 — an ad naming an unverified company is allowed, and says so

The card carries **غير موثقة** with a tooltip explaining that the company is not verified yet. No ad
is blocked for naming an unverified company.

## D5 — quote requests go to Pharmandi, not to an unverified seller

The request is addressed to Pharmandi with the supplier named inside the message, and the form says
we pass it on once that supplier is verified. The seller's address is no longer the destination, and
the destination line names the supplier without an address. The `requests` collection was already
admin-only for reads and stays that way.

## D6 — closed as work, no second account

The signed-in pass was run live by the audit with `auditqa2026x@euploading.com`, verified through a
real mailbox. No second production record was created, and nothing was written to production by this
branch.

## D7 — a candidate can always open their own CV

No new code needed: `isSelf(applicantUid)` already allows it, and the gate suite covers it (cases
4a, 4b, 4c). The candidate's own CV card is the picture under PH-14.

## The CV gate pair (badge gate)

Rules and page together: `firebase/firestore.rules` reads `accounts/<uid>.badge` exactly as the P0
spec shapes it (`signedIn() && exists(accounts/<uid>) && get('badge', false) == true`), and
`site/index.html`'s `cvViewer()` opens a CV on `badge || admin`. The earlier `cvBadge` field and the
extra `verified` condition are gone, so the branch and the spec now agree on field name and shape.
`verifiedCompany()` is untouched and still guards everything else.

Both halves must land in one window: the page that expects a badge and the rules that require one.
Hashes are recorded in the package message. **The server-clock day proof from the same spec is not
applied on this branch**; it changes four payload shapes and needs its own paired page-plus-rules
window, so it is a separate change, not a half-shipped one.

The candidate-visible status line still reads "Approved. Verified Premium companies can open it."
That sentence and the notice below are copy the owner should settle with the gate.

## PH-14 — the CV card no longer prints "Added on Invalid Date"

A Firestore Timestamp went through `new Date(ts)`. `fmtDate` now reads `toMillis()`, a `{seconds}`
shape, a number or a Date, and returns nothing rather than a wrong date. Renders "Added on 6 Dec
2026" and "اتضافت في ٦ ديسمبر ٢٠٢٦".

## PH-16 — the one-ad-a-minute refusal says the real thing

"Hit the rule" used to read "The site refused the post (permission denied)". It now reads "You can
post one ad a minute. Try again in 55 seconds. Nothing was saved.", with the seconds left when the
page knows when the last post landed, and the Arabic equivalent. When it does not know, it still
names the rule instead of blaming the site.

## Test evidence

Emulator pinned to `firebase-tools@13.35.1` because the current release needs Java 21 and this box
has Java 11. `cd firebase && npx firebase emulators:start --only firestore --project pharmandi-test`,
then:

| Suite | Result |
| --- | --- |
| cv-gate.test.mjs | 12 passed, 0 failed |
| ad-payload.test.mjs | 6 passed, 0 failed |
| test.mjs | 55 passed, 0 failed |
| security-tests.mjs | 62 passed, 0 failed, 1 documented admin residual (PHM-040b) |

The four `test.mjs` and three `security-tests` failures this branch inherited were fixtures, not the
product: a hardcoded day of 2026-12-09 the server-clock proof rejects, the retired
`counters/adDay_<company>_<day>` path, a transform where the page writes a literal count, and a
plain-user read of `pendingGlobal` the rules rightly refuse. Each replaced case carries a note in the
test file saying what the old fixture asserted and what the page-shaped case proves instead, so a red
case from here means the product changed.

## Not in this package

- PH-13 (after a reload "My ads" says there are none while a pending ad exists) and PH-15 (browser
  Firestore channel drops, writes land late). Queued as the block after this package, PH-13 first.
- The 103 per-ID findings, as the second wave.
- Nothing deployed: no frontend, no rules, no Worker.

## Shipped — 10 Dec 2026, on the owner's تمام

The page and the rules went out in one window, page first. **The page that shipped is not the page
this document describes.** `origin/main`'s `site/index.html` was behind the live page: gh-pages had
two commits after `7627c30` (`18142a3`, the CV view cycle and the candidate photo; `8925fba`, which
took the photo key back out because the live rules rejected it). Deploying the branch page as built
would have removed the view-cycle button and the Arabic card alignment from the live site. The page
was therefore merged three ways, with `7627c30`'s `site/index.html` as the base, the branch page as
ours and `origin/gh-pages:index.html` as theirs: zero conflicts, both change sets present, checked on
the merged render (the List/بالطول button and the new status line together).

What shipped:

| Half | Identity | Bytes | sha256 |
| --- | --- | --- | --- |
| Page | gh-pages `76ae40e00f650bd996d5743be21470b358f981f9`, 230 files (index.html, 33 `co/`, 196 `sup/`) | 1,006,712 | `bd004f2f2f97727bd351f4c706723e76f9cb1c612ccfc1e9f5c54a95dd4cda25` |
| Served page | `https://pharmandi.com/` after Cloudflare's 491-byte email obfuscation | 1,007,203 | `dbc73ae91799a9e1417a65e606d32e565eb60978a69b1efde2124f33daf85679` |
| Rules | ruleset `284808f3-54fa-4108-a585-71cbc92b9a3d`, released 2026-12-10T06:11:50Z | 33,385 | `7b852242b3ddadc0658057c4c857a477341ed958544072451829220d27ee0852` |

The hashes in the package messages above (`eae593c1` page, `7b852242` rules) are superseded for the
page by `bd004f2f`; the rules hash did not move.

Payload-key audit before the first byte: 20 write sites over 9 collections, every payload's keys
inside a `hasOnly`/`affectedKeys` list of the new ruleset, nothing missing. The candidate status line
now reads "Approved. Companies that Pharmandi has verified and given the badge can open it." in
English and Arabic; the CV form notice was not touched.
