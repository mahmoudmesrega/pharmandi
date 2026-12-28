/* The repository stays public (his brief, 28 Dec 2026, section F), so the hygiene check has to actually catch
   what it claims to. These cases plant the shapes in a temporary file and run the same script the CI runs. */
import { test } from 'node:test';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = new URL('../scripts/check-repo-hygiene.mjs', import.meta.url).pathname;

function scan(text) {
  const dir = mkdtempSync(join(tmpdir(), 'hyg-'));
  const f = join(dir, 'planted.txt');
  writeFileSync(f, text);
  try {
    const out = execFileSync('node', [script, '--file', f, '--json'], { encoding: 'utf8' });
    return { code: 0, out: JSON.parse(out) };
  } catch (e) {
    return { code: e.status, out: JSON.parse(e.stdout || '{}') };
  }
}

test('a planted private key fails the check', () => {
  /* assembled from parts: the file has to prove the scanner catches a key, and does not itself read as one */
  const r = scan('x\n-----BEGIN ' + 'RSA PRIVATE KEY-----\nabc\n');
  assert.strictEqual(r.code, 1);
  assert.ok(r.out.findings.some((f) => f.kind === 'private-key'));
});

test('a planted github token fails the check', () => {
  const r = scan('token = "ghp_' + 'a'.repeat(30) + '"\n');
  assert.strictEqual(r.code, 1);
  assert.ok(r.out.findings.some((f) => f.kind === 'github-token'));
});

test('a service-account JSON fails the check', () => {
  const r = scan('{"type": ' + '"service_account", "project_id": "x", ' + '"private_key": "-----BEGIN ' + 'PRIVATE KEY-----"}\n');
  assert.strictEqual(r.code, 1);
  assert.ok(r.out.findings.some((f) => f.kind === 'service-account-json' || f.kind === 'private-key'));
});

test('an ordinary file passes', () => {
  const r = scan('export const answer = 42;\n');
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.out.fails, 0);
});

test('a supplier email outside the directory is reported, not failed', () => {
  const r = scan('contact: sales.person@somepharma.example\n');
  assert.strictEqual(r.code, 0);
  assert.ok(r.out.findings.some((f) => f.kind === 'email-address'), 'reported as a finding');
});
