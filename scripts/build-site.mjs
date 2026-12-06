// Builds dist/ from site/ (the static Pharmandi page). The news feed was removed with the
// News page, so this is a plain copy plus the CNAME for GitHub Pages.
import { cpSync, rmSync, mkdirSync } from 'node:fs';
import { buildMedicinePage } from './build-medicine-page.mjs';
const root = new URL('../', import.meta.url).pathname;
rmSync(root + 'dist', { recursive: true, force: true });
mkdirSync(root + 'dist');
cpSync(root + 'site', root + 'dist', { recursive: true });
cpSync(root + 'public/CNAME', root + 'dist/CNAME');
buildMedicinePage(root);
console.log('built dist/ from site/ (with medicine-data.html)');
