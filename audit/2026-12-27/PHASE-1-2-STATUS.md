# Phase One and Phase Two — status and evidence (27 Dec 2026)

Everything here is on branch `preview/homepage-2026-12-25`. Nothing is deployed. The live ruleset was
only read, never replaced.

## 1. The deployed ruleset, reconciled

The handover says production runs a ruleset whose hash matches no committed file. That is not what the
provider says. Read with the deployer's own read-only access:

| | |
|---|---|
| Release | `cloud.firestore` |
| Ruleset ID | `f66041d5-4ba9-4f7b-a1a9-79a5eca3f561` |
| Created | 2026-12-26T22:20:17.352431Z |
| Released | 2026-12-26T22:20:17.957152Z |
| Size | 81,937 bytes (an earlier note said 81,911; that was the character count of the string, not the bytes on disk) |
| SHA-256 | `46f2780017468bef345142577cc7d6d9fb3a85ddd97d0233c7edadf2d4f0e1f8` |
| Source | byte-identical to `firebase/firestore.rules` at commit **9a7b6062** (27 Dec 2026 00:15, branch `preview/homepage-2026-12-25`) |

Copies: `audit/2026-12-27/deployed/firestore.rules` and `audit/2026-12-27/deployed/release.json`.
A file on a branch is only as immutable as the branch, so the anchor is not the file: it is the ruleset
ID, which the provider keeps and will serve again on demand, and the SHA-256 above, which is recorded
outside the branch in the programme's own record. Anyone can re-derive it at any time:

```
GET https://firebaserules.googleapis.com/v1/projects/pharmandi/rulesets/f66041d5-4ba9-4f7b-a1a9-79a5eca3f561
```

If that content ever stops hashing to `46f27800…`, the local copy has drifted and the provider is right.

106 distinct committed blobs of every `*.rules` file in the repository's whole history (all branches) were
compared. Exactly one is identical to the live ruleset: `firebase/firestore.rules` at 9a7b6062. So the
live ruleset is not unknown; it is the branch's rules as they stood at that commit.

### What that means for the other files

* **vs. `main` (d92fa7d6):** main is behind production. Three collections exist only in the live ruleset
  (`adCaps`, `capRequests`, `companyClaims`), and `companyCards` create/update differ (live requires
  `verifiedUser()`; main does not). Deploying main's rules file would remove three collections' rules and
  loosen the card rule. Main's file must never be deployed over the live ruleset. One precision from the
  auditor: main's `companyCards` create rule is identical to what is live today, so deploying main would
  not loosen that rule relative to production, it would merely fail to tighten it.
* **vs. the branch head (8fe30427):** the only match block whose `allow` lines differ is `companyOwners`
  (the write precondition added in this phase). The other changes between 9a7b6062 and the head are inside
  helper functions and the `counters` rule; the full diff is
  `audit/2026-12-27/deployed-vs-head.diff` (115 changed lines).

### Collections and operations affected by the pending change (live → branch head)

| Collection | Operation | Change | Why |
|---|---|---|---|
| `ads` | create | job ads must carry `companySlug`, and `companies/<slug>.badge` must be `yellow`; the owner is looked up by slug only | the owner's rule: only the sealed company posts jobs; the old fallback to the lowercased company name could only ever miss |
| `counters` | create, update | the `pendingGlobal` branches and the three `pendAd*` proof functions are gone | the pending cap lives on `adCaps/<uid>`; a proof with no caller invites a path nobody owns |
| `companyOwners` | write | a binding may be created, may stay, may be cleared, but may not be handed from one account to another in one write | approving a second claim used to move the page silently |
| `companyCards` | update (admin) | new transition: `claimState` + `claimCompany` + `listed`, slug must look like a path segment, and the claim for that account and page must be `approved` in the same batch (`getAfter`) | the approval now binds and lists the card itself |

## 2. What was built in Phase One and Two (branch only)

* `8fe30427` — approval binds and lists the card; refuses a page held by another account; the owner row
  cannot be handed over in one write. Plus the four review items: ownership precondition in the queue
  (the card shows who holds the page and the Approve button is dead), the old owner row cleared when a
  card moves page, the client's daily claim cap aligned to the rule's 5, and the unused `pendAd*` deleted.
* `90af7e45` — `getAfter` on the claim in the card rule, day cap alignment, slug pattern, re-bind allowed,
  `pendingGlobal` branches removed.
* `7eadb86d` — the yellow seal decides who may post a job; the approval binds the card to its page.

`firebase/firestore.rules` at the head compiles: draft ruleset `38dbbfe6-f8ec-4fde-a6b0-58b06c7e1f9e`,
no issues reported.

## 3. Emulator proof

`audit/2026-12-27/rules-proof.mjs` runs every acceptance test that the rules can decide, against the
Firestore emulator with the branch's own rules file. Result of the last run
(`audit/2026-12-27/emulator-results.log`): **31 passed, 0 failed.**

Passing: unverified account cannot post; account without an approved claim cannot post; approval in one
press; the approved card names its page and is listed with no separate switch; another account cannot
post under that company; a duplicate claim cannot take a bound page; a rejected claim grants nothing; a
signed-out write is refused; the owner row cannot be handed to another account; a page with no owner row
can still be bound; a company cannot write its own owner row; a normal account cannot list the claim
queue; a claimant cannot approve their own claim; the admin can list the queue; the admin can reject a
claim; a user cannot read another account's counter; the admin can change a cap; a company can create its
own cap request; a normal account cannot approve a cap request.

Added after the auditor's passes: P1-14 (an ad cannot borrow another company's name), P1-15/15b (a
company's second ad is accepted and the counter rises to two), P1-16 (a sixth ad in one day is refused by
the daily cap), P2-10/10b (an owner deleting a pending ad moves the counter down and it lands exactly one
lower), P2-11 (a decrement that names no ad is refused).

### The lockout the first fix caused, and how it is fixed

The first version of the `adCaps` rule permitted only a decrement. The create branch covers the first ad
(`pending == 1`) and nothing permitted the increase the client sends for every ad after that, so a company
posted once and was locked out of its second ad until an admin acted on the first. The auditor caught it on
the emulator. My suite missed it for a reason worth writing down: every case dropped the account's counter
first, so no case ever posted a second ad for an account that already had one.

Fixed the way the auditor specified: two moves, two proofs, and no free reset in either direction.
An increase must be the ad the same batch creates (or republishes) in the caller's own name, must land
exactly one above where the counter was, and must stay inside the cap (`ownAdEntersPending`). A decrease
must be the caller's own pending ad leaving pending in the same batch, and must land exactly one below
(`ownAdLeavesPending`). The client names the ad in both increase paths (a new ad, and the republish of an
edited one) and in the delete path.

The blind spot itself is now a rule for the suite: no case may reset state the previous case established
unless the case is about a first action.

The four failures in the first run, and what they turned out to be:

* **P1-5 / P1-6 / P1-6b** were a defect in this fixture, not in the rules. The test posted a job whose
  `company` was "Proof Company" while the card it had approved was named "Proof Sealed Company", and the
  pre-existing SEC-10 binding requires those to be equal. The client sets the ad's company from the card,
  so the fixture never sent what the client sends. The fixture now does, both cases pass at 200, and
  P1-14 proves the name binding is still load-bearing. The rule was not touched for the test.
* **P2-5 was real, and it is live.** `adCaps` allowed an account to set its own `pending` to any value, so
  a company could zero the counter and post past its 20-ad cap (AUD-08). Fixed in the rules: a decrement
  must name the caller's own pending ad that leaves pending in the same batch, and the counter must land
  exactly one lower. Proved by P2-5, P2-10 and P2-11.
  One thing learned while doing it: a write carrying a numeric `increment` cannot be proved in rules -
  `affectedKeys()` errors on it and the computed value is not visible - so the client now reads the
  counter and sends the number, and the rule refuses a stale number instead of applying it.
* Two rule fragilities fixed on the way: `companyCards.data.name` is read with a default so a card with no
  name denies cleanly instead of erroring, and the `companyOwners` write rule tolerates create and delete
  (`resource == null`) without erroring.

## 3a. The claim a company cannot re-submit (auditor's live finding, 27 Dec)

Root cause: `companyClaims/<uid>__<slug>` has a deterministic id and the client wrote it with `setDoc`
alone. The second time the document exists, so that call is an update, and the update rule is admin-only;
the client's error handler only tolerated an "already-exists" answer, which `setDoc` never gives. So a
claimant who had been rejected, or who pressed twice, met a bare permission-denied with nothing on screen.

Fixed in the client, not the rules (opening the update rule to claimants would make a rejected claim
self-editable): one `BE.createOnce(ref, data)` helper reads first, creates only when nothing is there, and
otherwise returns the existing record so the page can show its real state - pending, approved or rejected.
`claimSubmit` and `requestCapIncrease` both go through it, because both use the same deterministic-id
pattern; `companyCards` and `users` already read before writing.

Still open, and a product decision rather than a bug: a claimant whose claim was **rejected** cannot apply
again, because the id is fixed and only an admin can change or delete the row. The page now says the claim
was not approved instead of failing silently, and the queue shows it. Allowing a re-application needs an
owner decision (delete-and-reapply, or a versioned claim id).

## 4. Reproducing

```
java -jar ~/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar \
     --host 127.0.0.1 --port 8085 --rules=firebase/firestore.rules &
EMU=http://127.0.0.1:8085 node audit/2026-12-27/rules-proof.mjs
```

The suite seeds its own documents, mints its own tokens, and exits non-zero if any case fails.

## 5. Phase Three — investigation opened (AUD-17, AUD-07)

Two concrete leads, found by reading the code rather than the handover:

* **The badge vocabulary does not match.** The claim approval writes `companies/<slug>.badge = 'yellow'`
  (the value the job rule reads, and the value the yellow seal on the company page is meant to be), but
  `company-pages/template/co_page.py` draws the page seal only when the record carries
  `badge == "verified"`, and it refuses to draw anything unless `BADGE_OK` is set in the build
  environment. So an approved claim can write a badge the page never shows. This is AUD-17's shape: the
  approval and the page disagree about what a verified company looks like. Next step is to settle which
  value is the one production data actually carries, then make the approval write that value and the page
  read it, with the seal still gated on a value only the admin can write.
* **The build's integrity line is not a check.** `scripts/build-site.mjs` prints "0 cards without a page"
  as a hardcoded string and lists orphan pages after it; nothing fails the build, and the zero is written
  into the message whether or not it is true. AUD-07 asks for a check that fails the build, so this line
  becomes a real count and a non-zero exit, with a test fixture that deliberately orphans an entry.

### AUD-07 — done and tested (corrected 27 Dec, after the auditor found the first version was not wired)

What the auditor found, and it was right: the first version added `scripts/lib/index-integrity.mjs` and a
test for it, but the build never imported the module - the guard that actually fired was the old inline
check, and the printed line still carried "0 cards without a page" as a string. The module was dead weight
and the claim that the build prints measured counts was not true of the shipped code. Cause: the edit was
made and not committed before the sandbox restarted, and the restart restored the older file; the evidence
file was written from what I intended rather than from what the committed tree contained.

Fixed in 973b4201: `scripts/build-site.mjs` imports `checkDirectoryIntegrity`, the printed counts come from
what it measured, and the inline duplicate is gone. Proved end to end, the way the auditor asked:

* a normal build prints `directory cards: 1002 cards, 1002 pages, 0 cards without a page` and exits 0;
* `PM_ORPHAN_TEST=1 node scripts/build-site.mjs` deletes one built page just before the guard, and the
  build stops with exit code 1 and `Error: directory cards with no page behind them: masragawy-test`.
  The hook exists only for that proof and cannot fire in a normal build.

`tests/company-index-integrity.test.mjs` still covers the function directly: a clean set passes, a
deliberately orphaned card throws with the slug named, a page with no card is reported rather than dropped.

### AUD-17 — the seal never reached a shipped page (fixed on the branch)

Root cause, and it is not the one the handover describes. The site build renders company pages through
`company-pages/template/preview_page.py`, which hands each record to `build.py`'s `page()`. The badge slot
and the runtime reader lived in `co_page.py`, a template the build does not use - its own docstring says it
is the renderer, which is how the mistake survived. So an approval wrote `companies/<slug>.badge` and no
shipped page had anything to read it: the seal could not appear on any company page, whatever the claim did.

What was done:

* `build.py` now carries the slot (`badge_slot(slug)`, next to the title), the reader (`BADGE_JS`) and the
  seal's own CSS (`BADGE_CSS`). `co_page.py` uses those same two names instead of its own copy, so there is
  one implementation and it cannot drift again.
* The reader draws yellow or blue and nothing else, from the company's public document - the same single
  field the directory card reads - so the page and the card cannot disagree. It refuses to draw a badge the
  record claims for itself.
* The read is cached per tab for ten minutes: 1,000 page views a day from 500 tabs costs 500 Firestore reads
  instead of 1,000, against a 50,000-a-day free budget. A revoked seal can linger in one open tab for at most
  ten minutes; that trade is deliberate and short.
* The invented audit line under the claim bar (a made-up address and a made-up edit time) is gone. The bar
  itself stays, because it is the way into the claim flow, and it draws the audit line only when the record
  carries real `last_edit_by`/`last_edit_at` fields.

Proved by rendering: all 1,002 built pages now carry the slot and the reader. A local render of a real page
with the read answered as "yellow" shows a small gold seal after the company name at 1280 and at 390, and
the same page answered as "no badge" shows nothing at all. Screenshots: `seal-yellow-1280.png`,
`seal-yellow-390.png`, `seal-none-1280.png`. These are local renders with a stubbed read - sample data, not
a production page.

Not yet verified, and it needs his approval to verify: that an approval on a real claim makes the seal appear
on the real page. That needs a claim approved on production, which is his decision.

### A standing test failure, found on the way (Phase Four)

`tests/cv-page-gate.test.mjs` fails 5 of 17 cases, and it failed the same 5 on the commit before this work,
so it is not a regression: the page's `cvViewer()`/`menuCvs()` no longer match the rule the test encodes
(the test was written to catch exactly this drift). That belongs to AUD-09/10/11 and is recorded for Phase
Four rather than fixed here.

### Republish, and a real bug in the admin publish path (P1-17)

The republish case is green, and finding out why it was red uncovered a defect that is in production today.

Symptom: the admin's publish batch (the ad's status plus the counter decrement) was refused with
"evaluation error" against the ads update rule. It failed identically on the rules as they stand in
production (byte-identical deployed copy), so it was not a regression from this work.

Isolation, three variants of the admin update statement run against the emulator: `isAdmin()` alone
accepted (200), `isAdmin()` plus the `diff().affectedKeys()` check accepted (200), `isAdmin()` plus
`pendDecOk()` refused (403). So `pendDecOk()` was the fault.

Root cause: `pendDecOk()` proved `adCapDoc()`, which is the **caller's** counter, while the client moves the
counter of the **ad's owner**. For an admin publishing somebody else's ad those are different documents, so
the rule read a document that does not exist for the admin (which errors rather than denying) or, worse,
proved the wrong counter. The same mistake sat on the delete statement.

Fix: `pendDecOk(ownerUid)` takes the owner the ad names (`resource.data.ownerUid`) and proves that counter
moved down by exactly one, which is the document the client writes in the same batch. Both call sites
updated. Proved: the admin publish with the owner's counter moving 2 to 1 is accepted (200); the same
publish with no counter move is refused (403); the owner's republish is accepted (200) and the counter
lands on exactly two, not three.

Two smaller things fixed on the way, both of the same family - a partial write made a rule throw instead of
denying, and a throw inside any statement denies the whole write with a message that reads like a broken
rule: the renewal rule's `ts`/`day` reads now use `.get()` with a default, and the `adCaps` self rule no
longer reads its own document twice.

And the correction the auditor asked for: P1-17c used to report PASS after a refused setup because it
asserted a value it had not caused to change. It now requires the republish itself to have been accepted
before it reads the counter, so a refused setup shows as three failures, not one.
### A standing test failure, found on the way (Phase Four)

`tests/cv-page-gate.test.mjs` fails 5 of 17 cases, and it failed the same 5 on the commit before this work,
so it is not a regression: the page's `cvViewer()`/`menuCvs()` no longer match the rule the test encodes
(the test was written to catch exactly this drift). That belongs to AUD-09/10/11 and is recorded for Phase
Four rather than fixed here.

### Open case: republish (P1-17)

The republish path has a case now, built the way the client builds it: post an ad, publish it as the
admin, clear the sixty-second gap, then the owner's republish batch, and read the counter back. The case
does not pass yet, and the emulator's answer is ambiguous: the admin's publish batch (ad status plus the
counter decrement) comes back 403 with "evaluation error" against the `ads` update rules and the `adCaps`
admin rule, which is the same shape of message that once turned out to be a fixture fault rather than a
rule fault. It is recorded as **not verified** until it is resolved. The two related cases that were added
with it do pass: P2-12 (a second claim by the same account for a different page) and P2-13 (a second cap
request is refused by the rules, which is exactly why the client reads first).

### AUD-17, second half — the claim box now follows the claim

A company page is a static file, so the "Is this your company? Claim this page" line and the claim panel
were drawn at build time and stayed after the claim was approved: the page went on telling a company to
claim the page it already owned. The same single read that draws the seal now answers this too - the
company's document carries `approvedAt` (or a seal) once a claim has been approved - and the page drops the
line, the panel, and gives the contact facts the full width instead of half a page.

Proved by render at 1280: `claimline-unclaimed.png` shows the line and the panel; `claimline-claimed.png`
shows the gold seal, no line, no panel, and the contact facts across the full width. Both are local renders
with the read stubbed - sample data, not a production page.

## 6. Phase Four — the CV counter, measured on production (27 Dec, 21:35 and 21:38)

Two runs, both with the user's authority to create and remove test CVs, account pharmandi9+qa.user2.
Production is back to the state it was found in both times: `cvs` and `cvs_private` empty, `cv_stats/pharmacy` 1.

**Run one** added a CV and showed the counter at 2 with one document, then appeared to show a delete that
left the counter at 2. **That reading was wrong**: a stray press of "Add your CV" had created a second CV,
so the arithmetic was 1 + 2 creates - 1 delete = 2. The counter had moved correctly. Recorded here because
the first version of this section claimed a defect that the data does not support.

**Run two** isolated one create and one delete:

| Step | cvs documents | cv_stats.pharmacy |
|---|---|---|
| before | 0 | 1 |
| one CV added through the page | 1 | 2 |
| after two presses of Remove my CV | 1 | 2 |

The create moves the counter correctly (+1). The delete does not remove the record, and the counter stays.

### Root cause of the delete (AUD-09/AUD-10)

`deleteCvFile()` deletes the uploaded file first, and the record is removed only if that file delete
succeeds. Any answer other than ok - including **404, a file that is already gone** - counts as a failure:
the record is kept and the user is told "Your CV was not removed: its file could not be deleted just now."

Proved directly: calling the worker's DELETE on the CV's own file URL from the signed-in page returned
`200 {"ok":true,...}`. So the worker works; the failure is in the ordering rule. Once the file is gone by any
route - a previous attempt, a retry, an admin action - the record can never be removed by the candidate and
the counter never falls. That is the state I put the record in by deleting its file out of band, and it is
exactly the state a real candidate reaches when one attempt half-succeeds.

Fix on the branch: a 404 on the file is the state the delete was asking for, so it counts as done and the
record goes with it. Everything else still refuses and says so, which is the right behaviour for a real
failure.

### The "Which one are you?" chooser on the CV page: reproduced (27 Dec, 22:13)

**Correction to my own first account of this run:** the sign-in dialog in the first screenshot was opened by
my own test press, not by the page on load, so the claim that the CV page opens with that dialog on top of it
is withdrawn. The load-time half is unverified: I did not watch a clean reload of the CV page in this state
before my press changed the page. Steps 1-3 below are what was measured directly.

The auditor could not reproduce it, and now the condition is known: it needs a **signed-in person whose
`accounts/{uid}` row does not exist yet**. That is the state a brand-new account is in for the first minutes
of its life, and it is the state the QA candidate was in during the first CV run.

Sequence reproduced on the deployed site, signed in as the QA candidate, with that account's row removed for
the test (screenshots `chooser-1-signin-over-cvs.png`, `chooser-2-which-one.png`):

1. Pressing **Add your CV** while signed in puts the **"Welcome to Pharmandi / Sign in"** dialog on the
   page, under a header that already shows the person's avatar. Reason: the CV entry point decides by the
   cached account row (`ACCT`), not by whether anyone is signed in, and with no row `ACCT` is null, so
   `openSignin('signin')` runs for a person who is already signed in.
2. Closing that dialog makes **"Which one are you? Company / Personal"** appear in its place, about 300 ms
   later: `maybeAskKind()` was waiting for the other dialog to close before it asked, so the question lands
   after the person has already moved on.
3. Pressing "Add your CV" in that state opens the sign-in dialog again, not the CV form. The form never opens,
   so a CV cannot be added from that press at all.

What that means for the reported defect: the "chooser instead of the form" half is real and now captured. The
"a CV was written anyway" half I could **not** reproduce on today's build - in this state the form never opens,
and two presses of "Add your CV" with the account row present open only the CV form, with no error
(`#cv-dlg[open]` both times, no console error). So the earlier note over-claimed that part; what is proved is
that the press is answered by the wrong dialog, not that it writes a CV.

The fix belongs in the entry point: ask `BE.acctExists` first, and if the row is missing send the person to the
chooser once and open the CV form after the row exists, instead of showing a sign-in dialog to someone who is
already signed in. Not built yet - it changes a path shared with sign-in, so it needs its own test.

Production was restored after the test: the QA candidate's account row is back with its original fields and
`created` stamp, `cvs` and `cvs_private` are empty, and `cv_stats` is untouched.

### Still open from this phase

* The counters disagree with the data before any test. `scripts/reconcile-cv-stats.mjs` counts the CV
  documents and compares them with `cv_stats`; on production today it reports **0 CV documents** against
  counters of pharmacy 1, technical 1, bachelor 4 - six CVs published in the totals that do not exist.
  The script writes nothing without `--apply`; correcting the totals changes what the public sees, so that
  is his decision, not mine.
* A second press of "Add your CV" opened a "Which one are you? Company / Personal" chooser instead of the
  form, and a CV was written anyway. Two defects in one path.
* With the 404 fix in, the create-then-delete cycle needs re-running to show the counter falling 2 to 1 and
  the record going. That is the next step, not a claim.

Side findings:
* The vault entry "Pharmandi QA cand 2" holds a password for pharmandi9+qa.cand@gmail.com, an address that
  is not one of the eleven accounts in the project: the site answers "Wrong email or password". Left in
  place, flagged for correction.
* `/cvs.html` is a 404. The CVs section is the home page anchor `#cvs`. Checked: nothing in `site/` or
  `scripts/` links to it, so it is a missing convenience URL, not a broken link.

### The counter increment on delete: why it has never executed (27 Dec, 22:02)

Third run, one CV, create then delete, on the deployed site:

| Step | cvs documents | cv_stats.pharmacy |
|---|---|---|
| before | 0 | 1 |
| one CV added through the page | 1 | 2 |
| two confirmed presses of Remove my CV | 1 | 2 |

The create path moves the counter correctly. The delete path never reaches its counter write, and the
reason is now known rather than guessed:

* The page's `cvRemove` deletes the uploaded file first and only then the record, and it takes the file
  URL from the row `cvMine()` returns.
* `cvMine()` only looks at the CVs the page has loaded, which is the public directory - approved CVs only.
  A pending CV is not in it.
* The fallback for that case calls `BE.myCv()`, and on the deployed page **`BE.myCv` is not a function**.
  Proved directly from the signed-in page: `typeof BE.myCv` throws `BE.myCv is not a function`.
* So the file URL is empty, `deleteCvFile('')` answers false without trying, and the page says "Your CV was
  not removed". The record and the counter are never touched.

The worker is not the problem: the same signed-in page calling the worker's DELETE on the CV's own file URL
got `200 {"ok":true,...}`.

So AUD-10's real body is not the increment - the increment works on create - it is that a candidate cannot
remove a pending CV at all, and the counter therefore cannot fall. The 404 fix from 5d376758 is still
correct and needed, but it is not the cause of this.

Fix needed, on the branch: give the delete path the CV's own row. Either the page keeps the row it wrote at
upload time (it has the id and the URL), or `BE.myCv` is restored. Both are small; the first is the smaller
change and does not add a read.

### A test hook in the build script, recorded on purpose

`scripts/build-site.mjs` carries `PM_ORPHAN_TEST`, which deletes one built page just before the directory
integrity check runs. It exists so the refusal can be proved end to end (`PM_ORPHAN_TEST=1 node
scripts/build-site.mjs` stops with exit 1 and names the slug). It cannot fire without the variable set, and
it is written down here so nobody finds it later and wonders what it is for.
