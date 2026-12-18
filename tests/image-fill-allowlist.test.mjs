// The page fills a menu image from a path it reads out of the DOM. The allowlist is the whole guard, so it
// is tested on its own: six asset folders, and nothing but letters, digits, dot, underscore and dash inside
// them. A path that fails the allowlist leaves the image without a src rather than being fetched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const m = /var m=(\/\^\(flags\|[^\n]*?\/)\.exec\(raw\)/.exec(page) || /var m=(\/\^\(flags\|[\s\S]{0,200}?\/)\.exec\(/.exec(page);
assert.ok(m, 'the allowlist expression is still in the page');

const re = new RegExp(m[1].slice(1, m[1].lastIndexOf('/')).replace(/\\\\/g, '\\'));
const accepts = (v) => re.test(v);

test('a path inside the site\'s own asset folders is accepted', () => {
  for (const v of ['flags/eg.svg', 'companies/hikma-pharmaceuticals-logo.svg', 'sections/tile-jobs-400.webp', 'media/a/b.png']) {
    assert.ok(accepts(v), v);
  }
});

test('a path outside those folders is refused', () => {
  for (const v of ['../etc/passwd', 'data/suppliers.json', 'http://example.com/x.png', '//example.com/x.png', 'flags/../secret.svg', 'flags/a b.svg', 'flags/a.svg?x=1', 'flags/"x".svg']) {
    assert.ok(!accepts(v), v);
  }
});

test('the fill writes to the element\'s own src property, never to markup', () => {
  assert.ok(/imgs\[i\]\.src=folder \+ parts\.join\('\/'\)/.test(page), 'src is set as a property');
  assert.ok(!/setAttribute\('src'/.test(page), 'no attribute string is built from the DOM value');
  assert.ok(/imgs\[i\]\.tagName==='IMG'/.test(page), 'only an IMG element is filled');
});

// 18 Dec 2026: the folder half of the address is now taken from a fixed table instead of from the text the
// page happened to match, so the table and the allowlist are two lists that have to agree. If one gains a
// folder and the other does not, an image silently stops being filled - so the test compares them directly.
test('the folder table and the allowlist name the same folders', () => {
  const t = /var FOLDER=Object\.assign\(Object\.create\(null\),\{([^}]*)\}\)/.exec(page);
  assert.ok(t, 'the folder table is still in the page, and still has no prototype');
  const pairs = [...t[1].matchAll(/([a-z]+):'(\/[a-z]+\/)'/g)].map((x) => [x[1], x[2]]);
  const allowlistSource = m[1].slice(1, m[1].lastIndexOf('/'));
  const allowlisted = /^\^\(([a-z|]+)\)/.exec(allowlistSource)[1].split('|');
  assert.deepEqual(pairs.map((p) => p[0]).sort(), [...allowlisted].sort(), 'same folders on both sides');
  for (const [name, path] of pairs) assert.equal(path, '/' + name + '/', name + ' maps to its own folder');
});
