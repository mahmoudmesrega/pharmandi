// The page builds links from stored values: a company's website, its contact and careers addresses,
// supplier and QC source links. esc() escapes quotes, not schemes, so a stored "javascript:..." used to
// become a live link on a public page. safeHref() is the gate, and this test runs the shipped copy of
// it - extracted from site/index.html, not rewritten here - against the values that matter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const page = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const start = page.indexOf('function safeHref(');
assert.ok(start > 0, 'safeHref is in the page');
const end = page.indexOf('\n}', start);
const source = page.slice(start, end + 2);
const ctx = vm.createContext({ URL });
vm.runInContext(source, ctx);
const safeHref = (u) => vm.runInContext('safeHref', ctx)(u);

test('a javascript: address is refused, whatever its case or padding', () => {
  for (const v of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', '  javascript:alert(document.cookie)', 'java\tscript:alert(1)']) {
    assert.equal(safeHref(v), '', v);
  }
});

test('a data: or vbscript: address is refused', () => {
  for (const v of ['data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)', 'blob:https://x/y']) {
    assert.equal(safeHref(v), '', v);
  }
});

test('a protocol-relative address is refused, because it inherits the scheme', () => {
  assert.equal(safeHref('//evil.example/x'), '');
});

test('plain http is refused and https is kept', () => {
  assert.equal(safeHref('http://acg.example'), '');
  assert.equal(safeHref('https://acg.example/path?q=1'), 'https://acg.example/path?q=1');
  assert.equal(safeHref('  https://acg.example  '), 'https://acg.example/');
});

test('a mailto address is kept, a mailto with anything else in it is not', () => {
  assert.equal(safeHref('mailto:info@acg.example'), 'mailto:info@acg.example');
  assert.equal(safeHref('mailto:x@y.example?body=<script>'), '');
});

test('a site-relative path is kept', () => {
  assert.equal(safeHref('/co/acg.html'), '/co/acg.html');
});

test('empty and missing values produce no link at all', () => {
  for (const v of ['', '   ', null, undefined]) assert.equal(safeHref(v), '');
});

test('every data-driven href in the page goes through safeHref', () => {
  assert.ok((page.match(/safeHref\(/g) || []).length >= 14, 'safeHref is used at every builder');
  for (const bad of ["href=\"'+esc(c.site)", "href=\"'+esc(c.contact)", "href=\"'+esc(c.careers)", "href=\"'+esc(o.u)", "href=\"'+esc(x.u)", "href=\"'+esc(d.site)"]) {
    assert.equal(page.includes(bad), false, 'raw stored value in an href: ' + bad);
  }
});
