# CV access control on every company row (10 Dec 2026, built, NOT deployed)

Owner's rule, his words: "an admin button so that he can make a company see the CVs or not, and he
checks the company himself and says this one goes in or not." Placement chosen as the admin panel
row, not the CVs page.

- Gate is now `plan === 'plus' || cvGrant === true` in the page (cvViewer) and the rules (cvAccess).
- The accounts admin update rule no longer requires `plan == 'premium'`; cvGrant only, boolean only.
- The admin row carries one control on every row: Open / Close CVs for this company. A Premium Plus
  row shows a disabled "CVs open on Premium Plus" because plus already opens them.

Candidate page: applies to the live artifact 805ceb21 (gh-pages e886283). Result sha256
32c726e63b127f14f5cc27a2bd45dbf6fc516f8c2d50094ca52f459120b21957, 1,030,911 bytes, 12 insertions and
9 deletions against the live page. Rules 36,892 bytes, 8 insertions and 10 deletions against the
deployed 37,000-byte file.

Proof: firebase/plan-gate.test.mjs grew to 17 cases (admin grant on Basic opens the CVs and its
private contact record, closing refuses them again, a free company with a grant opens them). The
six new cases fail on the deployed rules with permission-denied. All other suites green on a clean
emulator.

Open decisions for the owner: the CVs page lock copy still says "Premium Plus only, and for Premium
companies Pharmandi opens them for", which this rule makes inaccurate; and cvGrant is readable by
the company that owns its own accounts row, so hiding it from their console needs a separate
admin-only collection.
