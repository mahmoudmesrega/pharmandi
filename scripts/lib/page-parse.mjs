// Does the page's own JavaScript parse? Run before a page is pushed and as part of the build guard.
//
// Why this exists: on 10 Dec 2026 a copy edit left two i18n strings malformed (the new sentence
// pasted in, the old one left behind without a closing quote). The page still rendered, so the byte
// checks, the served-page hash and the marker greps all passed, and the deploy went out with a
// JavaScript syntax error that stopped the whole script from running. Sign-in, data, filters and
// dialogs were dead for two and a half hours while every check we had said the page was fine.
//
// A syntax error is fatal to an entire script, so this is the cheapest possible check with the
// largest possible catch. It compiles each inline script and runs nothing.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function inlineScripts(html) {
  const out = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1] || '';
    if (/\bsrc\s*=/.test(attrs)) continue;          // external file, nothing to parse here
    // a data block is not JavaScript: JSON-LD is checked as JSON by its own test, not compiled here
    if (/type\s*=\s*["']?application\/(ld\+json|json)/i.test(attrs)) continue;
    out.push({ attrs, code: m[2], at: m.index });
  }
  return out;
}

// Returns {ok, scripts, failures:[{index, message, line}]}
export function checkPageParses(filePath) {
  const html = readFileSync(filePath, 'utf8');
  const scripts = inlineScripts(html).filter((s) => s.code.trim());
  const dir = mkdtempSync(join(tmpdir(), 'page-parse-'));
  const failures = [];
  try {
    scripts.forEach((s, i) => {
      const isModule = /type\s*=\s*["']?module/i.test(s.attrs);
      const file = join(dir, 'script-' + i + (isModule ? '.mjs' : '.js'));
      writeFileSync(file, s.code);
      try {
        execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
      } catch (e) {
        const err = (e.stderr || '').toString().split('\n').filter(Boolean);
        const head = err.find((l) => /SyntaxError|Error/.test(l)) || err[0] || 'unknown error';
        failures.push({ index: i, message: head.trim(), detail: err.slice(0, 3).join(' ') });
      }
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return { ok: failures.length === 0, scripts: scripts.length, failures };
}

// Convenience for scripts: throws with a readable message when a page does not parse.
export function assertPageParses(filePath) {
  const r = checkPageParses(filePath);
  if (!r.ok) {
    const f = r.failures[0];
    throw new Error('the page script does not parse: ' + f.message + ' (script ' + f.index + ' of ' + r.scripts + ' in ' + filePath + ')');
  }
  return r;
}
