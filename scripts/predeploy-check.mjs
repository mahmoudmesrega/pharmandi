// Pre-deploy gate. Run this on the exact page file that is about to be pushed. It refuses to pass
// on a page whose own JavaScript does not parse, and it prints the sha256 and byte size of what it
// checked so the deploy can quote them.
//
//   node scripts/predeploy-check.mjs dist/index.html
//   node scripts/predeploy-check.mjs /path/to/index.html --quiet
//
// Exit 0 means the page parses. Exit 1 means do not push it.
import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { checkPageParses } from './lib/page-parse.mjs';

const file = process.argv[2];
const quiet = process.argv.includes('--quiet');
if (!file) {
  console.error('usage: node scripts/predeploy-check.mjs <page.html> [--quiet]');
  process.exit(2);
}

const bytes = readFileSync(file);
const sha = createHash('sha256').update(bytes).digest('hex');
const r = checkPageParses(file);

if (!r.ok) {
  console.error('DO NOT PUSH: ' + file + ' has a script that does not parse.');
  for (const f of r.failures) console.error('  script ' + f.index + ': ' + f.message);
  process.exit(1);
}

if (!quiet) {
  console.log('parse: ok, ' + r.scripts + ' inline script(s) compile');
  console.log('sha256: ' + sha);
  console.log('bytes : ' + bytes.length + ' (' + statSync(file).size + ' on disk)');
}
