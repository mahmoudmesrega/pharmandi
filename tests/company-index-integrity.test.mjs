import test from 'node:test';
import assert from 'node:assert/strict';
import { checkDirectoryIntegrity, directorySlugs } from '../scripts/lib/index-integrity.mjs';

const card = (slug) => '<article class="cocard" data-slug="' + slug + '">x</article>';

test('a card with a page behind it passes', () => {
  const r = checkDirectoryIntegrity({ html: card('acme'), pageExists: (s) => s === 'acme', pages: ['acme'] });
  assert.equal(r.cards, 1);
  assert.equal(r.missing, 0);
  assert.deepEqual(r.orphans, []);
});

test('a deliberately orphaned card fails the build', () => {
  assert.throws(
    () => checkDirectoryIntegrity({ html: card('acme') + card('ghost'), pageExists: (s) => s === 'acme', pages: ['acme'] }),
    /directory cards with no page behind them: ghost/,
  );
});

test('a page with no card is reported, not silently dropped', () => {
  const r = checkDirectoryIntegrity({ html: card('acme'), pageExists: () => true, pages: ['acme', 'lonely'] });
  assert.deepEqual(r.orphans, ['lonely']);
});

test('the slug reader sees every card, including a repeated one', () => {
  assert.deepEqual(directorySlugs(card('a') + card('b')), ['a', 'b']);
});
