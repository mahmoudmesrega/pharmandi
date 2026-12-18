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
  assert.ok(/imgs\[i\]\.src='\/' \+ m\[1\]/.test(page), 'src is set as a property');
  assert.ok(!/setAttribute\('src', '\/' \+ m\[1\]/.test(page), 'no attribute string is built from the DOM value');
  assert.ok(/imgs\[i\]\.tagName==='IMG'/.test(page), 'only an IMG element is filled');
});
