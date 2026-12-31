// The CVs page now files each CV under a department, a role and a level, and the column on the
// page drills down those three. The taxonomy, the form, the card and the Firestore rule all have to
// agree, or a CV saves fields the rules refuse or the column has nothing to open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const rules = readFileSync(new URL('../firebase/firestore.rules', import.meta.url), 'utf8');

function slice(start, end, from = page) {
  const a = from.indexOf(start);
  const b = from.indexOf(end, a);
  assert.ok(a > -1 && b > a, 'marker not found: ' + start);
  return from.slice(a, b);
}

const LEVELS = ['plant-manager', 'manager', 'head', 'supervisor', 'specialist', 'senior-technician', 'technician', 'operator'];
const deptsBlock = slice('var JOBDEPTS=[', 'var JOBROLES={}');
const depts = [];
const deptRe = /\{k:'([a-z-]+)',en:'([^']+)',ar:'([^']+)',roles:\[([\s\S]*?)\n  \]\}/g;
let m;
while ((m = deptRe.exec(deptsBlock)) !== null) {
  const roles = [];
  const roleRe = /\{k:'([a-z-]+)',en:'([^']+)',ar:'([^']+)',lvl:'([a-z-]+)'\}/g;
  let r;
  while ((r = roleRe.exec(m[4])) !== null) roles.push({ k: r[1], en: r[2], ar: r[3], lvl: r[4] });
  depts.push({ k: m[1], en: m[2], ar: m[3], roles });
}

test('the taxonomy parses out of the page', () => {
  assert.equal(depts.length, 18, 'departments found: ' + depts.length);
});

test('every role has both names and a known level', () => {
  const bad = [];
  for (const d of depts) for (const r of d.roles) {
    if (!r.en || !r.ar) bad.push(r.k + ' missing a name');
    if (!LEVELS.includes(r.lvl)) bad.push(r.k + ' level ' + r.lvl);
  }
  assert.deepEqual(bad, []);
});

test('the corrected production names are the ones on the page', () => {
  const prod = depts.find((d) => d.k === 'production');
  const keys = new Set(prod.roles.map((r) => r.k));
  assert.ok(!keys.has('shift-supervisor'));
  assert.ok(keys.has('plant-manager') && keys.has('senior-tablets-technician') && keys.has('tablets-supervisor'));
});

test('the CV form asks for department, role and level, in that order, after the qualification', () => {
  const form = slice('<form id="cv-form">', '</form>');
  const q = form.indexOf('id="cv-qual"');
  const d = form.indexOf('id="cv-dept"');
  const r = form.indexOf('id="cv-rolekey"');
  const l = form.indexOf('id="cv-level"');
  assert.ok(q > -1 && d > q && r > d && l > r, 'order: ' + [q, d, r, l].join(','));
});

test('the CV record carries the three fields', () => {
  assert.ok(page.includes("dept:document.getElementById('cv-dept').value||''"));
  assert.ok(page.includes("roleKey:document.getElementById('cv-rolekey').value||''"));
  assert.ok(page.includes("level:document.getElementById('cv-level').value||''"));
});

test('the rules accept the three fields and nothing else new', () => {
  /* 31 Dec 2026 (082f772c, deploy A): the consent record added three fields to the same list - the
     policy version, the server time of the agreement and the CV it refers to - so the list no longer
     ends at 'level'. The three CV fields this test was written for are still in it, and still optional. */
  assert.ok(rules.includes("'dayStart','dept','roleKey','level','consentVersion','consentAt','consentRef']"));
  assert.ok(rules.includes("d.level in ['plant-manager','manager','head','supervisor','specialist','senior-technician','technician','operator']"));
});

test('a CV with no department is marked, not guessed, and the filter no longer asks for one', () => {
  /* 24 Dec 2026, his word: the filter column is four selects and the department step is gone. What
     still has to hold is the older rule this test was written for - a CV with no department is named
     as unclassified on its card rather than being given a department it never claimed. */
  assert.ok(page.includes("chip(c.dept?jobDeptLabel(c.dept):t('cvs_not_classified'))"));
  assert.ok(!page.includes('id="cv-f-dept"'), 'the department filter is gone');
  assert.ok(!page.includes('id="cv-f-lvl"'), 'the level filter is gone');
});

test('the column sits on the left in Arabic', () => {
  assert.ok(page.includes('[dir="rtl"] .cv-layout{direction:ltr}'));
});
