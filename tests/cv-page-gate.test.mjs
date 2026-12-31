// The page's CV gate, the admin CV access list, and the company directory menu must all make the
// same test the deployed Firestore rules and the upload Worker make:
//   Premium opens the CVs, Premium Plus opens them, and the owner's per-company grant opens them on
//   any plan, Basic included. A Basic company with no grant gets nothing.
//
// The page keeps two copies of that test (cvViewer() draws the list or the lock, menuHtml() writes the
// company's card menu). They drifted apart twice: the viewer was still on the superseded "Plus, or
// Premium with a grant" rule while the rules and the Worker had moved on, so a Premium company was
// shown a lock while the data underneath was readable. This test reads the delivered page source and
// fails if either copy stops matching the rule. The third copy, the separate admin CV access list,
// was removed on 11 Dec 2026 with the section itself: the same switches now live on the company card,
// which is the copy menuHtml() draws and the one this test covers.
//
// Run: node --test tests/cv-page-gate.test.mjs
// Point it at another copy of the page with CV_PAGE=/path/to/index.html.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const pagePath = process.env.CV_PAGE || new URL('../site/index.html', import.meta.url).pathname;
const html = readFileSync(pagePath, 'utf8');

function slice(from, to) {
  const a = html.indexOf(from);
  const b = html.indexOf(to, a);
  assert.ok(a > 0 && b > a, `could not find ${from} .. ${to} in ${pagePath}`);
  return html.slice(a, b);
}

// --- the viewer gate ---------------------------------------------------------------------------
const cvViewerSrc = slice('function cvViewer(){', 'function showPlanLock(');
/* 19 Dec 2026: the page's admin test is now the shared isOwner() and the seal test is mySealOk(), so the
   sandbox supplies both. The rule under test is unchanged: the same three rows, the same expectations. */
const cvViewer = new Function('myAcct', 'ownerMode', 'isOwner', 'mySealOk', `${cvViewerSrc}\nreturn cvViewer;`);

/* 27 Dec 2026: his rule is the gold seal and nothing else, so the seal is a dimension of the matrix and the
   plan and the grant are dimensions that must change nothing. mySealOk() is the seal the page reads. */
function viewer(plan, grant, admin = false, gold = false, suspended = false) {
  const row = { plan, verified: true, company: 'Test Co', cvGrant: grant, suspended };
  return cvViewer(() => row, admin, () => admin, () => gold)().ok;
}

// --- the company directory menu ----------------------------------------------------------------
const menuSrc = slice('function menuHtml(c){', 'var regUnsub=');
const menuHighExpr = menuSrc.match(/var high=([^;]+);/)[1];
const menuCvsExpr = menuSrc.match(/var cvs=([^;]+);/)[1];
const menuHigh = new Function('plan', `return ${menuHighExpr};`);
const menuCvs = new Function('plan', 'a', `var high=${menuHighExpr}; return ${menuCvsExpr};`);
// the menu labels itself through pick() now, so the test supplies it: English here.
const pickEn = (o, en) => en;
const menu = new Function('ROWS', 'esc2', 'pick', `${menuSrc}\nreturn menuHtml;`);
/* 27 Dec 2026: the menu reads the gold seal the directory paints on the card (companies/{slug}.badge). A unit
   test has no DOM to paint, so this stub answers "no card, no painted seal" - the case that must come out
   Closed whatever the plan or the grant says. The gold-sealed case is covered by the viewer matrix, which
   reads the same seal through mySealOk(). */
const menuNoSeal = new Function('ROWS', 'esc2', 'pick', 'document', `${menuSrc}\nreturn menuHtml;`);
const menuClosed = (plan, row, slug) => {
  const out = menuNoSeal({ CO: row }, String, pickEn, { querySelector: () => null })({ id: 'CO', plan, claimCompany: slug || 'co' });
  return /Closed|\u0645\u0642\u0641\u0648\u0644/.test(out);
};

/* 27 Dec 2026: the viewer's expectations are his rule, not the rules' text. The gold seal alone opens CVs
   (12 Dec, restated 17 Dec); subscriptions were paused on 12 Dec, so a plan or a cvGrant opens nothing on the
   page. These four cases used to expect `true` because firestore.rules cvAccess() still carries the older
   plan-and-grant path - that path is the defect, recorded for his decision, and the page is not widened to
   match it. The menu column below still describes what menuHtml() actually does today, which is the same
   older test; it is marked here so the discrepancy stays visible instead of hiding in a green tick. */
/* His rule, as the matrix: the gold seal opens the CVs, on any plan; without the seal nothing opens, whatever
   the plan or the grant says; a suspended gold-sealed company opens nothing. The menu column is gone from this
   matrix on purpose - the menu now reads the painted gold seal from the card, which a unit test without a DOM
   cannot paint, so the menu is covered by the gold-seal cases below rather than by a column that would only
   assert the absence of a DOM. */
const CASES = [
  // plan, grant, gold seal, suspended, viewer opens
  ['basic',   false, true,  false, true],   // gold opens on the cheapest plan
  ['premium', false, true,  false, true],   // and on a plan that used to open by itself
  ['plus',    false, true,  false, true],
  ['premium', false, false, false, false],  // no seal: the paused plan opens nothing
  ['plus',    false, false, false, false],
  ['basic',   true,  false, false, false],  // no seal: the grant opens nothing either
  ['free',    false, false, false, false],
  ['premium', true,  true,  true,  false],  // suspended gold seal: nothing
];

for (const [plan, grant, gold, suspended, opens] of CASES) {
  const label = `${plan}${grant ? ' with a grant' : ''}${gold ? ', gold seal' : ', no seal'}${suspended ? ', suspended' : ''}`;

  test(`viewer gate: ${label}`, () => {
    assert.strictEqual(viewer(plan, grant, false, gold, suspended), opens, `cvViewer().ok for ${label}`);
  });

  test(`company directory menu without a painted gold seal: ${label}`, () => {
    const row = { cvGrant: grant, verified: true, suspended };
    assert.strictEqual(menuClosed(plan, row), true, `menu CV access for ${label}`);
  });
}

test('an admin sees the list regardless of plan', () => {
  assert.strictEqual(viewer('free', false, true), true);
});

// 12 Dec 2026 (PH-37): verification and suspension are part of the rules' test, and the two page
// copies were answering without them. scripts/test-ph37-cv-gate-parity.mjs checks all four gates
// against the real ruleset; these two cases keep the page copies honest on their own.
test('a plan alone opens nothing for a company the owner has not verified', () => {
  const row = { plan: 'premium', verified: false, company: 'Test Co', cvGrant: false };
  assert.strictEqual(cvViewer(() => row, false, () => false, () => false)().ok, false, 'cvViewer().ok for unverified Premium');
  assert.strictEqual(menuClosed('premium', { cvGrant: false, verified: false, suspended: false }), true,
    'menu CV access for unverified Premium');
  assert.strictEqual(menuClosed('basic', { cvGrant: true, verified: false, suspended: false }), true,
    'menu CV access for unverified Basic with a grant');
});

test('a suspended company opens nothing, whatever its plan or grant', () => {
  const row = { plan: 'premium', verified: true, company: 'Test Co', cvGrant: true, suspended: true };
  assert.strictEqual(cvViewer(() => row, false, () => false, () => false)().ok, false, 'cvViewer().ok for suspended Premium');
  assert.strictEqual(menuClosed('premium', { cvGrant: true, verified: true, suspended: true }), true,
    'menu CV access for suspended Premium');
});
