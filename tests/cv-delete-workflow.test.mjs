/* Section E of his 28 Dec brief: the CV removal workflow has to delete the right record, delete the right
   stored file, move the public counter exactly once, refuse a cross-account delete, and not let a failed
   counter write strand a person's CV. This pins the invariants in the two places they live - the rules and
   the page - with the line each one is read from. It is not the end-to-end proof: that needs the Firebase
   emulator, which this box cannot run (no Firebase CLI). See the note at the bottom. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rules = readFileSync(new URL('../firebase/firestore.rules', import.meta.url), 'utf8');
const page = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');

test('a CV can only be deleted by its own applicant, or by the admin', () => {
  const block = rules.match(/match \/cvs\/\{cvId\} \{[\s\S]*?\n {4}\}/)[0];
  assert.match(block, /allow delete: if isSelf\(resource\.data\.applicantUid\) \|\| isAdmin\(\);/,
    'cvs/{id} delete is the applicant or the admin - no other caller');
});

test('the private half follows the same rule', () => {
  const block = rules.match(/match \/cvs_private\/\{cvId\} \{[\s\S]*?\n {4}\}/)[0];
  assert.match(block, /allow delete: if isAdmin\(\) \|\| isSelf\(resource\.data\.applicantUid\);/,
    'cvs_private/{id} delete is the applicant or the admin');
});

test('the public counter moves exactly once, and only for a CV that is really gone', () => {
  const dec = rules.match(/function cvStatDecOk\(qual\) \{[\s\S]*?\n {4}\}/)[0];
  assert.match(dec, /exists\(\/databases\/\$\(database\)\/documents\/cvs\/\$\(v\)\)/,
    'the CV existed before the batch');
  assert.match(dec, /!existsAfter\(\/databases\/\$\(database\)\/documents\/cvs\/\$\(v\)\)/,
    'and does not exist after it - so a replayed batch cannot move the counter twice');
  assert.match(dec, /applicantUid == request\.auth\.uid/, 'and it belongs to the caller');
  assert.match(dec, /\.data\.qual == qual/, 'and it carries the qualification being counted');
  const stats = rules.match(/match \/cv_stats\/\{qual\} \{[\s\S]*?\n {4}\}/)[0];
  assert.match(stats, /\.data\.n - 1[\s\S]{0,80}&& cvStatDecOk\(qual\)/, 'a decrement needs that proof');
});

test('the page deletes the record and its private half whatever the counter says', () => {
  const del = page.match(/deleteCv:async function\(id,opts\)\{[\s\S]*?await b\.commit\(\);/)[0];
  assert.match(del, /b\.delete\(fs\.doc\(db,'cvs',id\)\); b\.delete\(fs\.doc\(db,'cvs_private',id\)\);$/m,
    'both documents are always in the batch');
  assert.match(del, /var counted=false;[\s\S]*?counted=!!\(cs\.exists\(\)/, 'the counter is read before it is moved');
  assert.match(del, /if\(qual && counted\)\{/, 'the counter moves only when there is something to move');
});

test('the file is removed through the Worker, by the URL the row carries', () => {
  const page2 = page;
  assert.match(page2, /function deleteCvFile\(url,tries\)/, 'the file delete goes through deleteCvFile()');
  const remove = page2.match(/function cvRemoveWith\(c, btn\)\{[\s\S]*?\n\}/)[0];
  assert.match(remove, /deleteCvFile\(cvFileUrl\(c\.cvUrl\|\|''\)\)/, 'it is handed the row own cvUrl');
  assert.match(remove, /BE\.deleteCv\(c\.id,/, 'and the database row is deleted by its own id');
});

/* NOT PROVEN HERE, and the report must say so: the create -> approve -> view -> delete flow against real
   rules needs the Firebase emulator (firebase-tools), which is not installed in this environment and
   cannot be installed from here. audit/2026-12-27/emulator-results.log holds the last run that could. */
