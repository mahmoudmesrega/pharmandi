// Every company record must parse and every text field must be a string.
//
// The final content table was applied by replacing whole strings inside these JSON files, and one
// replacement carried a line break into a JSON string. The page's own parse check passed - the page was
// fine - and the build then failed on this record. The build is the guard that caught it; this test
// makes the same failure fail the suite first, with the file named.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const DIR = new URL('../company-pages/records/', import.meta.url);
const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));

test('there are records to check', () => {
  assert.ok(files.length > 100, 'records found: ' + files.length);
});

test('every record parses', () => {
  const broken = [];
  for (const f of files) {
    try { JSON.parse(readFileSync(new URL(f, DIR), 'utf8')); }
    catch (e) { broken.push(f + ': ' + String(e.message).slice(0, 80)); }
  }
  assert.deepEqual(broken, []);
});

test('every text field is a string, with no raw control characters', () => {
  const bad = [];
  for (const f of files) {
    const rec = JSON.parse(readFileSync(new URL(f, DIR), 'utf8'));
    for (const [k, v] of Object.entries(rec)) {
      if (typeof v === 'string' && /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v)) bad.push(f + ' -> ' + k);
    }
  }
  assert.deepEqual(bad, []);
});
