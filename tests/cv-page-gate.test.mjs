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

function viewer(plan, grant, admin = false) {
  const row = { plan, verified: true, company: 'Test Co', cvGrant: grant };
  return cvViewer(() => row, admin, () => admin, () => false)().ok;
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

const CASES = [
  // plan, grant, viewer opens, directory menu says open
  ['premium', false, true, true],
  ['premium', true, true, true],
  ['plus', false, true, true],
  ['plus', true, true, true],
  ['basic', true, true, true],
  ['basic', false, false, false],
  ['free', false, false, false],
];

for (const [plan, grant, opens, menuSays] of CASES) {
  const label = `${plan}${grant ? ' with a grant' : ' with no grant'}`;

  test(`viewer gate: ${label}`, () => {
    assert.strictEqual(viewer(plan, grant), opens, `cvViewer().ok for ${label}`);
  });

  test(`company directory menu: ${label}`, () => {
    // The row the menu reads is the company's account document, which always carries verified and
    // suspended. The fixtures say so explicitly: since 12 Dec 2026 the menu's Open/Closed answer is
    // the rules' full test, so a fixture without those two fields is not a real account.
    const ROWS = { CO: { cvGrant: grant, verified: true, suspended: false } };
    const out = menu(ROWS, String, pickEn)({ id: 'CO', plan });
    assert.strictEqual(menuCvs(plan, { cvGrant: grant, verified: true, suspended: false }), menuSays, `menu CV access for ${label}`);
    // The directory menu carries an Open/Close toggle on every plan that does not open by itself,
    // granted or not, so the owner can both grant and revoke there. That is the one place a grant
    // can be taken away today.
    assert.strictEqual(
      /data-cv="/.test(out),
      !(plan === 'premium' || plan === 'plus'),
      `menu Open/Close button shown for ${label}`
    );
    assert.strictEqual(menuHigh(plan), plan === 'premium' || plan === 'plus', `menu plan test for ${label}`);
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
  assert.strictEqual(menuCvs('premium', { cvGrant: false, verified: false, suspended: false }), false,
    'menu CV access for unverified Premium');
  assert.strictEqual(menuCvs('basic', { cvGrant: true, verified: false, suspended: false }), false,
    'menu CV access for unverified Basic with a grant');
});

test('a suspended company opens nothing, whatever its plan or grant', () => {
  const row = { plan: 'premium', verified: true, company: 'Test Co', cvGrant: true, suspended: true };
  assert.strictEqual(cvViewer(() => row, false, () => false, () => false)().ok, false, 'cvViewer().ok for suspended Premium');
  assert.strictEqual(menuCvs('premium', { cvGrant: true, verified: true, suspended: true }), false,
    'menu CV access for suspended Premium');
});
