// The page's CV gate, the admin CV access list, and the company directory menu must all make the
// same test the deployed Firestore rules and the upload Worker make:
//   Premium opens the CVs, Premium Plus opens them, and the owner's per-company grant opens them on
//   any plan, Basic included. A Basic company with no grant gets nothing.
//
// The page keeps three copies of that test (cvViewer() draws the list or the lock, renderCvAccess()
// writes the admin row, menuHtml() writes the directory menu). They drifted apart twice today: the
// viewer and the admin row were still on the superseded "Plus, or Premium with a grant" rule while
// the rules and the Worker had moved on, so a Premium company was shown a lock while the data
// underneath was readable. This test reads the delivered page source and fails if any of the three
// stops matching the rule.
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
const cvViewer = new Function('myAcct', 'ownerMode', `${cvViewerSrc}\nreturn cvViewer;`);

function viewer(plan, grant, admin = false) {
  const row = { plan, verified: true, company: 'Test Co', cvGrant: grant };
  return cvViewer(() => row, admin)().ok;
}

// --- the admin CV access row -------------------------------------------------------------------
const adminSrc = slice('function renderCvAccess(){', 'async function grantCvAccess(');
const openExpr = adminSrc.match(/var open=([^;]+);/);
assert.ok(openExpr, 'renderCvAccess has no `var open=` line');
const adminOpen = new Function('plan', 'a', `return ${openExpr[1]};`);

const buttonExpr = adminSrc.match(/'CVs closed'\)\+[\s\S]*?\(\(([^?]+)\?/);
assert.ok(buttonExpr, 'renderCvAccess has no grant-button condition');
function compile(expr, params) {
  // the capture can carry the closing parenthesis of the enclosing call, so trim until it parses
  let candidate = expr.trim();
  for (;;) {
    try {
      return new Function(...params, `return ${candidate};`);
    } catch (e) {
      if (!candidate.endsWith(')')) throw e;
      candidate = candidate.slice(0, -1).trim();
    }
  }
}
const adminGrantButton = compile(buttonExpr[1], ['plan', 'a']);

// --- the company directory menu ----------------------------------------------------------------
const menuSrc = slice('function menuHtml(c){', 'var regUnsub=');
const menuHighExpr = menuSrc.match(/var high=([^;]+);/)[1];
const menuCvsExpr = menuSrc.match(/var cvs=([^;]+);/)[1];
const menuHigh = new Function('plan', `return ${menuHighExpr};`);
const menuCvs = new Function('plan', 'a', `var high=${menuHighExpr}; return ${menuCvsExpr};`);
const menu = new Function('ROWS', 'esc2', `${menuSrc}\nreturn menuHtml;`);

const CASES = [
  // plan, grant, viewer opens, admin row says open, directory menu says open, grant button
  ['premium', false, true, true, true, false],
  ['premium', true, true, true, true, false],
  ['plus', false, true, true, true, false],
  ['plus', true, true, true, true, false],
  ['basic', true, true, true, true, false],
  ['basic', false, false, false, false, true],
  ['free', false, false, false, false, true],
];

for (const [plan, grant, opens, adminSays, menuSays, grantButton] of CASES) {
  const label = `${plan}${grant ? ' with a grant' : ' with no grant'}`;

  test(`viewer gate: ${label}`, () => {
    assert.strictEqual(viewer(plan, grant), opens, `cvViewer().ok for ${label}`);
  });

  test(`admin CV access row: ${label}`, () => {
    assert.strictEqual(adminOpen(plan, { cvGrant: grant }), adminSays, `row status for ${label}`);
    assert.strictEqual(
      adminGrantButton(plan, { cvGrant: grant }),
      grantButton,
      `grant button shown for ${label}`
    );
  });

  test(`company directory menu: ${label}`, () => {
    const ROWS = { CO: { cvGrant: grant } };
    const out = menu(ROWS, String)({ id: 'CO', plan });
    assert.strictEqual(menuCvs(plan, { cvGrant: grant }), menuSays, `menu CV access for ${label}`);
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
