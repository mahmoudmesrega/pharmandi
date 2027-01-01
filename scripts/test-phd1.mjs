// PH-D1: a swallowed write failure is now visible to us, and stays invisible to the visitor.
//   node /tmp/phd1.mjs <page file> <label>
import { readFileSync } from 'node:fs';
/* 31 Dec 2026: the page came in as an argument with no default, so the behaviour suite - which runs
   every test with no arguments - crashed here instead of testing the page in the repo. */
const FILE = process.argv[2] || 'site/index.html', LABEL = process.argv[3] || 'page';
const src = readFileSync(FILE, 'utf8');
const hasWarn = /function pmWarn\(where,err\)/.test(src);
const used = (src.match(/pmWarn\(/g) || []).length - (hasWarn ? 1 : 0);
const sites = [
  ['approving an ad', /pmWarn\('approving an ad'/],
  ['saving the company card', /pmWarn\('saving the company card'/],
  ['setting up the company card', /pmWarn\('setting up the company card'/],
  ['syncing the company card', /pmWarn\('syncing the company card'/],
  ['writing an audit row', /pmWarn\('writing an audit row'/],
];
const rows = [];
rows.push({ n: 'a single place to report a swallowed failure', ok: hasWarn });
for (const [name, re] of sites) rows.push({ n: 'the ' + name + ' path reports instead of swallowing', ok: re.test(src) });
rows.push({ n: 'the helper puts nothing on screen', ok: /console\.warn\('pharmandi: '/.test(src) && !/pmWarn[\s\S]{0,120}alert\(/.test(src) });
rows.push({ n: 'sites now reporting', ok: used >= 5, detail: used + ' call sites' });
console.log('== ' + LABEL);
let pass = 0;
for (const r of rows) { if (r.ok) pass++; console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.n}${r.detail ? '  (' + r.detail + ')' : ''}`); }
console.log(`${pass}/${rows.length} passed`);
