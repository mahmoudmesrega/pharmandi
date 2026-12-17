// 17 Dec 2026: the domain list behind the owner's verification policy.
//
// His policy (11:21 that day, "الاثنين مع بعض"): a claimant who proves an address on the company's own
// domain is verified automatically; every other claimant waits for his approval. The rules compare the
// claimant's address against companyDomains/{slug}.domain, and only the admin can write that document,
// so this list is what makes an automatic approval mean something. It is built from the directory's own
// records - the same source the company pages are built from - and never from anything a claimant types.
//
//   node scripts/seed-company-domains.mjs            # writes site/data/company-domains.json
//   node scripts/seed-company-domains.mjs --check    # reports only, writes nothing
//
// The Firestore write itself is one document per company and is done with the admin's own credentials:
// no key is stored here and this script does not write to Firestore.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'company-pages/records';
const OUT = 'site/data/company-domains.json';
const CHECK = process.argv.includes('--check');

// A company's mailbox on a free mail provider proves nothing about the company, so a record whose
// site points at one is left out of the list instead of being handed an automatic approval.
const FREE = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.uk', 'hotmail.com', 'outlook.com', 'live.com',
  'icloud.com', 'me.com', 'aol.com', 'protonmail.com', 'proton.me', 'gmx.com', 'mail.com', 'yandex.com',
]);

const bare = (u) => String(u || '')
  .trim()
  .replace(/^https?:\/\//i, '')
  .replace(/^www\./i, '')
  .replace(/\/.*$/, '')
  .toLowerCase();

const out = {};
const skipped = [];
for (const f of readdirSync(DIR).filter((n) => n.endsWith('.json')).sort()) {
  const r = JSON.parse(readFileSync(join(DIR, f), 'utf8'));
  const slug = r.slug || f.replace(/\.json$/, '');
  const c = r.contact || {};
  let domain = bare(c.domain_hint || c.site || '');
  if (!domain || !/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(domain) || FREE.has(domain)) {
    skipped.push({ slug, domain: domain || '(none)' });
    continue;
  }
  out[slug] = { domain };
}

const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
console.log(`${Object.keys(sorted).length} companies carry a domain of their own`);
if (skipped.length) {
  console.log(`${skipped.length} left out (no site, or a free mail domain):`);
  for (const s of skipped) console.log(`  ${s.slug}: ${s.domain}`);
}
if (!CHECK) {
  writeFileSync(OUT, JSON.stringify(sorted, null, 1) + '\n');
  console.log(`written: ${OUT}`);
}
