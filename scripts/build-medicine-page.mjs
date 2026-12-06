// Builds dist/medicine-data.html: the medicine data as its own page, with its own title,
// meta description and canonical URL, linked straight from the nav.
// The stylesheet, the section markup, the dd_* translations and the script are lifted from
// site/index.html on every build, so the page and the site can never drift apart.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

function between(s, start, end) {
  const a = s.indexOf(start);
  if (a < 0) throw new Error('medicine page: missing ' + start);
  const b = s.indexOf(end, a);
  if (b < 0) throw new Error('medicine page: missing ' + end);
  return s.slice(a, b);
}

export function buildMedicinePage(root) {
  const src = root + 'site/index.html';
  const out = root + 'dist/medicine-data.html';
  if (!existsSync(src)) throw new Error('medicine page: site/index.html not found');
  const html = readFileSync(src, 'utf8');

  const css = between(html, '<style>', '</style>').replace(/^<style>/, '');
  // The section markup lives in content/medicine-section.html: it is no longer on the home
  // page, and this file is the one place it is written.
  const section = readFileSync(root + 'content/medicine-section.html', 'utf8').trim();
  const i18n = html.split('\n')
    .filter((l) => /^Object\.assign\(I18N\.(en|ar),\{/.test(l) && l.includes('dd_'))
    .join('\n');
  if (!i18n.includes('dd_h:') || !i18n.includes('dd_src_ema:')) throw new Error('medicine page: dd_* translations not found');
  const sStart = html.indexOf('<script>\n/* ================= MEDICINE DATA');
  if (sStart < 0) throw new Error('medicine page: medicine data script not found');
  const sEnd = html.indexOf('</script>', sStart);
  const script = html.slice(sStart + '<script>'.length, sEnd);

  const TITLE_EN = 'Medicine data — EMA, WHO and FDA lists | Pharmandi';
  const TITLE_AR = 'بيانات الأدوية — قوائم EMA وWHO وFDA | فارماندي';
  const DESC_EN = 'Free official medicine data: EMA authorised medicines, WHO prequalified products, FDA recalls and shortages, FDA-registered manufacturers, WHO suppliers and FDA labels. Each list shows its source and the day it was taken.';
  const DESC_AR = 'بيانات أدوية رسمية مجانية: أدوية EMA المرخصة، ومنتجات WHO المؤهلة مسبقًا، واستدعاءات FDA ونواقص الأدوية، والمصنعون المسجلون في FDA، وموردو WHO، وملصقات FDA. كل قائمة توضح مصدرها وتاريخ سحبها.';

  const page = `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="color-scheme" content="light" />
<link rel="icon" href="favicon.ico" sizes="any" />
<link rel="icon" type="image/png" sizes="32x32" href="favicon-32.png" />
<link rel="icon" type="image/png" sizes="48x48" href="favicon-48.png" />
<link rel="apple-touch-icon" href="apple-touch-icon.png" />
<title>${TITLE_EN}</title>
<meta name="description" content="${DESC_EN}" />
<link rel="canonical" href="https://pharmandi.com/medicine-data.html" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Pharmandi" />
<meta property="og:title" content="${TITLE_EN}" />
<meta property="og:description" content="${DESC_EN}" />
<meta property="og:url" content="https://pharmandi.com/medicine-data.html" />
<meta property="og:image" content="https://pharmandi.com/mark-gear-p.png" />
<meta name="twitter:card" content="summary" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap" rel="stylesheet" />
<style>${css}
  header.top nav.main a.on{background:rgba(255,255,255,.16);color:#fff}
  header.top #lang-btn{color:#fff;border-color:rgba(255,255,255,.55);background:transparent}
  header.top #lang-btn:hover{background:rgba(255,255,255,.12)}
</style>
</head>
<body class="page-medicine">
<header class="top" id="top">
  <div class="wrap">
    <div class="topbar">
      <a class="wordmark has-mark" href="/" aria-label="Pharmandi"><img class="wm-mark" src="mark-gear-p.png" alt="" /><b class="wm">Pharma<span>ndi</span></b></a>
      <nav class="main" id="pagenav">
        <a href="/" data-i18n="nav_home">Home</a>
        <a href="/#marketplace" data-i18n="nav_market">Marketplace</a>
        <a href="/#companies" data-i18n="nav_companies">Companies</a>
        <a href="/#jobs" data-i18n="nav_jobs">Jobs</a>
        <a href="/#cvs" data-i18n="nav_cvs">CVs</a>
        <a href="medicine-data.html" data-i18n="nav_drugdata" aria-current="page" class="on">Medicine data</a>
      </nav>
      <div class="top-actions">
        <button class="btn ghost" id="lang-btn" type="button" aria-label="Change language">العربية</button>
      </div>
    </div>
  </div>
</header>
<main>
${section}
</main>
<footer>
  <div class="wrap">
    <p class="mini">© 2026 Pharmandi · <a href="/">pharmandi.com</a> · <a href="/#privacy" id="priv-link">How we handle data</a></p>
  </div>
</footer>
<script>
var LANG='en';
var I18N={en:{},ar:{}};
function t(k){ return (I18N[LANG]&&I18N[LANG][k])||I18N.en[k]||k; }
function esc(s){ return (s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function applyLang(){
  document.documentElement.lang=LANG;
  document.documentElement.dir=LANG==='ar'?'rtl':'ltr';
  document.body.classList.toggle('ar',LANG==='ar');
  var els=document.querySelectorAll('[data-i18n]');
  for(var i=0;i<els.length;i++){ var k=els[i].getAttribute('data-i18n'); var v=I18N[LANG][k]||I18N.en[k]; if(v) els[i].innerHTML=v; }
  var ph=document.querySelectorAll('[data-i18n-ph]');
  for(var j=0;j<ph.length;j++){ var k2=ph[j].getAttribute('data-i18n-ph'); var v2=I18N[LANG][k2]||I18N.en[k2]; if(v2) ph[j].setAttribute('placeholder',v2); }
  var b=document.getElementById('lang-btn'); if(b) b.textContent = LANG==='ar'?'English':'العربية';
  var p=document.getElementById('priv-link'); if(p) p.textContent = LANG==='ar'?'كيف نتعامل مع البيانات':'How we handle data';
  document.title = LANG==='ar' ? ${JSON.stringify(TITLE_AR)} : ${JSON.stringify(TITLE_EN)};
  var md=document.querySelector('meta[name="description"]');
  if(md) md.setAttribute('content', LANG==='ar' ? ${JSON.stringify(DESC_AR)} : ${JSON.stringify(DESC_EN)});
}
Object.assign(I18N.en,{nav_home:'Home',nav_market:'Marketplace',nav_companies:'Companies',nav_jobs:'Jobs',nav_cvs:'CVs',nav_drugdata:'Medicine data'});
Object.assign(I18N.ar,{nav_home:'الرئيسية',nav_market:'الماركت بليس',nav_companies:'الشركات',nav_jobs:'الوظائف',nav_cvs:'السير الذاتية',nav_drugdata:'بيانات الأدوية'});
document.getElementById('lang-btn').addEventListener('click',function(){ LANG = LANG==='ar'?'en':'ar'; applyLang(); });
</script>
<script>
${i18n}
</script>
<script>${script}</script>
<script>applyLang();</script>
</body>
</html>
`;
  writeFileSync(out, page);
  return { bytes: Buffer.byteLength(page), section: section.length, css: css.length, script: script.length, i18nLines: i18n.split('\n').length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = new URL('../', import.meta.url).pathname;
  console.log('built dist/medicine-data.html', buildMedicinePage(root));
}
