// SEC-08 (18 Dec 2026 audit): the upload Worker checked only the Content-Type header the client sent and
// took the stored extension from the file name. The shipped copy of the sniffer and the extension map is
// extracted from workers/pharmandi-upload/worker.js and run here, and the handler is checked for the two
// gates that close the finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../workers/pharmandi-upload/worker.js', import.meta.url), 'utf8');
const start = src.indexOf('const MAGIC = {');
const end = src.indexOf('let jwksCache');
assert.ok(start > 0 && end > start, 'the sniffer is in the worker');
const ctx = vm.createContext({ String });
vm.runInContext(src.slice(start, end), ctx);
const looksLike = (type, bytes) => vm.runInContext('looksLike', ctx)(type, Uint8Array.from(bytes));
const EXT_OF = vm.runInContext('EXT_OF', ctx);

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1];
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0, 0, 0, 0];
const ZIP = [0x50, 0x4b, 0x03, 0x04, 0x14, 0, 0, 0, 0, 0, 0, 0];
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0];
const HTML = Array.from(Buffer.from('<html><script>alert(1)</script></html>'));

test('a real PNG passes as image/png, a JPEG does not', () => {
  assert.equal(looksLike('image/png', PNG), true);
  assert.equal(looksLike('image/png', JPEG), false);
});

test('a real JPEG passes as image/jpeg', () => {
  assert.equal(looksLike('image/jpeg', JPEG), true);
});

test('HTML or script bytes never pass as an image', () => {
  for (const t of ['image/png', 'image/jpeg', 'image/webp']) assert.equal(looksLike(t, HTML), false, t);
});

test('a PDF is a PDF and a zip is not', () => {
  assert.equal(looksLike('application/pdf', PDF), true);
  assert.equal(looksLike('application/pdf', ZIP), false);
  assert.equal(looksLike('application/pdf', HTML), false);
});

test('the two Word shapes are told apart from other bytes', () => {
  assert.equal(looksLike('application/msword', OLE), true);
  assert.equal(looksLike('application/vnd.openxmlformats-officedocument.wordprocessingml.document', ZIP), true);
  assert.equal(looksLike('application/msword', ZIP), false);
});

test('a short or empty body is refused rather than guessed at', () => {
  assert.equal(looksLike('image/png', []), false);
  assert.equal(looksLike('image/png', [0x89, 0x50]), false);
});

test('the stored extension comes from the proven type', () => {
  assert.equal(EXT_OF['image/png'], 'png');
  assert.equal(EXT_OF['image/jpeg'], 'jpg');
  assert.equal(EXT_OF['application/pdf'], 'pdf');
  assert.equal(src.includes("const ext = EXT_OF[type]"), true, 'the file name no longer decides the extension');
  assert.equal(/const ext = \(name\.match/.test(src), false, 'the old name-derived extension is gone');
});

test('the handler refuses an unverified address and a file that is not what it claims', () => {
  assert.equal(src.includes('if (!user.emailVerified) return json({ ok: false, error: \'verify your email address first\' }, 403);'), true);
  assert.equal(src.includes("if (!looksLike(type, body)) return json({ ok: false, error: 'the file is not the type it claims to be' }, 415);"), true);
});
