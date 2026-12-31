// A build that dies on a truncated copy manifest fails for a reason unrelated to the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readCopyManifest } from '../scripts/lib/read-copy-manifest.mjs';

const dir = mkdtempSync(join(tmpdir(), 'manifest-guard-'));
const p = (n) => join(dir, n);

test('a missing manifest reads as empty', () => {
  assert.deepEqual(readCopyManifest(p('none.json')), []);
});

test('a valid manifest reads back unchanged', () => {
  writeFileSync(p('ok.json'), JSON.stringify(['index.html', 'js/p1.js']));
  assert.deepEqual(readCopyManifest(p('ok.json')), ['index.html', 'js/p1.js']);
});

test('an empty manifest, the shape a killed write leaves, reads as empty', () => {
  writeFileSync(p('empty.json'), '');
  assert.deepEqual(readCopyManifest(p('empty.json')), []);
});

test('a truncated manifest reads as empty instead of throwing', () => {
  writeFileSync(p('cut.json'), '["index.html","js/p');
  assert.deepEqual(readCopyManifest(p('cut.json')), []);
});

test('a manifest holding something other than a list reads as empty', () => {
  writeFileSync(p('obj.json'), '{"files":[]}');
  assert.deepEqual(readCopyManifest(p('obj.json')), []);
});

test('the directory is cleaned up', () => { rmSync(dir, { recursive: true, force: true }); assert.ok(true); });
