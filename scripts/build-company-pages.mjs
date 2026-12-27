// One static company page per company record, written into dist/co/<slug>.html.
//
// 16 Dec 2026: the page template is company-pages/template/co_page.py, the same file the previews were
// made with, so there is one renderer and it cannot drift from the data. The records in
// company-pages/records are the single source: the cards and the pages are built from the same files.
// The renderer is Python, so this step runs it; porting it would mean two renderers to keep in step.
//
// A block with no sourced data is left out by the template itself. Nothing here fills a gap.
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const BRIGHT_RULE = (b) => !!b && (b.mean > 0.90 || b.white > 0.95);

/* 17 Dec 2026: the tile surface is decided from the logo file's own pixels, not from a hand flag.
   company-pages/assets-logo-surface.json holds, per shipped logo, the mean luminance of its artwork and
   the surface that suits it: light artwork (mean above 0.7, no baked background) goes on the navy tile,
   everything else on white. Measured with scripts/logo-surface.mjs, read here, so no page is labelled by
   hand. */
const SURFACE_PATH = new URL('../company-pages/assets-logo-surface.json', import.meta.url).pathname;
/* 27 Dec 2026: four country codes (tw, si, id, sk) have no file in site/flags, so ten company pages
   carried a broken image and a 404 each. A page only keeps a flag that exists. */
const FLAG_DIR = new URL('../site/flags/', import.meta.url).pathname;
const flagExists = (cc) => existsSync(FLAG_DIR + String(cc).toLowerCase() + '.svg');
/* AUD-04 (27 Dec 2026): the strip above kept the 404 out of the page but said nothing, so a country whose
   flag is missing stayed invisible to whoever runs the build. Every dropped code is named once per build
   now, which is the check the brief asks for: a new country without an asset cannot slip through quietly. */
const MISSING_FLAGS = new Set();
const stripMissingFlags = (html) => html.replace(/<img[^>]*src="\/flags\/([A-Za-z]{2})\.svg"[^>]*>/g, (m, cc) => {
  if (flagExists(cc)) return m;
  MISSING_FLAGS.add(String(cc).toLowerCase());
  return '';
});
export const missingFlagCodes = () => Array.from(MISSING_FLAGS).sort();
const LOGO_SURFACE = existsSync(SURFACE_PATH) ? JSON.parse(readFileSync(SURFACE_PATH, 'utf8')) : {};

// The card record is the page record. The only thing added here is where the page finds its pictures:
// the assets the card build already mirrored into site/companies.
/* 16 Dec 2026: a company's social icon, favicon or share image is not its logo. The crawler took
   whatever it found first on some sites, so eleven records carried a Facebook icon, a favicon or a
   share image as the company's mark - Orchidia's was literally a Facebook logo. Those get no logo at
   all and the page falls back to the company's initials, which is honest. */
const BAD_LOGO = /facebook|twitter|linkedin|instagram|youtube|whatsapp|tiktok|telegram|pinterest|favicon|apple-touch-icon|apple-icon|shareimage|og-image|sprite/i;

/* 18 Dec 2026: a logo file can be the wrong company's mark even when the mirror was faithful - the
   company's own site served a partner's or a product's logo in its header. Each entry below was read off
   the shipped image, not guessed from a URL, and the page falls back to the company's initials.
   aug-pharma: the file reads BIOPLAX LIMITED. romaco: the file is romaco.com's header image, which is the
   Truking mark (Truking owns Romaco). alfasiqma: the file is the ENTEROLACTIS product logo.
   aurobindo-pharma: the file is CuraTeQ, Aurobindo's biosimilars arm, not the company mark.
   ima-iberica: the file is the IMA SAFE line logo. shanghai-pharmaceuticals-sph: the file is a collage of
   brand logos, not the company's mark. */
const REJECTED_LOGO = {
  'aug-pharma': 'file reads BIOPLAX LIMITED',
  'romaco': 'file is the Truking mark',
  'alfasigma': 'file is the ENTEROLACTIS product logo',
  'aurobindo-pharma': 'file is CuraTeQ, not the company mark',
  'ima-iberica': 'file is the IMA SAFE line logo',
  'shanghai-pharmaceuticals-sph': 'file is a collage of brand logos',
};

function pageRecord(rec, bright, manifest, shipped) {
  // The mirrored assets are listed in site/companies/manifest.json, which is what the cards draw from.
  // A record may also carry its own assets block; the manifest wins because it is the file the site
  // actually ships.
  const m = manifest[rec.slug] || {};
  const a = { logo: m.logo || (rec.assets || {}).logo, photo: m.photo || (rec.assets || {}).photo };
  const out = { ...rec };
  const logoSrc = (a.logo && (a.logo.src || '')) + ' ' + (a.logo && (a.logo.file || ''));
  out.logo = (a.logo && a.logo.file && !BAD_LOGO.test(logoSrc) && !REJECTED_LOGO[rec.slug])
    ? '/' + a.logo.file : '';
  /* 17 Dec 2026: the tile surface is decided from the logo file's own pixels, not from a hand flag.
     company-pages/assets-logo-surface.json holds, per shipped logo, the mean luminance of its artwork and
     the surface that suits it: light artwork (mean above 0.7, no baked background) goes on the dark tile,
     everything else on white. Measured once with scripts/logo-surface.mjs and read here, so no page is
     labelled by hand. */
  out.logo_dark = !!(a.logo && (LOGO_SURFACE['/' + a.logo.file] || {}).surface === 'dark');
  // 16 Dec 2026 (deploy review): two records still carry the mirrored photo that commit fd469964 dropped
  // from the site as blank, so the page pointed at a file the site does not ship. A photo is only used
  // when the site actually has the file; otherwise the template's one-column hero takes over.
  out.hero = a.photo && a.photo.file && shipped.has(a.photo.file)
    ? { src: '/' + a.photo.file, caption_en: '', caption_ar: '' }
    : {};
  // the records carry one published photograph at most, and it is the hero. No gallery is invented.
  out.photos = [];

  // The records hold phone numbers and email addresses as plain strings, taken from the company's own
  // site. The template labels each line, so give them the plain label the data supports rather than
  // making up a department for each one.
  const c = { ...(rec.contact || {}) };
  const asList = (v, label_en, label_ar) => {
    const arr = Array.isArray(v) ? v : (v ? [v] : []);
    return arr.map((x) => (typeof x === 'string' ? { label_en, label_ar, value: x } : x));
  };
  c.phone = asList(c.phone, 'Phone', 'تليفون');
  c.email = asList(c.email, 'Email', 'بريد إلكتروني');
  out.contact = c;
  return out;
}

// The preview pages were written for a folder beside their own assets. On the site they sit at
// /co/<slug>.html, so every asset path becomes absolute and the two preview-only claim links go to the
// claim flow that actually exists.
const REWRITES = [
  [/assets\/fonts\//g, '/fonts/'],
  [/assets\/flags\//g, '/flags/'],
  [/assets\/mark-gear-p-66\.png/g, '/mark-gear-p-66.png'],
  // the company page's header is white, so it takes the navy wheel: the white one is for the navy header
  [/assets\/mark-gear-p-navy\.png/g, '/mark-gear-p-navy.png'],
  // the site's flag files are lowercase and Linux is case-sensitive
  [/\/flags\/([A-Za-z]{2})\.svg/g, (m, c) => '/flags/' + c.toLowerCase() + '.svg'],
  // the preview's nav and breadcrumb are placeholders; on the site they go home rather than nowhere
  [/href="#"/g, 'href="/"'],
  [/href="claim-ask\.html"/g, 'href="/#companies"'],
  [/href="claim-signin\.html"/g, 'href="/#companies"'],
  // the preview's own claim dialog is inert and unreachable now that the claim button goes to the flow
  // that exists, so the site build does not ship it
  [/<dialog id="claimdlg">[\s\S]*?<\/dialog>/g, ''],
  [/صفحة معاينة — بيانات الشركة مأخوذة من موقعها الرسمي\./g, 'بيانات الشركة مأخوذة من موقعها الرسمي.'],
  [/Preview page — company data taken from its official website\./g, 'Company data taken from its official website.'],
];

export async function buildCompanyPages(root, outDir) {
  const recDir = join(root, 'company-pages', 'records');
  // 17 Dec 2026: the agreed preview layout is the page layout now. build.py's page() renders every
  // company page through preview_page.py, which drops any block with no sourced content.
  const template = join(root, 'company-pages', 'template', 'preview_page.py');
  const brightPath = join(root, 'company-pages', 'assets-bright.json');
  const bright = existsSync(brightPath) ? JSON.parse(readFileSync(brightPath, 'utf8')) : {};
  const manifestPath = join(root, 'site', 'companies', 'manifest.json');
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
  const companiesDir = join(root, 'site', 'companies');
  const shipped = new Set(existsSync(companiesDir)
    ? readdirSync(companiesDir).map((x) => 'companies/' + x)
    : []);
  const work = join(tmpdir(), 'pharmandi-company-pages-' + process.pid);
  const recTmp = join(work, 'records');
  const outTmp = join(work, 'pages');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(recTmp, { recursive: true });
  mkdirSync(outTmp, { recursive: true });

  let n = 0;
  const skipped = [];
  for (const f of readdirSync(recDir).filter((x) => x.endsWith('.json')).sort()) {
    const rec = JSON.parse(readFileSync(join(recDir, f), 'utf8'));
    // a record with nothing to say gets no page, and its card says so rather than linking nowhere
    if (rec.page === false) { skipped.push(rec.slug); continue; }
    writeFileSync(join(recTmp, f), JSON.stringify(pageRecord(rec, bright, manifest, shipped)));
    n++;
  }

  const reportPath = join(work, 'report.json');
  execFileSync('python3', [template, '--records', recTmp, '--out', outTmp,
    '--prefix', '', '--site', '--report', reportPath], { stdio: ['ignore', 'pipe', 'inherit'] });

  mkdirSync(outDir, { recursive: true });
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  for (const row of report) {
    const file = join(outTmp, row.slug + '.html');
    if (!existsSync(file)) continue;
    let html = readFileSync(file, 'utf8');
    for (const [re, to] of REWRITES) html = html.replace(re, to);
    // the claim button opens this company's own card dialog on the site, not the top of the grid
    /* 17 Dec 2026: this button was rewritten to /#claim-<slug> with no language, so from the Arabic
       company page it opened the claim page in English (the other claim link already carried the
       reader's language). It now gets the same shape as that one: a default Arabic href plus
       data-claim-link, which the page's own fixClaimLang() rewrites to the reader's language. */
    html = html.replace(/class="btn claim" href="\/#companies"/g,
      'class="btn claim" href="/?lang=ar#claim-' + row.slug + '" data-claim-link="' + row.slug + '"');
    /* 21 Dec 2026: a record with no official site still rendered the hero's ghost button, with an
       empty href - a link to nowhere on every roster-only page. The match must not cross into the
       next anchor, or it swallows the claim button that follows it in the same cta row. */
    html = html.replace(/<a class="btn ghost" href=""[^>]*>(?:(?!<a\s)[\s\S])*?<\/a>/g, '');
    // an empty strip is a blank band on the page; a record with no facts gets none
    html = html.replace(/<div class="facts">\s*<\/div>/g, '');
    html = html.replace(/<div class="cta">\s*<\/div>/g, '');
    if (/\bassets\//.test(html)) {
      const left = html.match(/assets\/[a-z0-9./_-]*/gi).slice(0, 3);
      throw new Error('company page ' + row.slug + ' still points at preview assets: ' + left.join(', '));
    }
    html = stripMissingFlags(html);
    writeFileSync(join(outDir, row.slug + '.html'), html);
  }
  rmSync(work, { recursive: true, force: true });

  const thin = report.filter((r) => r.blocks < 3);
  console.log(`company pages: ${report.length} pages from ${n} records -> ${outDir}`);
  console.log(`company pages: ${thin.length} with fewer than three real blocks`);
  if (skipped.length) console.log('company pages: no page for ' + skipped.join(', '));
  return { pages: report.length, thin: thin.map((r) => r.slug), skipped, report, missingFlags: missingFlagCodes() };
}
