#!/usr/bin/env python3
# Builds two sample Pharmandi company pages (preview only) from real company data.
import os, shutil, html, json, re

GLYPH_HERO = ('<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18"/><path d="M5 21V8l7-4 7 4v13"/><path d="M9 21v-5h6v5"/></svg>')

from chip import CHIP_CSS, SPRITE, chip as vchip, both as vchip_both

OUT = "/tmp/build"
ASSETS = os.path.join(OUT, "assets")

def T(ar, en):
    # 17 Dec 2026: the page shows one language at a time, so a field the record carries in only one
    # language has to print in both, or the reader in the other language gets a blank heading.
    ar = ar or en or ''
    en = en or ar
    return f'<span class="t-ar">{ar}</span><span class="t-en">{en}</span>'

PV_EN = "<b>Preview</b> — a sample company page built from the company's own published data. Not published on the site and not sent to the company."
SUB_ABOUT = T('كل ما هنا منقول من مصادر الشركة نفسها', "Everything here comes from the company's own sources")
SUB_GAL = T('مصدرها موقع الشركة الرسمي', "From the company's own website")

CSS = r"""
@font-face{font-family:'PlexAr';src:url('assets/fonts/plex-arabic-400-arabic.woff2') format('woff2');font-weight:400;font-display:swap}
@font-face{font-family:'PlexAr';src:url('assets/fonts/plex-arabic-500-arabic.woff2') format('woff2');font-weight:500;font-display:swap}
@font-face{font-family:'PlexAr';src:url('assets/fonts/plex-arabic-600-arabic.woff2') format('woff2');font-weight:600;font-display:swap}
@font-face{font-family:'PlexAr';src:url('assets/fonts/plex-arabic-700-arabic.woff2') format('woff2');font-weight:700;font-display:swap}
@font-face{font-family:'Manrope';src:url('assets/fonts/manrope-latin.woff2') format('woff2');font-weight:400 800;font-display:swap}
:root{
  --bg:#f6f8fc; --surface:#ffffff; --ink:#0a1e3c; --ink-2:#44597a; --ink-3:#5b6c85;
  --line:#d7e0ec; --teal:#2c3190; --teal-deep:#212263; --teal-soft:#f2f3fb; --violet:#6b3fa0;
  --amber:#e8a13a; --radius:16px; --shadow:0 10px 30px rgba(33,34,99,.08);
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font-family:'PlexAr','Manrope',system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:16px;line-height:1.6}
body.en{font-family:'Manrope','PlexAr',system-ui,sans-serif}
img{max-width:100%;display:block}
a{color:var(--teal);text-decoration:none}
a:hover{text-decoration:underline}
.wrap{max-width:1180px;margin:0 auto;padding:0 22px}
body.ar .t-en{display:none}
body.en .t-ar{display:none}
body.ar{direction:rtl}
body.en{direction:ltr}

/* preview strip */
.pv{background:#fff7e6;border-bottom:1px solid #f0dcb4;color:#7a5410;font-size:13px}
.pv .wrap{display:flex;gap:10px;align-items:center;min-height:36px;padding-top:6px;padding-bottom:6px}
.pv b{font-weight:600}
.pv svg{flex:none}

/* header */
header.top{background:var(--surface);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:30}
.hrow{display:flex;align-items:center;gap:18px;min-height:66px}
.brand{display:flex;align-items:center;gap:10px;color:var(--ink)}
.brand img{width:44px;height:40px;object-fit:contain}
.brand b{font-size:21px;letter-spacing:-.2px;font-family:'Manrope','PlexAr',sans-serif;font-weight:800}
.brand b span{color:var(--teal)}
nav.main{display:flex;gap:2px;margin-inline-start:auto;flex-wrap:wrap}
nav.main a{color:var(--ink-2);font-size:14px;padding:8px 10px;border-radius:9px;white-space:nowrap}
nav.main a:hover{background:var(--teal-soft);color:var(--teal);text-decoration:none}
nav.main a.on{color:var(--teal);font-weight:600}
.langsw{display:flex;border:1px solid var(--line);border-radius:10px;overflow:hidden;flex:none}
.langsw button{border:0;background:#fff;color:var(--ink-2);font:inherit;font-size:13px;padding:7px 11px;cursor:pointer}
.langsw button+button{border-inline-start:1px solid var(--line)}
.langsw button.on{background:var(--teal);color:#fff}
details.mnav{display:none;margin-inline-start:auto;position:relative}
details.mnav summary{list-style:none;cursor:pointer;border:1px solid var(--line);border-radius:10px;padding:8px 11px;font-size:18px;line-height:1}
details.mnav summary::-webkit-details-marker{display:none}
details.mnav .mm{position:absolute;inset-inline-end:0;top:44px;background:#fff;border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow);padding:8px;display:grid;min-width:190px;z-index:40}
details.mnav .mm a{padding:9px 10px;border-radius:8px;color:var(--ink-2);font-size:14px}

/* crumbs */
.crumbs{font-size:13px;color:var(--ink-3);padding:16px 0 0}
.crumbs a{color:var(--ink-3)}
.crumbs span{margin:0 6px}

/* hero */
.hero{padding:16px 0 4px}
.hero-card{background:var(--surface);border:1px solid var(--line);border-radius:22px;box-shadow:var(--shadow);overflow:hidden;display:grid;grid-template-columns:1.08fr .92fr}
.hero-card.solo{grid-template-columns:1fr}
.hero-card.solo .hero-txt{max-width:880px;margin-inline:auto;text-align:center}
.hero-card.solo .logo-tile{margin-inline:auto}
.hero-card.solo .chips,.hero-card.solo .cta{justify-content:center}
.hero-txt{padding:30px 32px 28px}
.logo-tile{min-width:96px;height:96px;border:1px solid var(--line);border-radius:18px;display:inline-flex;align-items:center;justify-content:center;background:#fff;padding:10px 16px;margin-bottom:16px}
.logo-tile img{max-height:72px;max-width:150px;object-fit:contain;margin:auto}
.logo-tile.dark{background:#212263;border-color:#212263}
.logo-tile.init{width:96px;height:96px;min-width:96px;padding:0;background:var(--teal-soft);border-color:var(--line);font-size:30px;font-weight:800;color:var(--teal-deep);letter-spacing:.02em}
h1{font-size:33px;line-height:1.25;margin:0 0 6px;font-weight:700;letter-spacing:-.2px}
.nm-en{color:var(--ink-3);font-size:15px;font-family:'Manrope','PlexAr',sans-serif;margin:0 0 14px}
.lead{font-size:16.5px;color:var(--ink-2);margin:0 0 18px;max-width:60ch}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:22px}
.chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);background:#fbfcfe;border-radius:999px;padding:6px 12px;font-size:13px;color:var(--ink-2)}
.chip img{width:18px;height:13px;object-fit:cover;border-radius:2px}
.chip.hot{background:#fff7e6;border-color:#f0dcb4;color:#7a5410}
.cta{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.btn{display:inline-flex;align-items:center;gap:8px;border:0;border-radius:12px;padding:13px 20px;font:inherit;font-size:15px;font-weight:600;cursor:pointer;background:var(--teal);color:#fff}
.btn:hover{text-decoration:none;filter:brightness(1.05)}
.btn.claim{background:linear-gradient(to right,#31328C 0%,#5F3E99 100%);border-radius:999px;font-weight:800}
.btn.ghost{background:#fff;color:var(--teal);border:1px solid var(--line);font-weight:500}
.hero-photo{position:relative;min-height:320px;background:#e9edf6}
.hero-photo img{width:100%;height:100%;object-fit:cover;position:absolute;inset:0}
.hero-photo figcaption{position:absolute;inset-inline:0;bottom:0;background:linear-gradient(transparent,rgba(6,14,32,.72));color:#fff;font-size:12px;padding:26px 14px 10px}

/* facts */
.facts{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;padding:18px 0 6px}
.fact{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:13px 15px}
.fact .k{font-size:12px;color:var(--ink-3);margin-bottom:3px}
.fact .v{font-size:14.5px;font-weight:600;color:var(--ink);line-height:1.45}

/* sections */
section.blk{padding:26px 0}
.sec-h{display:flex;align-items:baseline;gap:12px;margin-bottom:14px}
.sec-h h2{font-size:22px;margin:0;font-weight:700}
.sec-h .sub{font-size:13px;color:var(--ink-3)}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:22px}
.two{display:grid;grid-template-columns:1.25fr .75fr;gap:16px}
.two>*{min-width:0}
.prose p{margin:0 0 12px;color:var(--ink-2);font-size:15.5px;line-height:1.85}
.prose p:last-child{margin-bottom:0}
.prose strong{color:var(--ink);font-weight:600}
.aside-facts{display:grid;gap:10px;align-content:start}
.mini{display:flex;justify-content:space-between;gap:12px;border-bottom:1px dashed var(--line);padding-bottom:8px;font-size:14px}
.mini:last-child{border-bottom:0;padding-bottom:0}
.mini .k{color:var(--ink-3)}
.mini .v{font-weight:600}

.cards3{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.cap{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:16px}
.cap .n{width:30px;height:30px;border-radius:9px;background:var(--teal-soft);color:var(--teal);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;margin-bottom:10px}
.cap h3{margin:0 0 4px;font-size:15.5px}
.cap p{margin:0;font-size:13.8px;color:var(--ink-2);line-height:1.7}
.tagrow{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.tag{font-size:12.5px;border:1px solid var(--line);background:#fbfcfe;border-radius:8px;padding:5px 10px;color:var(--ink-2)}

.prods{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.prod{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:8px}
.prod .ph{background:#f7f9fd;border-radius:10px;height:150px;display:flex;align-items:center;justify-content:center;padding:10px}
.prod .ph img{max-height:130px;max-width:100%;object-fit:contain}
.prod h3{font-size:14.5px;margin:0}
.prod p{margin:0;font-size:12.8px;color:var(--ink-3);line-height:1.5}

.gal{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}
.gal figure{margin:0;background:var(--surface);border:1px solid var(--line);border-radius:14px;overflow:hidden}
.gal img{width:100%;height:230px;object-fit:cover}
.gal figcaption{font-size:12.5px;color:var(--ink-3);padding:9px 12px}

/* contact */
.contact{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.contact.solo{grid-template-columns:1fr}
.kv{display:grid;gap:12px}
.kv .row{display:flex;gap:11px;align-items:flex-start}
.kv .ic{flex:none;width:32px;height:32px;border-radius:9px;background:var(--teal-soft);color:var(--teal);display:flex;align-items:center;justify-content:center}
.kv .lb{font-size:12px;color:var(--ink-3)}
.kv .vl{font-size:14.5px;font-weight:600;color:var(--ink);word-break:break-word}
.kv .vl a{color:var(--teal);font-weight:600}
.kv .note{font-size:12.5px;color:var(--ink-3);font-weight:400;margin-top:2px}

.claimbox{background:linear-gradient(150deg,#f4f3fd 0%,#eef6f4 100%);border:1px solid #dfe0f4;border-radius:var(--radius);padding:22px}
.claimbox h3{margin:0 0 8px;font-size:18px}
.claimbox p{margin:0 0 14px;font-size:14.5px;color:var(--ink-2);line-height:1.8}
.claimbox ol{margin:0 0 16px;padding-inline-start:18px;color:var(--ink-2);font-size:14px;line-height:1.9}
.claimbox .fine{font-size:12px;color:var(--ink-3);margin-top:10px}

.sources{background:#fbfcfe;border:1px dashed var(--line);border-radius:14px;padding:16px 18px}
.sources h3{margin:0 0 8px;font-size:14px;color:var(--ink-2)}
.sources ul{margin:0;padding-inline-start:18px;font-size:12.8px;color:var(--ink-3);line-height:1.9;word-break:break-word}
.sources li b{color:var(--ink-2);font-weight:600}
.sources li{display:block;margin-bottom:2px}
.sources a.su{display:block;direction:ltr;unicode-bidi:isolate;text-align:right}
body.en .sources a.su{text-align:left}

/* 30 Dec 2026, his decision: one footer across the site. The company pages carried a navy bar of
   their own; they now carry the site's white footer - the mark at 28px, the note, the four links that
   exist, and the copyright bar - so a company page and the homepage close the same way. The page's own
   line about where its data came from stays, under the copyright. */
footer.sf{background:#fff;border-top:1px solid var(--line);margin-top:26px}
footer.sf .sf-w{max-width:none;margin:0;padding:18px 28px 8px;display:flex;align-items:center;gap:18px;flex-wrap:wrap}
footer.sf .st-b{display:inline-flex;align-items:center;gap:9px;text-decoration:none;color:var(--ink);font-weight:800;font-size:1.05rem}
footer.sf .st-b img{height:28px;width:auto;flex:none}
footer.sf .st-b i{font-style:normal;color:var(--teal)}
footer.sf .sf-note{margin:0;color:var(--ink-2);font-size:13px;flex:1 1 260px;min-width:0}
footer.sf nav{display:flex;gap:16px;margin-inline-start:auto;flex-wrap:wrap}
footer.sf nav a{color:var(--ink-2);text-decoration:none;font-size:13px}
footer.sf nav a:hover{color:var(--teal);text-decoration:none}
footer.sf .sf-bar{padding:6px 28px 18px;color:var(--ink-2);font-size:12px;display:flex;flex-wrap:wrap;gap:6px 18px;justify-content:space-between}
footer.site{background:var(--teal-deep);color:#cfd3ef;margin-top:26px;padding:26px 0 30px}
footer.site .wrap{display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:space-between}
footer.site b{color:#fff;font-family:'Manrope','PlexAr',sans-serif;font-size:17px}
footer.site small{font-size:12.5px;opacity:.85}

/* dialog */
dialog{border:0;border-radius:18px;padding:0;max-width:520px;width:calc(100% - 32px);box-shadow:0 30px 80px rgba(10,30,60,.35)}
dialog::backdrop{background:rgba(10,22,45,.5)}
.dlg{padding:24px}
.dlg h3{margin:0 0 6px;font-size:19px}
.dlg p{margin:0 0 14px;font-size:14px;color:var(--ink-2);line-height:1.7}
.dlg label{display:block;font-size:12.5px;color:var(--ink-3);margin:10px 0 4px}
.dlg input{width:100%;border:1px solid var(--line);border-radius:10px;padding:11px 12px;font:inherit;font-size:14.5px}
.dlg .row{display:flex;gap:10px;margin-top:16px;align-items:center}
.dlg .fine{font-size:11.5px;color:var(--ink-3);margin-top:12px}

/* company page shell with a sidebar directory */
.pgwrap{max-width:1180px;margin:0 auto;padding:0 22px;display:grid;grid-template-columns:minmax(0,1fr) 272px;gap:0 24px;align-items:start}
.pgmain,.pgmain2{min-width:0;grid-column:1}
.pgmain{grid-row:1}
.pgmain2{grid-row:2}
.pgmain .wrap,.pgmain2 .wrap{max-width:none;padding:0}
.pgwrap.nosib{display:block}
.sib{grid-column:2;grid-row:1 / span 2;position:sticky;top:14px;background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:14px;box-shadow:var(--shadow)}
.sib h3{margin:0 0 3px;font-size:14px}
.sib .sub2{font-size:11.5px;color:var(--ink-3);margin-bottom:11px;line-height:1.5}
.sibgrid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.sibcard{display:flex;flex-direction:column;gap:6px;border:1px solid var(--line);border-radius:11px;padding:9px;text-decoration:none;color:inherit;background:#fff;min-width:0}
.sibcard:hover{border-color:var(--teal);background:var(--teal-soft)}
.sibcard .lg{width:32px;height:32px;border-radius:8px;border:1px solid var(--line);background:#fff;display:flex;align-items:center;justify-content:center;padding:4px;flex:none}
.sibcard .lg img{max-width:24px;max-height:24px;object-fit:contain}
.sibcard .lg.dark{background:#1d2145;border-color:#1d2145}
.sibcard b{font-size:11.6px;font-weight:600;line-height:1.35;display:block}
.sibcard small{font-size:9.4px;color:var(--ink-3);font-family:'Manrope','PlexAr',sans-serif;display:block;line-height:1.3}
.siball{display:block;margin-top:10px;font-size:11.5px;color:var(--teal);font-weight:600;text-align:center;border:1px solid var(--line);border-radius:9px;padding:7px;text-decoration:none}
.siball:hover{background:var(--teal-soft);border-color:var(--teal)}
.verified{display:inline-flex;align-items:center;gap:6px;background:#e9f7f0;color:#1c7a52;border:1px solid #bfe6d3;border-radius:8px;padding:4px 9px;font-size:11.5px;font-weight:600;margin-bottom:10px}
.verified i{width:13px;height:13px;border-radius:50%;background:#1c7a52;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:9px;font-style:normal;line-height:1}
.claimline{display:flex;flex-wrap:wrap;align-items:center;gap:9px;margin-top:10px;padding-top:10px;border-top:1px dashed var(--line);font-size:12.4px;color:var(--ink-3)}
.claimline span{color:var(--ink-2);font-weight:600}
.claimline a{color:var(--teal);font-weight:600;text-decoration:none}
.claimline a:hover{text-decoration:none}
.claimline a:hover{text-decoration:underline}
.claimline small{font-size:11.6px;color:var(--ink-3)}
.claimbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:6px 0 2px}
.auditline{display:flex;flex-wrap:wrap;align-items:center;gap:10px;font-size:11.8px;color:var(--ink-3);background:#fbfcfe;border:1px dashed var(--line);border-radius:10px;padding:8px 12px;margin:0 0 8px}
.auditline b{color:var(--ink-2);font-weight:600}
.auditline .rb{margin-inline-start:auto;border:1px solid var(--line);background:#fff;border-radius:8px;padding:5px 10px;font:inherit;font-size:11.5px;color:var(--teal);font-weight:600;cursor:pointer}
.auditline .rb:hover{border-color:var(--teal);background:var(--teal-soft)}
.claimbar .verified{margin-bottom:0}
.editbtn{font-size:12px;padding:6px 12px}
.galtag{display:inline-block;background:var(--teal-soft);color:var(--teal);border-radius:6px;font-size:10.5px;font-weight:600;padding:2px 7px;margin-inline-start:6px}
@media (max-width:1100px){ .pgwrap{grid-template-columns:minmax(0,1fr) 236px;gap:18px} .sibgrid{grid-template-columns:1fr} }
@media (max-width:820px){ .pgwrap{grid-template-columns:1fr;padding:0 16px;gap:14px} .pgmain{grid-row:1} .sib{grid-column:1;grid-row:2;position:static} .pgmain2{grid-row:3} .sibgrid{grid-template-columns:1fr 1fr} }

@media (max-width:980px){
  .hero-card{grid-template-columns:1fr}
  .hero-photo{min-height:230px;order:-1}
  .facts{grid-template-columns:repeat(2,1fr)}
  .two{grid-template-columns:1fr}
  .cards3,.prods{grid-template-columns:repeat(2,1fr)}
  nav.main{display:none}
  details.mnav{display:block}
}
@media (max-width:640px){
  .wrap{padding:0 16px}
  h1{font-size:26px}
  .hero-txt{padding:22px 20px 24px}
  .logo-tile{width:80px;height:80px}
  .logo-tile img{max-height:62px;max-width:62px}
  .facts{grid-template-columns:1fr}
  .cards3,.prods,.gal,.contact{grid-template-columns:1fr}
  .gal img{height:200px}
  .lead{font-size:15.5px}
  .sec-h h2{font-size:19px}
  .pv{font-size:12px}
  .pv .wrap{padding-top:7px;padding-bottom:7px}
}
"""

NAV = [
    ("الرئيسية", "Home", "/#home"),
    ("السوق", "Marketplace", "/#marketplace"),
    ("الإنتاج", "Production", "/#production"),
    ("الجودة", "Quality", "/#quality"),
    ("المستلزمات", "Supplies", "/#supplies"),
    ("الشركات", "Companies", "/#companies"),
    ("الوظائف", "Jobs", "/#jobs"),
    ("المواد الفعالة", "APIs", "/#apis"),
    ("السير الذاتية", "CVs", "/#cvs"),
    ("الاشتراكات", "Subscriptions", "/#plans"),
]

# 16 Dec 2026: the page nav mirrors the live site nav, item for item, in the same order and with the
# same words and destinations. It was checked against the live bar itself on 16 Dec (pharmandi.com
# ?lang=ar), which reads: الرئيسية، الماركت بليس، الإنتاج، الجودة، المستلزمات، الشركات، الوظائف، المواد
# الفعالة، السير الذاتية، الاشتراكات. Anything the live bar drops comes out here too, so a page and the
# home page never disagree about the bar.
def nav_html():
    out = ""
    for ar, en, href in NAV:
        c = ' class="on"' if href == "/#companies" else ""
        out += f'<a href="{href}"{c}>{T(ar, en)}</a>'
    return out

CSS = CSS + CHIP_CSS

# 17 Dec 2026: the company page header is the site header, so it carries the site's own header rules.
HOME_HEADER_CSS = r"""
header.top{position:sticky;top:0;z-index:60;background:var(--surface);border-bottom:1px solid var(--line)}
.topbar{display:flex;align-items:center;gap:18px;padding:12px 0}
.wordmark{font-size:1.55rem;font-weight:800;letter-spacing:-.02em;color:var(--ink);text-decoration:none;white-space:nowrap}
.wordmark span{color:var(--teal)}
nav.main{display:flex;gap:4px;margin-inline-start:12px;flex-wrap:wrap}
nav.main a{color:var(--ink);text-decoration:none;font-weight:600;font-size:.95rem;
    padding:9px 13px;border-radius:9px}
nav.main a:hover{background:var(--teal-soft)}
.top-actions{margin-inline-start:auto;display:flex;gap:10px;align-items:center}
.lang-toggle{display:flex;border:1.5px solid var(--line);border-radius:999px;overflow:hidden;background:var(--surface)}
.lang-toggle button{border:0;background:transparent;padding:6px 14px;font-weight:700;color:var(--ink-2)}
.lang-toggle button.on{background:var(--teal);color:#fff}
header.top .btn{display:inline-flex;align-items:center;gap:8px;border-radius:10px;border:1.5px solid var(--teal);
    background:var(--teal);color:#fff;font-weight:700;padding:9px 18px;text-decoration:none;font-size:.95rem}
header.top .btn.ghost{background:transparent;color:var(--teal-deep)}
header.top .btn:hover{filter:brightness(1.06)}
.burger{display:none;border:1.5px solid var(--line);background:var(--surface);border-radius:10px;
    width:44px;height:44px;font-size:1.25rem;color:var(--ink)}
.avatar-chip{display:none;align-items:center;gap:8px;font-weight:700}
.avatar-chip .dot{width:36px;height:36px;border-radius:50%;background:var(--teal);color:#fff;
    display:grid;place-items:center;font-weight:800}
.ticker{background:#ffffff;color:var(--teal-deep);overflow:hidden;position:relative;border-top:1px solid var(--line)}
.ticker-track{display:flex;align-items:center;gap:0;width:max-content;min-height:42px;box-sizing:border-box;animation:tick 240s linear infinite;padding:8px 0}
.ticker:hover .ticker-track{animation-play-state:paused}
.ticker-track span{color:var(--teal-deep);font-size:.88rem;font-weight:600;
    padding:2px 26px;white-space:nowrap;border-inline-end:1px solid var(--line)}
.ticker-track span.soon{min-width:34vw;box-sizing:border-box;text-align:center}
[dir="rtl"] .ticker-track{animation-name:tickr}
.searchbox{display:flex;background:var(--surface);border:1.5px solid var(--line);border-radius:14px;
    padding:6px;box-shadow:var(--shadow);position:relative;max-width:36rem}
.searchbox input{flex:1;border:0;background:transparent;color:var(--ink);font:inherit;padding:8px 12px;min-width:0}
.searchbox input:focus{outline:none}
.search-results{position:absolute;top:calc(100% + 8px);inset-inline:0;background:var(--surface);
    border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow);overflow:hidden;display:none;z-index:30}
.search-results.open{display:block}
.search-results button{display:flex;width:100%;gap:10px;align-items:center;border:0;background:transparent;
    padding:12px 14px;text-align:start;color:var(--ink);font-weight:600}
.search-results button:hover{background:var(--teal-soft)}
.search-results .tag{font-size:.72rem;font-weight:800;color:var(--teal-deep);background:var(--teal-soft);
    border-radius:6px;padding:2px 8px;text-transform:uppercase;letter-spacing:.04em}
header.top a:focus-visible,header.top button:focus-visible,header.top input:focus-visible,header.top select:focus-visible{outline-color:#fff;box-shadow:0 0 0 2px #212263}
@media (max-width:760px){header.top .btn,header.top .signin-btn,header.top .avatar-chip{min-height:44px;min-width:44px}
header.top nav.main a{display:inline-flex;align-items:center;min-height:44px}}
.steps .arr{color:var(--line);align-self:center}
.mini{font-size:.8rem;font-weight:700;color:var(--ink-2)}
header.top .btn.small{padding:7px 14px;font-size:.88rem}
header.top .btn.danger{background:#b42318;border-color:#b42318;color:#fff}
header.top .btn.success{background:#2c3190;border-color:#2c3190;color:#fff}
.bell{position:relative;display:none;align-items:center;justify-content:center;width:42px;height:42px;border-radius:50%;border:1.5px solid rgba(255,255,255,.55);background:transparent;color:#fff;cursor:pointer;min-height:0}
.bell:hover{background:rgba(255,255,255,.12)}
.bell-n{position:absolute;top:-5px;inset-inline-end:-5px;min-width:20px;height:20px;padding:0 5px;border-radius:999px;background:#d92d20;color:#fff;font-size:.74rem;font-weight:800;display:flex;align-items:center;justify-content:center;border:2px solid #0b3a73}
.bell.zero .bell-n{display:none}
.cart-btn{position:relative;display:none;align-items:center;justify-content:center;width:42px;height:42px;border-radius:50%;border:1.5px solid rgba(255,255,255,.55);background:transparent;color:#fff;cursor:pointer;min-height:0}
.cart-btn:hover{background:rgba(255,255,255,.12)}
.cart-btn .bell-n{background:var(--teal)}
.cart-btn.zero .bell-n{display:none}
.avatar-chip{background:transparent;border:0;padding:0;cursor:pointer;min-height:0;color:inherit}
.avatar-chip .dot{border:2px solid rgba(255,255,255,.7)}
.acct{position:relative;display:flex;align-items:center}
.acct-menu{display:none;position:absolute;top:calc(100% + 8px);inset-inline-end:0;min-width:240px;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:14px;box-shadow:0 14px 40px rgba(33,34,99,.25);padding:8px;z-index:120}
.acct-menu.open{display:block}
.acct-who{padding:10px 12px 12px;border-bottom:1px solid var(--line);margin-bottom:6px;display:flex;flex-direction:column;gap:2px;overflow-wrap:anywhere}
.acct-who span{color:var(--ink-2);font-size:.85rem;font-weight:600}
.acct-menu button{display:flex;width:100%;align-items:center;justify-content:space-between;gap:10px;background:transparent;border:0;border-radius:9px;padding:10px 12px;font:inherit;font-weight:700;color:var(--ink);cursor:pointer;text-align:start}
.acct-menu button:hover{background:var(--teal-soft)}
.acct-menu button i{font-style:normal;background:var(--teal-soft);color:var(--teal-deep);border-radius:999px;padding:1px 9px;font-size:.8rem}
.acct-menu button.out{color:#b42318;border-top:1px solid var(--line);border-radius:0 0 9px 9px;margin-top:6px}
.bell-menu{position:fixed;z-index:300;background:var(--surface);color:var(--ink);border:1.5px solid var(--line);border-radius:14px;box-shadow:0 14px 40px rgba(33,34,99,.28);display:none;overflow:hidden;max-height:min(70vh,520px);overflow-y:auto}
.bell-menu.open{display:block}
#proc-list .card p.mini,#qc-list .card p.mini{display:none}
.api-dd-btn .arr{color:var(--ink-2);transition:transform .15s}
.api-dd.open .api-dd-btn .arr{transform:rotate(180deg)}
.cdL-ev .ev.miss .sh{background:rgba(148,163,184,.16);color:#8494a8}
.cdA-claims .lbl{font-size:.7rem;font-weight:800;letter-spacing:.04em;color:#6b7d95;text-transform:uppercase}
.acct-menu .mi,.acct-menu .big-dot,.acct-grp{display:none}
.acct-menu button span{flex:1}
.acct[data-v="b"] .acct-menu{min-width:290px;padding:10px}
.acct[data-v="b"] .acct-grp{display:block;font-size:.7rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-2);padding:10px 12px 4px}
.acct[data-v="b"] .acct-menu .mi{display:block;flex:none;color:var(--teal-deep)}
.acct[data-v="b"] .acct-menu button.out{border:1.5px solid #f1b7b0;border-radius:10px;margin-top:10px;justify-content:center;color:#b42318}
.acct[data-v="b"] .acct-menu button.out span{flex:none}
.acct[data-v="b"] .acct-menu button.out .mi{color:#b42318}
.acct[data-v="c"] .acct-menu{position:fixed;top:0;bottom:0;inset-inline-end:0;width:min(340px,92vw);border-radius:0;border:0;padding:0;overflow:auto;box-shadow:-10px 0 40px rgba(33,34,99,.3);flex-direction:column}
.acct[data-v="c"] .acct-menu.open{display:grid;grid-template-columns:1fr 1fr;align-content:start;gap:10px;padding:0 14px 16px}
.acct[data-v="c"] .acct-who{grid-column:1/-1;background:var(--navy,#0a3a6e);color:#fff;margin:0 -14px 6px;padding:26px 18px 20px;border:0;align-items:flex-start;gap:4px}
.acct[data-v="c"] .acct-who span{color:#cfe0f3}
.acct[data-v="c"] .acct-who .big-dot{display:inline-flex;width:56px;height:56px;border-radius:50%;background:#fff;color:#2c3190;font-size:1.6rem;font-weight:800;align-items:center;justify-content:center;margin-bottom:8px}
.acct[data-v="c"] .acct-menu>button{flex-direction:column;justify-content:center;text-align:center;gap:6px;margin:0;width:auto;min-width:0;border:1px solid var(--line);border-radius:12px;padding:16px 8px;position:relative}
.acct[data-v="c"] .acct-menu>button span{flex:none;font-size:.9rem}
.acct[data-v="c"] .acct-menu .mi{display:block;color:var(--teal-deep);width:24px;height:24px}
.acct[data-v="c"] .acct-menu button i{position:absolute;top:8px;inset-inline-end:8px}
.acct[data-v="c"] .acct-menu button.out{grid-column:1/-1;flex-direction:row;justify-content:center;color:#b42318;border-color:#f1b7b0;margin:8px 0 0;padding:12px}
.acct[data-v="c"] .acct-menu button.out .mi{color:#b42318;width:18px;height:18px}
.acct-field{margin-bottom:10px}
@media (max-width:760px){.wordmark{font-size:1.2rem}
.lang-toggle button{padding:6px 9px}
.top-actions{gap:7px}
#signin-btn{padding:8px 11px}
nav.main{display:none;position:absolute;top:100%;inset-inline:0;background:var(--surface);
      border-bottom:1px solid var(--line);flex-direction:column;padding:10px 16px 16px;gap:2px}
nav.main.open{display:flex}
nav.main a{padding:12px 10px}
.burger{display:grid;place-items:center}
header.top .wrap{position:relative}
.signin-txt{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}}
nav.main{flex-wrap:nowrap;gap:2px;margin-inline-start:8px}
nav.main a{font-size:.9rem;padding:8px 10px;white-space:nowrap}
.top-actions{flex-shrink:0}
#signin-btn{white-space:nowrap}
.topbar{gap:12px}
nav.main a.cur{background:var(--teal);color:#fff}
@media (max-width:1240px){nav.main a{font-size:.85rem;padding:7px 7px}
.wordmark{font-size:1.35rem}}
footer .foot-logo .wm-mark{height:32px}
footer .foot-logo .wm::after{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 8' preserveAspectRatio='none'%3E%3Cpath d='M0 7 Q50 -3 100 6 Q50 1.6 0 7Z' fill='%231eaaaf'/%3E%3C/svg%3E")}
header.top nav.main a:first-child{margin-inline-start:-10px}
.comp-dd{position:relative}
.comp-dd-btn{display:flex;align-items:center;gap:10px;height:100%;min-width:240px;padding:12px 16px;border:1.5px solid var(--line);border-radius:12px;background:var(--surface);font:inherit;font-weight:700;color:var(--ink);cursor:pointer;text-align:start}
.comp-dd-btn .lbl{flex:1;display:flex;align-items:center;gap:8px}
.comp-dd-btn img,.comp-dd-menu img{width:22px;height:15px;object-fit:cover;border-radius:2px}
.comp-dd-btn .arr{transition:transform .15s}
.comp-dd.open .arr{transform:rotate(180deg)}
.comp-dd-menu{display:none;position:absolute;top:calc(100% + 6px);inset-inline-start:0;min-width:100%;max-height:340px;overflow:auto;background:var(--surface);border:1.5px solid var(--line);border-radius:12px;box-shadow:0 14px 34px rgba(33,34,99,.16);padding:6px;z-index:50}
.comp-dd.open .comp-dd-menu{display:block}
.lang-dd .comp-dd-btn{min-width:132px;padding:9px 14px}
.lang-dd .comp-dd-menu{min-width:170px;max-height:min(480px,calc(100vh - 90px))}
.lang-dd img.lflag{width:22px;height:16px;object-fit:cover;border-radius:3px;border:1px solid rgba(0,0,0,.18);flex:none}
.lang-dd .lbl{display:inline-flex;align-items:center;gap:8px}
.lang-dd .comp-dd-menu button{display:flex;align-items:center;gap:9px}
.comp-dd-menu button{display:flex;align-items:center;gap:10px;width:100%;padding:9px 12px;border:0;background:transparent;border-radius:8px;font:inherit;font-weight:600;color:var(--ink);cursor:pointer;text-align:start;white-space:nowrap}
.comp-dd-menu button:hover{background:var(--teal-soft)}
.comp-dd-menu button.sel{background:var(--teal-soft);color:var(--teal-deep);font-weight:800}
header.top{background:var(--teal);border-bottom:0}
header.top .wordmark{color:#fff}
header.top .wordmark span{color:#9ec2ec}
header.top .wordmark.has-mark{display:inline-flex;align-items:center;gap:9px}
.wm-mark{height:38px;width:auto;max-width:none;flex:none;transform:translateY(1px)}
.wm{font-weight:inherit;position:relative;display:inline-block;padding-bottom:4px}
.wm::after{content:"";position:absolute;left:0;right:0;bottom:0;height:8px;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 8' preserveAspectRatio='none'%3E%3Cpath d='M0 7 Q50 -3 100 6 Q50 1.6 0 7Z' fill='%234fd1d0'/%3E%3C/svg%3E") center/100% 100% no-repeat}
@media (max-width:640px){.wm-mark{height:30px}}
header.top .burger{border-color:rgba(255,255,255,.45);background:transparent;color:#fff}
header.top .searchbox{flex:1 1 auto;max-width:640px;background:#fff;border:0;border-radius:999px;
    box-shadow:0 2px 12px rgba(4,20,44,.22);padding:5px}
header.top .searchbox .btn{border-radius:999px}
header.top nav.main{margin:0;padding:0 0 10px;background:var(--teal)}
header.top nav.main a{color:#e8f0f9}
header.top nav.main a:hover{background:rgba(255,255,255,.15);color:#fff}
header.top .lang-toggle{border-color:rgba(255,255,255,.5);background:transparent}
header.top .lang-toggle button{color:#d3d6f2}
header.top .lang-toggle button.on{background:#fff;color:var(--teal-deep)}
header.top #signin-btn{background:transparent;border-color:#fff;color:#fff}
/* 27 Dec 2026, the audit's viewport matrix: on a phone in Arabic the bar ran off the screen. The
   .wrap is a flex row and the topbar is a flex item, so its default min-width:auto made it as wide
   as its widest row could be - 418px at a 360px viewport - and in RTL that overflow went left, with
   the sign-in control at x=-86, outside the screen. The topbar now may shrink to the column, and the
   search field inside it is a fluid 100% of that column instead of inheriting the overflow. */
header.top .topbar{min-width:0}
header.top .top-actions{min-width:0}
@media (max-width:760px){header.top .topbar{flex-wrap:wrap}/* 29 Dec 2026, his instruction tonight: a company page on a phone put a centred logo at 84 while the
   homepage puts it at 28. The phone header is the homepage's now: logo first at the site's 28px in a
   28px gutter, controls on the right, the menu last, the search on its own row below. */
header.top .wrap{padding:0 28px}header.top .topbar{justify-content:flex-start}header.top .wordmark{order:1;margin-inline-end:auto}header.top .top-actions{order:2}header.top .burger{order:3;display:inline-flex}header.top .wm-mark{height:28px}
header.top .searchbox{order:6;flex:1 1 100%;max-width:none;min-width:0;width:100%;box-sizing:border-box}
/* the language control is a 34px square on a phone, and its label used to spill out of that square and
   sit on top of the wordmark. The site's own bar shows the globe alone at this size; so does this one. */
header.top #lang-dd .comp-dd-btn .t-ar,header.top #lang-dd .comp-dd-btn .t-en{display:none}
header.top #lang-dd .comp-dd-btn .arr{width:13px;height:13px}}
header.top nav.main a.cur{background:#fff;color:var(--teal-deep)}
header.top .comp-dd-btn{background:transparent;border-color:rgba(255,255,255,.5);color:#fff}
header.top .comp-dd-menu button{color:var(--ink)}
header.top .comp-dd-menu button.sel,header.top .comp-dd-menu button:hover{background:var(--teal-soft)}
header.top .ticker{border-top:0}
header.top{background:linear-gradient(135deg,#212263 0%,#2c3190 55%,#3c41a9 100%)}
header.top nav.main{background:transparent}
@media (max-width:760px){header.top nav.main{background:#2c3190;padding:50px 16px 16px}}
@media (min-width:761px) and (max-width:1100px){header.top .wrap{position:relative}
.burger{display:grid;place-items:center}
header.top .topbar{flex-wrap:wrap}
header.top .searchbox{order:6;flex:1 1 100%;max-width:none;min-width:0;width:100%;box-sizing:border-box}
header.top nav.main{display:none;position:absolute;top:100%;inset-inline:0;flex-direction:column;
      gap:2px;padding:57px 16px 16px;background:#2c3190;border-bottom:1px solid rgba(255,255,255,.18);
      max-height:calc(100vh - 64px);overflow-y:auto;box-shadow:0 14px 28px rgba(6,14,36,.3)}
header.top nav.main.open{display:flex}
header.top nav.main a{padding:12px 10px;font-size:.95rem}}
header.top .wordmark span{color:#b9c0f5}
header.top nav.main a.cur{background:#fff;color:#212263}
header.top .searchbox .btn{background:#212263;border-color:#212263}
header.top .ticker{background:linear-gradient(90deg,#2a2d85,#3c41a9);border-top:1px solid rgba(255,255,255,.18)}
header.top .ticker-track span{color:#fff}
nav.main{margin-inline-start:0}
.cv-lock .mini{margin-top:12px;max-width:640px}
.cv-mine-in .mini{display:block}
/* 17 Dec 2026: the search results list links to company pages, not buttons; and an empty result says so. */
.search-results a{display:flex;width:100%;gap:10px;align-items:center;padding:9px 12px;border-radius:8px;
    color:var(--ink);text-decoration:none;font-weight:600;font-size:14px}
.search-results a:hover{background:var(--teal-soft)}
.search-results .tag{font-size:11px;font-weight:700;color:var(--teal-deep);background:var(--teal-soft);
    border-radius:6px;padding:2px 7px;white-space:nowrap}
.search-results .no-hit{padding:10px 12px;color:var(--ink-2);font-size:14px}


/* 17 Dec 2026: the header keeps the site's own column and type scale, so it lines up with the site
   header to the pixel rather than with the narrower company-page column below it. */
header.top .wrap{max-width:1440px;margin:0 auto;padding:0 clamp(16px,3vw,40px)}
header.top{line-height:1.55}
/* 25 Dec 2026, his word: the bar takes the whole page and is the same on every page of the site.
   The company profiles carry the same full-width slim bar as the main site, fixed at the top. */
header.top{position:fixed;top:0;inset-inline:0;z-index:80;height:56px;background:#fff;border-bottom:1px solid rgba(10,30,60,.10);box-shadow:none}
header.top .wrap{max-width:none;width:100%;margin:0;padding:0 28px;height:56px;display:flex;align-items:center;gap:24px}
header.top .topbar{height:56px;padding:0}
header.top .wordmark .wm-mark{height:28px;width:auto}
header.top .wordmark{font-size:1.12rem}
header.top #lang-dd .comp-dd-btn{width:34px;min-width:34px;height:34px;padding:0;display:inline-flex;align-items:center;justify-content:center}
header.top #signin-btn{min-height:34px;padding:6px 14px;font-size:14px}
body{padding-top:56px}
html{scroll-padding-top:56px}
header.top{z-index:900 !important;background:#fff !important;color:#0a1e3c}
header.top .wordmark{flex:0 0 auto;display:inline-flex;align-items:center;gap:9px;white-space:nowrap;overflow:visible;color:#0a1e3c}
header.top .wordmark .wm{color:#0a1e3c}
header.top .wordmark .wm span{color:#2c3190}
header.top nav.main{flex:0 0 auto}
header.top nav.main a{color:#44597a}
header.top nav.main a:hover,header.top nav.main a.cur{color:#212263}
header.top .top-actions{flex:0 0 auto;color:#0a1e3c}
header.top #lang-dd .comp-dd-btn{color:#0a1e3c;border-color:#dfe5f0}
/* 27 Dec 2026: on a phone the bar carries a second row, the search field, and the bar was a fixed 56px
   while that row sat below it - the pill floated over the page with no white band behind it, and the
   text underneath showed around its corners. On phones the bar is now as tall as its own rows and the
   page starts below it. Desktop is untouched: the search field is not in the bar there. */
@media (max-width:760px){
  header.top{height:auto}
  header.top .wrap{height:auto;flex-wrap:wrap;padding-top:6px;padding-bottom:6px}
  header.top .topbar{height:auto;min-height:56px;padding:0}
  /* 27 Dec 2026: below 761px the sign-in control kept the old white-on-white treatment meant for the
     teal bar, on a bar that is now white - so the control was in the viewport and invisible. The navy
     pill the desktop bar uses applies here too. */
  header.top #signin-btn{background:#2c3190;border:0;color:#fff;border-radius:999px}
  body{padding-top:124px}
  html{scroll-padding-top:124px}
}
@media (min-width:761px){
  header.top .topbar{display:contents}
  header.top .wordmark{order:1}
  header.top .searchbox{display:none}
  header.top nav.main{order:2;margin-inline:auto;padding:0;background:transparent;border:0;display:flex;gap:17px;font-size:14.5px}
  header.top .top-actions{order:3;display:flex;align-items:center;gap:10px;margin-inline-start:0}
  header.top .burger{display:none}
  /* 25 Dec 2026: the menu sits on the bar's own centre line, as it does on the site, and never wraps onto
     a second row in any state. */
  header.top nav.main{flex-wrap:nowrap;white-space:nowrap}
  header.top nav.main a{padding:0}
  /* the site bar's language control is the globe on its own inside a 34px circle; the word beside it was
     overflowing the circle here and reading as a second, wider control. */
  header.top #lang-dd .lbl span,header.top #lang-dd .arr{display:none}
  /* the old navy bar painted this button white, which on the white bar made it invisible; it takes the
     site bar's navy pill instead. */
  header.top #signin-btn{background:#2c3190;border:0;color:#fff;border-radius:999px;display:inline-flex;align-items:center;gap:7px}
  header.top .top-actions{flex-wrap:nowrap}
}
"""
CSS = CSS + HOME_HEADER_CSS

# 16 Dec 2026: the site build turns this on. The preview banner says the page is not published, which is
# true of a preview and false of a page on pharmandi.com, so the same template serves both.
SITE = False

CO_INDEX = "[]"

def header(d):
    # 17 Dec 2026: the header is the site header, lifted from the claim page (the home page's own header),
    # because a company page is part of the site and must not look like a different site. Same lockup,
    # same search field, same nav, same language control; the page's own script makes them work.
    # 25 Dec 2026, his word: the bar is the same on every page of the site, so the company pages carry the
    # site bar's own menu, in the site bar's own order. Home is the wordmark's job and is hidden by the same
    # rule the site uses; Subscriptions is not in the site bar's menu; Admin is present but hidden until an
    # admin session says otherwise, exactly as on the site.
    nav = ""
    for ar, en, href in NAV:
        sec = href.split('#')[-1]
        if sec == 'plans':
            continue
        cur = ' class="cur"' if sec == 'companies' else ''
        hidden = ' style="display:none"' if sec == 'home' else ''
        nav += f'<a href="/#{sec}" data-sec="{sec}"{cur}{hidden}>{T(ar, en)}</a>'
    nav += f'<a href="/#owner" id="nav-owner" data-sec="owner" style="display:none">{T("الإدارة","Admin")}</a>'
    # 26 Dec 2026: this banner was a plain string holding {T(...)}, so any page that is not the published
    # site (the company dashboard) printed the Python expression itself across the top of the page.
    banner = "" if SITE else f"""
<div class="pv"><div class="wrap">
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v5M12 16.5v.5"/></svg>
  <span>{T('<b>معاينة</b> — صفحة شركة تجريبية أُنشئت من بيانات الشركة الرسمية. لم تُنشر على الموقع ولم تُرسل لأي شركة.', PV_EN)}</span>
</div></div>"""
    return f"""{banner}
<header class="top">
  <div class="wrap">
    <div class="topbar">
      <button class="burger" id="burger" type="button" aria-label="Menu" aria-controls="mainnav" aria-expanded="false">☰</button>
      <a class="wordmark has-mark" href="/" data-home aria-label="Pharmandi"><img class="wm-mark" src="/mark-gear-p-navy.png" width="132" height="120" alt="" /><b class="wm">Pharma<span>ndi</span></b></a>
      <div class="searchbox">
        <input id="search" type="search" data-ph-ar="ابحث عن شركة…" data-ph-en="Search a company…" placeholder="ابحث عن شركة…" autocomplete="off" />
        <button class="btn" id="search-btn" type="button">{T('بحث','Search')}</button>
        <div class="search-results" id="search-results"></div>
      </div>
      <div class="top-actions">
        <div class="comp-dd lang-dd" id="lang-dd">
          <button type="button" class="comp-dd-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Language"><span class="lbl"><svg class="globe" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg><span class="t-ar">Arabic</span><span class="t-en">English</span></span><svg class="arr" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></button>
          <div class="comp-dd-menu" role="listbox"><button type="button" role="option" data-lang="ar">العربية</button><button type="button" role="option" data-lang="en">English</button></div>
        </div>
        <div class="acct" id="acct" data-v="a" aria-hidden="true"></div>
        <a class="btn" id="signin-btn" href="/" data-home><span class="signin-txt">{T('تسجيل الدخول','Sign in')}</span><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex:none;vertical-align:-2px"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></a>
      </div>
    </div>
    <nav class="main" id="mainnav">
      {nav}
    </nav>
  </div>
</header>
<script type="application/json" id="co-index">{CO_INDEX}</script>
"""

def crumbs(d):
    return f"""<div class="wrap"><div class="crumbs"><a href="#">{T('الرئيسية','Home')}</a><span>/</span><a href="#">{T('الشركات','Companies')}</a><span>/</span>{T(d['name_ar'], d['name_en_short'])}</div></div>"""

def hero(d):
    chips = "".join(f'<span class="chip">{c}</span>' for c in d["chips"])
    claim_btn = ''
    # 17 Dec 2026: a record with no published photograph gets the one-column hero. It used to render an
    # empty <figure> with an empty <img>, which drew a blank grey panel on 101 of the 160 pages.
    # 17 Dec 2026: a company that publishes no logo gets its initials in the tile, never an empty frame.
    if d.get('logo'):
        # 17 Dec 2026: the tile used to be white, so the thirteen companies whose published mark is white
        # artwork (Amoun, Adwia, Stada, Uhlmann, Zambon, Esteve, Avalon, Nerhadou, Mymsa, Frewitt,
        # Laprophan, Tianfeng, Zhejiang Huahai) drew white on white and the tile read as an empty box. The
        # tile now carries one light neutral surface for every company, measured to show both white and
        # dark marks, so no logo depends on a per-logo brightness flag. The old "dark" class is gone with
        # the flag: it was wrong in both directions (six white marks unmarked, thirteen dark ones marked).
        logo_tile = (f'<div class="logo-tile{" dark" if d.get("logo_dark") else ""}">'
                     f'<img src="{d["logo"]}" alt="{html.escape(d["name_en_short"])} logo" /></div>')
    else:
        # 21 Dec 2026: no Latin name means no letters. The tile draws a neutral company glyph rather
        # than an Arabic letter or a manufactured transliteration.
        _ini = html.escape(d.get("initials") or "")
        logo_tile = (f'<div class="logo-tile init" aria-hidden="true">{_ini}</div>' if _ini
                     else f'<div class="logo-tile init glyph" aria-hidden="true">{GLYPH_HERO}</div>')
    if d.get('hero_img'):
        card_cls, hero_photo = 'hero-card', (f'<figure class="hero-photo"><img src="{d["hero_img"]}" alt="" />'
                                             f'<figcaption>{T(d["hero_cap_ar"], d["hero_cap_en"])}</figcaption></figure>')
    else:
        card_cls, hero_photo = 'hero-card solo', ''
    # 17 Dec 2026: the line under the title carries the company's name in the reader's other language, so
    # the two lines never print the same string. A record that holds one name has no second line at all -
    # it used to fall back to the title's own language and print the name twice.
    nm_line = (f'<p class="nm-en">{T(d["name_line_ar"], d["name_line_en"])}</p>'
               if (d.get('name_line_ar') or d.get('name_line_en')) else '')
    return f"""
<div class="hero"><div class="wrap"><div class="{card_cls}">
  <div class="hero-txt">
    {logo_tile}
    <h1>{T(d['name_ar'], d['name_en_short'])}{d.get('vchip','')}{badge_slot(d.get('slug'))}</h1>
    {nm_line}
    <p class="lead">{T(d['lead_ar'], d['lead_en'])}</p>
    <div class="chips">{chips}</div>
    <div class="cta">
      {claim_btn}
      <a class="btn ghost" href="{d['site']}" target="_blank" rel="noopener">{T('الموقع الرسمي','Official website')} ↗</a>
    </div>
  </div>
  {hero_photo}
</div></div></div>
"""

def facts(d):
    items = "".join(f'<div class="fact"><div class="k">{T(k[0],k[1])}</div><div class="v">{T(v[0],v[1])}</div></div>' for k, v in d["facts"])
    line = '' if d.get('claimed') else (
        '<div class="claimline">'
        + f'<span>{T("هل هذه شركتك؟","Is this your company?")}</span>'
        + f'<a href="/?lang=ar#claim-{d["slug"]}">{T("استلم الصفحة وعدّلها","Claim this page and edit it")} {T("←","→")}</a>'
        + f'<small>{T("الدخول ببريد عمل، وليس بريدًا مجانيًا، ويُراجع الطلب قبل فتح أي حق تعديل.","Sign in with a work email, not a free one; the claim is reviewed before any editing right opens.")}</small>'
        + '</div>')
    return f'<div class="wrap"><div class="facts">{items}</div>{line}</div>'

def about(d):
    paras = "".join(f'<p>{T(a, e)}</p>' for a, e in d["about"])
    # AUD-02 (27 Dec 2026): 386 pages have no description at all, and the section drew an empty card under
    # its heading. A page with nothing published says so in one line; no description is written by us.
    if not paras:
        paras = f'<p class="fine about-empty">{T("لا يوجد وصف منشور لهذه الشركة حتى الآن، ولا نكتب وصفًا من عندنا.","There is no published description for this company yet, and we do not write one ourselves.")}</p>'
    mini = "".join(f'<div class="mini"><span class="k">{T(k[0],k[1])}</span><span class="v">{T(v[0],v[1])}</span></div>' for k, v in d["mini"])
    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T('نبذة عن الشركة','About the company')}</h2><span class="sub">{T('كل ما هنا منقول من مصادر الشركة نفسها',"Everything here comes from the company's own sources") if d.get('site') else T('كل ما هنا منقول من القائمة الرسمية المذكورة تحت',"Everything here comes from the official roster cited below")}</span></div>
  <div class="two">
    <div class="card prose">{paras}</div>
    <div class="card aside-facts">{mini}</div>
  </div>
</div></section>"""

def capability(d):
    cards = ""
    for i, (h_ar, h_en, p_ar, p_en) in enumerate(d["caps"], 1):
        cards += f'<div class="cap"><div class="n">{i}</div><h3>{T(h_ar,h_en)}</h3><p>{T(p_ar,p_en)}</p></div>'
    tags = "".join(f'<span class="tag">{T(a,e)}</span>' for a, e in d["tags"])
    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T(d['cap_title_ar'], d['cap_title_en'])}</h2></div>
  <div class="cards3">{cards}</div>
  <div class="tagrow">{tags}</div>
</div></section>"""

def products(d):
    items = ""
    for name_ar, name_en, sub_ar, sub_en, img in d["products"]:
        ph = f'<div class="ph"><img src="{img}" alt="{html.escape(name_en)}" loading="lazy" /></div>' if img else ""
        items += f'<div class="prod">{ph}<h3>{T(name_ar, name_en)}</h3><p>{T(sub_ar, sub_en)}</p></div>'
    # 17 Dec 2026: most records state what the company makes as one sourced paragraph rather than as
    # product cards. That paragraph is the block that answers "what does this company make", so it
    # renders as prose inside the same section instead of the section disappearing.
    prose = ""
    ta, te = d.get('prod_text_ar') or '', d.get('prod_text_en') or ''
    if ta or te:
        # 18 Dec 2026: the products line is a list of Latin product names with Arabic glue words around
        # them. Inside an RTL paragraph the browser reverses the order of those Latin runs and glues the
        # "\u0648" onto the next name, which read on the live page as "AUG Derma Brucareg Aspirin ...
        # Aciacnt". dir="auto" takes the direction from the first strong character: a Latin-first list keeps
        # its own order, and an Arabic-first line still reads right to left.
        prose = f'<div class="card prose"><p dir="auto">{T(ta, te)}</p></div>'
    body = f'<div class="prods">{items}</div>' if items else prose
    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T(d['prod_title_ar'], d['prod_title_en'])}</h2><span class="sub">{T(d['prod_sub_ar'], d['prod_sub_en'])}</span></div>
  {body}
</div></section>"""

def gallery(d):
    figs = ""
    for i, (img, ca, ce) in enumerate(d["gallery"]):
        tag = '<span class="galtag">' + T('رفعتها الشركة', 'Uploaded by the company') + '</span>' if (d.get('claimed') and i == 0) else ''
        figs += f'<figure><img src="{img}" alt="" loading="lazy" /><figcaption>{T(ca, ce)}{tag}</figcaption></figure>'
    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T('صور من الشركة','Photographs')}</h2><span class="sub">{T('مصدرها موقع الشركة الرسمي',"From the company's own website")}</span></div>
  <div class="gal">{figs}</div>
</div></section>"""

ICON = {
 "pin": '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="3"/></svg>',
 "tel": '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.2a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>',
 "mail": '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
 "web": '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 4 10 15 15 0 0 1-4 10 15 15 0 0 1-4-10 15 15 0 0 1 4-10z"/></svg>',
 "fax": '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/></svg>',
}

def contact(d):
    rows = ""
    for ic, lab_ar, lab_en, val_ar, val_en, note_ar, note_en in d["contact"]:
        note = f'<div class="note">{T(note_ar, note_en)}</div>' if (note_ar or note_en) else ""
        # 17 Dec 2026: a phone number, an email address and a website are the same text in both
        # languages. Wrapped in the bilingual span pair they printed the value twice in the page
        # text; they now print once and stay clickable.
        if val_ar and val_ar == val_en:
            v = html.escape(val_ar)
            if ic == 'mail':
                val = f'<a href="mailto:{v}" dir="ltr">{v}</a>'
            elif ic == 'tel':
                val = f'<a href="tel:{html.escape(val_ar.replace(" ", ""))}" dir="ltr">{v}</a>'
            elif ic == 'web':
                val = f'<a href="{v}" target="_blank" rel="noopener" dir="ltr">{v}</a>'
            else:
                val = f'<span dir="ltr">{v}</span>'
        else:
            val = T(val_ar, val_en)
        rows += f'<div class="row"><div class="ic">{ICON[ic]}</div><div><div class="lb">{T(lab_ar, lab_en)}</div><div class="vl">{val}</div>{note}</div></div>'
    # 21 Dec 2026: a company with no contact facts of its own (a roster-only plant whose only place is
    # the governorate already shown in the chips) got an empty white card beside the claim box. No card
    # when there is nothing to put in it; the claim box takes the width.
    kv = f'<div class="card kv">{rows}</div>' if rows else ""
    cls = "contact" if rows else "contact solo"
    # 21 Dec 2026: a roster-only page was telling the company "this page was built from the data your
    # company publishes on its own website" when the record came from a ministry or league roster and
    # the company may have no website at all. The line now says where the data really came from.
    built_from = (T('هذه الصفحة مبنية على البيانات التي تنشرها شركتكم على موقعها الرسمي. استلموها في دقيقة، وعدّلوا ما تشاؤون.',
                    'This page was built from the data your company publishes on its own website. Claim it in a minute and change anything you like.')
                  if d.get('site') else
                  T('هذه الصفحة مبنية على قائمة رسمية منشورة، والاسم كما هو مكتوب فيها. استلموها وأضيفوا موقعكم وبيانات التواصل الخاصة بكم.',
                    'This page was built from a published official roster, with the name exactly as the roster prints it. Claim it to add your website and contact details.'))
    # AUD-01 (27 Dec 2026): 587 of the 1,002 pages carry no contact detail at all, and the section still
    # showed its heading with nothing under it but the claim box - which reads as an empty page rather than
    # an honest one. A page with nothing verified now says so in one line, and adds nothing it cannot source.
    empty_note = "" if rows else f'<p class="fine contact-empty">{T("لا تتوفر لدينا بيانات تواصل مؤكدة لهذه الشركة حتى الآن. لا نضيف بيانات التواصل إلا من مصدر رسمي نتحقق منه.","We have no verified contact details for this company yet. Contact details are added only from a source we can verify.")}</p>'
    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T('بيانات التواصل','Contact details')}</h2>{empty_note}</div>
  <div class="{cls}">
    {kv}
    <div class="claimbox">
      <h3>{T('هذه شركتي — استلم الصفحة','This is my company — claim this page')}</h3>
      <p>{built_from}</p>
      <ol>
        <li>{T('اضغط «استلم الصفحة» وأكد إنك من الشركة.','Press "claim this page" and confirm you work there.')}</li>
        <li>{T('تعدّل الاسم والوصف والتواصل والصور بنفسك.','Edit the name, description, contact details and photos yourself.')}</li>
        <li>{T('تضيف منتجاتكم ومعداتكم وإعلانات الوظائف.','Add your products, equipment and job ads.')}</li>
      </ol>
      <a class="btn claim" href="claim-ask.html">{T('استلم الصفحة','Claim this page')}</a>
      <div class="fine">{T('الاستلام مجاني، والصفحة تفضل ظاهرة للجميع قبل الاستلام وبعده.','Claiming is free, and the page stays visible to everyone before and after.')}</div>
    </div>
  </div>
</div></section>"""

def sources(d):
    # 17 Dec 2026: the label and the URL sat on one RTL line, and the browser moved the URL's trailing
    # slash to the front of the line ("/Company profile: ..."). The URL now sits on its own line,
    # isolated as left-to-right text, so no part of it can be reordered into the label.
    items = "".join(f'<li><b>{T(a,e)}</b><a class="su" href="{u}" target="_blank" rel="noopener" dir="ltr">{u}</a></li>' for a, e, u in d["sources"])
    return f"""
<section class="blk"><div class="wrap"><div class="sources">
  <h3>{T('مصادر البيانات','Data sources') if SITE else T('مصادر البيانات — تُحذف من الصفحة قبل نشرها','Data sources — removed from the page before it is published')}</h3>
  <ul>{items}</ul>
</div></div></section>"""

def footer(d):
    return f"""
<footer class="sf">
  <div class="sf-w">
    <a class="st-b" href="/" aria-label="Pharmandi"><img src="/mark-gear-p-navy.png" width="132" height="120" alt="" /><b>Pharma<i>ndi</i></b></a>
    <p class="sf-note">{T('كل ما تحتاجه صناعة الأدوية في مكان واحد.','Everything the pharma industry needs, in one place.')}</p>
    <nav aria-label="Footer"><a href="/#about">{T('عن فارماندي','About us')}</a><a href="/#contact">{T('تواصل معنا','Contact us')}</a><a href="/#privacy">{T('الخصوصية','Privacy')}</a><a href="/disclaimer.html">{T('إخلاء المسؤولية','Disclaimer')}</a></nav>
  </div>
  <div class="sf-bar"><span>&copy; 2026 Pharmandi</span><span>{T('صفحة معاينة — بيانات الشركة مأخوذة من موقعها الرسمي.','Preview page — company data taken from its official website.') if d.get('site') else T('صفحة معاينة — بيانات الشركة مأخوذة من قائمة رسمية منشورة.','Preview page — company data taken from a published official roster.')}</span></div>
</footer>
<dialog id="claimdlg"><div class="dlg">
  <h3>{T('استلم الصفحة','Claim this page')}</h3>
  <p>{T('اكتب بريدك على نطاق الشركة. سنرسل رسالة تأكيد، وبعدها تصبح الصفحة تحت إدارتكم.','Use your company email address. We send a confirmation, then the page is yours to edit.')}</p>
  <label>{T('الاسم','Name')}</label><input type="text" data-ph-ar="اسمك" data-ph-en="Your name" />
  <label>{T('البريد الإلكتروني','Email')}</label><input type="email" data-ph-ar="{d['email_domain_hint']}" data-ph-en="{d['email_domain_hint']}" />
  <div class="row"><button class="btn claim" type="button" data-close>{T('إرسال طلب الاستلام','Send claim request')}</button><button class="btn ghost" type="button" data-close>{T('إلغاء','Cancel')}</button></div>
  <div class="fine">{T('معاينة فقط: لا يُرسَل أي شيء فعليًا من هذه الصفحة.','Preview only: nothing is actually sent from this page.')}</div>
</div></dialog>
<script>
(function(){{
  var b=document.body, btns=document.querySelectorAll('[data-lang]');
  function setLang(l){{
    b.classList.toggle('ar', l==='ar'); b.classList.toggle('en', l==='en');
    document.documentElement.lang = l; document.documentElement.dir = l==='ar'?'rtl':'ltr';
    btns.forEach(function(x){{ x.classList.toggle('on', x.getAttribute('data-lang')===l); }});
    document.querySelectorAll('[data-ph-'+l+']').forEach(function(x){{ x.setAttribute('placeholder', x.getAttribute('data-ph-'+l)); }});
  }}
  btns.forEach(function(x){{ x.addEventListener('click', function(){{ setLang(x.getAttribute('data-lang')); try{{ localStorage.setItem('pm_lang', JSON.stringify(x.getAttribute('data-lang'))); }}catch(e){{}} }}); }});
  /* 16 Dec 2026: a company page reached from the English site opened in Arabic, because this page
     started in Arabic and only honoured ?lang=en. It now takes the language from ?lang= or from the
     reader's own saved choice, so the language survives a click. */
  var startLang='en';
  try{{
    var qm=location.search.match(/[?&]lang=(ar|en)/);
    if(qm) startLang=qm[1];
    else{{ var st=JSON.parse(localStorage.getItem('pm_lang')||'null'); if(st==='ar'||st==='en') startLang=st; }}
  }}catch(e){{}}
  setLang(startLang);
  /* 17 Dec 2026: a claim link carries the language the reader is in, so the claim page opens in it. */
  function fixClaimLang(){{
    var L=document.documentElement.lang||'ar';
    document.querySelectorAll('a[data-claim-link]').forEach(function(a){{
      a.setAttribute('href','/?lang='+L+'#claim-'+a.getAttribute('data-claim-link'));
    }});
  }}
  fixClaimLang();
  /* 26 Dec 2026, his word: every link on a company page carries the language the reader is in. The menu,
     the wordmark and Sign in used to point at /?lang=ar, so an English company page dropped the reader
     into the Arabic site. Each link now names the page's own language, and it is rewritten the moment
     the reader switches language. */
  function fixNavLang(){{
    var L=document.documentElement.lang||'ar';
    document.querySelectorAll('header.top nav.main a[data-sec]').forEach(function(a){{
      a.setAttribute('href','/?lang='+L+'#'+a.getAttribute('data-sec'));
    }});
    document.querySelectorAll('header.top a[data-home]').forEach(function(a){{
      a.setAttribute('href','/?lang='+L);
    }});
  }}
  fixNavLang();
  btns.forEach(function(x){{ x.addEventListener('click', fixNavLang); }});
  /* 17 Dec 2026: the header is the site header, so its controls have to work here too. The language
     control, the menu button and the search field are wired to this page's own data; nothing is
     loaded from the home page's script stack. */
  var dd=document.getElementById('lang-dd');
  if(dd){{
    var ddb=dd.querySelector('.comp-dd-btn');
    ddb.addEventListener('click', function(e){{
      e.stopPropagation();
      var open=dd.classList.toggle('open');
      ddb.setAttribute('aria-expanded', open?'true':'false');
    }});
    document.addEventListener('click', function(e){{
      if(!dd.contains(e.target)){{ dd.classList.remove('open'); ddb.setAttribute('aria-expanded','false'); }}
    }});
    dd.querySelectorAll('[data-lang]').forEach(function(x){{
      x.addEventListener('click', function(){{ dd.classList.remove('open'); ddb.setAttribute('aria-expanded','false'); }});
    }});
  }}
  var bg=document.getElementById('burger'), mn=document.getElementById('mainnav');
  if(bg&&mn){{
    bg.addEventListener('click', function(){{
      var open=mn.classList.toggle('open');
      bg.setAttribute('aria-expanded', open?'true':'false');
    }});
  }}
  /* the site search: this page ships an index of every company page, so the field searches the
     company directory and opens the page the reader picks. */
  var si=document.getElementById('search'), sr=document.getElementById('search-results');
  var CIX=[];
  try{{ CIX=JSON.parse(document.getElementById('co-index').textContent||'[]'); }}catch(e){{ CIX=[]; }}
  function sNorm(v){{ return String(v||'').toLowerCase().replace(/\s+/g,' ').trim(); }}
  function renderHits(){{
    var q=sNorm(si.value);
    if(q.length<2){{ sr.classList.remove('open'); sr.innerHTML=''; return; }}
    var L=document.documentElement.lang||'ar';
    var hits=CIX.filter(function(c){{
      return sNorm(c.a).indexOf(q)>-1 || sNorm(c.e).indexOf(q)>-1 || sNorm(c.s).indexOf(q)>-1;
    }}).slice(0,7);
    if(hits.length){{
      sr.innerHTML=hits.map(function(c){{
        return '<a href="/co/'+c.s+'.html"><span class="tag">'+(L==='ar'?'شركة':'Company')+'</span>'+(L==='ar'?c.a:c.e)+'</a>';
      }}).join('');
    }} else {{
      sr.innerHTML='<div class="no-hit">'+(L==='ar'?'لا نتائج':'No results')+'</div>';
    }}
    sr.classList.add('open');
  }}
  if(si&&sr){{
    si.addEventListener('input', renderHits);
    si.addEventListener('focus', renderHits);
    document.getElementById('search-btn').addEventListener('click', function(){{
      var first=sr.querySelector('a'); if(first) location.href=first.getAttribute('href'); else renderHits();
    }});
    si.addEventListener('keydown', function(e){{
      if(e.key==='Enter'){{ e.preventDefault(); var f=sr.querySelector('a'); if(f) location.href=f.getAttribute('href'); }}
    }});
    document.addEventListener('click', function(e){{ if(!e.target.closest('.searchbox')) sr.classList.remove('open'); }});
  }}
  /* the site links carry the reader's language, so the home page opens in it */
  function fixSiteLinks(){{
    var L=document.documentElement.lang||'ar';
    document.querySelectorAll('a[data-sec]').forEach(function(a){{ a.setAttribute('href','/?lang='+L+'#'+a.getAttribute('data-sec')); }});
    document.querySelectorAll('a[data-home]').forEach(function(a){{ a.setAttribute('href','/?lang='+L); }});
  }}
  fixSiteLinks();
  btns.forEach(function(x){{ x.addEventListener('click', fixSiteLinks); }});
  var dlg=document.getElementById('claimdlg');
  if(location.hash==='#claim' && dlg.showModal) dlg.showModal();
  if(location.hash==='#en' || /[?&]lang=en/.test(location.search)) setLang('en');
  document.querySelectorAll('[data-claim]').forEach(function(x){{ x.addEventListener('click', function(){{ if(dlg.showModal) dlg.showModal(); }}); }});
  document.querySelectorAll('[data-close]').forEach(function(x){{ x.addEventListener('click', function(){{ dlg.close(); }}); }});
}})();
</script>"""

SIBLINGS = [
    dict(slug='pharco', ar='فاركو فارماسيوتيكالز', en='Pharco', logo='img/pharco-logo.png', dark=False, href='pharco.html'),
    dict(slug='amoun', ar='أمون', en='Amoun', logo='img/amoun-logo-inv.svg', dark=True, href='companies.html#amoun'),
    dict(slug='eva', ar='إيفا فارما', en='Eva Pharma', logo='img/eva-logo.svg', dark=True, href='companies.html#eva'),
    dict(slug='sigma', ar='سيجما للصناعات الدوائية', en='Sigma', logo='img/sigma-logo.svg', dark=True, href='companies.html#sigma'),
]

def aside(d):
    cards = ""
    for c in SIBLINGS:
        if c['slug'] == d.get('slug'):
            continue
        dark = ' dark' if c['dark'] else ''
        cards += f'''<a class="sibcard" href="{c['href']}"><span class="lg{dark}"><img src="{c['logo']}" alt="" /></span><b>{c['ar']}</b><small>{c['en']}</small></a>'''
    return f'''<aside class="sib">
  <h3>{T('شركات أخرى','Other companies')}</h3>
  <div class="sub2">{T('انتقل إلى صفحة شركة أخرى دون الرجوع إلى القائمة','Jump to another company without going back to the list')}</div>
  <div class="sibgrid">{cards}</div>
  <a class="siball" href="companies.html">{T('كل الشركات ←','All companies →')}</a>
</aside>'''

def _page_description(d):
    """The page's own line, in the record's words, cut to the length a search result shows.

    26 Dec 2026, the deep audit's SEO finding: every company page went out with a title and nothing a
    search result or a shared link can show. The sentence is the record's own one-liner, the same one the
    card and the page's lead carry; a record with none falls back to its name, which is all the page can
    honestly claim. Nothing is composed here.
    """
    line = (d.get('lead_en') or '').strip()
    if not line:
        line = (d.get('name_en_short') or d.get('name_ar') or '').strip()
    line = re.sub(r'\s+', ' ', line)
    if len(line) > 155:
        line = line[:155].rsplit(' ', 1)[0].rstrip(' ,;:.') + '\u2026'
    return line


def _page_jsonld(d, url):
    """What the page is, in the one form a machine reads. Every field comes from the record; a field the
    record does not hold is left out rather than guessed."""
    org = {'@context': 'https://schema.org', '@type': 'Organization',
           'name': d.get('name_en_short') or d.get('name_ar') or '', 'url': url}
    if d.get('name_ar') and d.get('name_en_short'):
        org['alternateName'] = d['name_ar']
    if d.get('site'):
        org['sameAs'] = [d['site']]
    if d.get('logo'):
        org['logo'] = 'https://pharmandi.com' + d['logo']
    return json.dumps(org, ensure_ascii=False)


# 27 Dec 2026, AUD-17: the seal never reached a shipped page. The runtime reader lived in co_page.py, but
# the site build renders through this file, and this file had no badge slot at all - so an approval wrote
# companies/<slug>.badge and no page ever read it. The slot and the reader live here now, once, and
# co_page.py uses these same two names rather than keeping a second copy that can drift.
# 27 Dec 2026, AUD-17: the seal's own rules. Without them the badge slot rendered the SVG at its
# intrinsic size - a black flower the height of the title - because the styles lived only in the other
# template. Same values as that template, so the seal looks the same wherever it is drawn.
BADGE_CSS = """/* 27 Dec 2026, AUD-17: the seal's own rules. Without them the badge slot rendered the SVG at its
   intrinsic size - a black flower the height of the title - because the styles lived only in the other
   template. Same values as that template, so the seal looks the same wherever it is drawn. */
.pbadge{display:none}
.pbadge.vseal{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;vertical-align:-3px;margin-inline-start:9px}
.pbadge.vseal svg{width:22px;height:22px;display:block}
.pbadge.vseal path:first-child{fill:currentColor}
.pbadge.vseal .ck{fill:none;stroke:#231704;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.pbadge.vseal.vb{color:#f2b705}
.pbadge.vseal.vbl{color:#2c3190}
"""


def badge_slot(slug):
    """The seal's place in the title. Empty for a record with no slug."""
    if not slug:
        return ''
    return '<span class="pbadge" data-key="' + html.escape(str(slug), quote=True) + '"></span>'


BADGE_JS = """<script>
/* The seal reads the company's own public document - the same single field the directory card reads -
   so the page and the card cannot disagree: yellow, or blue, or nothing. Read-only; nothing on this page
   can write it. The answer is kept per tab for ten minutes so a page view does not cost a Firestore read
   every time: 1,000 views a day from 500 tabs is 500 reads instead of 1,000, and a seal that is taken
   away can linger in one open tab for at most ten minutes. */
(function(){
  var el=document.querySelector('.pbadge[data-key]'); if(!el) return;
  var key=el.getAttribute('data-key'); if(!key) return;
  var url='https://firestore.googleapis.com/v1/projects/pharmandi/databases/(default)/documents/companies/'
        + encodeURIComponent(key) + '?key=AIzaSyAwXgxST-CyBnDeADO8765uV0e02QOvnB8';
  function paint(t){
    if(t!=='blue' && t!=='yellow') return;
    var ar=document.documentElement.lang==='ar';
    var tip=(ar?'\u0634\u0631\u0643\u0629 \u0645\u0648\u062b\u0642\u0629':'Verified company')+' \u00b7 '
          + (t==='yellow' ? (ar?'\u0634\u0627\u0631\u0629 \u0630\u0647\u0628\u064a\u0629':'Gold badge') : (ar?'\u0634\u0627\u0631\u0629 \u0632\u0631\u0642\u0627\u0621':'Blue badge'));
    el.className='pbadge vseal '+(t==='yellow'?'vb':'vbl');
    el.setAttribute('title',tip); el.setAttribute('aria-label',tip); el.setAttribute('role','img');
    el.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.00 1.00 A3.60 3.60 0 0 1 18.47 3.10 A3.60 3.60 0 0 1 22.46 8.60 A3.60 3.60 0 0 1 22.46 15.40 A3.60 3.60 0 0 1 18.47 20.90 A3.60 3.60 0 0 1 12.00 23.00 A3.60 3.60 0 0 1 5.53 20.90 A3.60 3.60 0 0 1 1.54 15.40 A3.60 3.60 0 0 1 1.54 8.60 A3.60 3.60 0 0 1 5.53 3.10 A3.60 3.60 0 0 1 12.00 1.00 Z"/><path class="ck" d="M8.3 12.4l2.5 2.5 4.9-5.4"/></svg>';
  }
  /* 27 Dec 2026, AUD-17: the same read answers the other half of the finding. A page is a static file,
     so its "Is this your company? Claim this page" line was drawn at build time and stayed there after
     the claim was approved - the company was told to claim the page it already owned. The company's own
     document says whether that has happened (approvedAt, or a seal), so the line goes when it has. */
  function claimLine(claimed){
    if(!claimed) return;
    var a=document.querySelector('.claimline'); if(a) a.style.display='none';
    var b=document.querySelector('.claimbox');
    if(b){ b.style.display='none';
      /* the box shares a two-column grid with the contact facts; with the box gone the facts take the
         whole width instead of sitting in half a page. */
      var g=b.parentElement; if(g) g.style.gridTemplateColumns='1fr'; }
  }
  /* 28 Dec 2026: a company that edits its own page from the dashboard was writing to companyProfiles and
     the page never showed it - the page is a static file built from the record. The profile is public
     (companyProfiles read is open), so the page reads it too and paints what the company saved over what
     the build wrote. The contact details are not public, so they stay as built. */
  function overlay(){
    var u='https://firestore.googleapis.com/v1/projects/pharmandi/databases/(default)/documents/companyProfiles/'
        + encodeURIComponent(key) + '?key=AIzaSyAwXgxST-CyBnDeADO8765uV0e02QOvnB8';
    fetch(u,{cache:'no-store'}).then(function(r){ return r.ok?r.json():null; }).then(function(d){
      if(!d||!d.fields) return;
      var f=d.fields, ar=document.documentElement.lang==='ar';
      var pick=function(k){ return f[k]&&typeof f[k].stringValue==='string'?f[k].stringValue.trim():''; };
      var name=ar?pick('nameAr'):pick('nameEn');
      var one=ar?pick('oneLineAr'):pick('oneLineEn');
      var h=document.querySelector('h1');
      if(name&&h){ var seal=h.querySelector('.pbadge'); h.textContent=name; if(seal) h.appendChild(seal); }
      var lead=document.querySelector('p.lead');
      if(one&&lead) lead.textContent=one;
      if(name){ var t=document.querySelector('title'); if(t) t.textContent=t.textContent; }
    }).catch(function(){});
  }
  overlay();
  var CACHE_KEY='pmseal:'+key, TTL=10*60*1000;
  try{ var raw=sessionStorage.getItem(CACHE_KEY);
    if(raw){ var c=JSON.parse(raw); if(c&&(Date.now()-c.t)<TTL){ paint(c.v); claimLine(c.c); return; } } }catch(e){}
  try{
    fetch(url,{cache:'no-store'}).then(function(r){ return r.ok?r.json():null; }).then(function(d){
      if(!d || !d.fields) return;
      var f=d.fields, b=f.badge && f.badge.stringValue;
      if(b!=='blue' && b!=='yellow') b=(f.verified && f.verified.booleanValue)?'yellow':'';
      var claimed=!!(f.approvedAt || (f.badge && f.badge.stringValue));
      try{ sessionStorage.setItem(CACHE_KEY, JSON.stringify({v:b||'', c:claimed, t:Date.now()})); }catch(e){}
      paint(b); claimLine(claimed);
    }).catch(function(){});
  }catch(e){}
})();
</script>
"""


def page(d, claimed=False):
    badge = ''
    if claimed:
        badge = ('<div class="claimbar">'
                 f'<div class="verified"><i>✓</i>{T("صفحة موثّقة — الشركة استلمتها","Verified page — claimed by the company")}</div>'
                 f'<a class="btn ghost editbtn" href="dashboard.html">{T("عدّل الصور من لوحة الشركة","Edit the photos from the company dashboard")} ↗</a>'
                 '</div>')
        # 27 Dec 2026: this bar used to print an invented edit history under the claim bar - a made-up
        # address (ahmed.samy@eipico.com.eg) and a made-up time. Invented data on a company page is the
        # worst kind of wrong, so the line is drawn only when the record carries the real fields, and
        # the two buttons go with it because they need the same record to mean anything.
        if d.get('last_edit_at') or d.get('last_edit_by'):
            who = str(d.get('last_edit_by') or '')
            when = str(d.get('last_edit_at') or '')
            badge += ('<div class="auditline">'
                      f'<span>{T("آخر تعديل: ","Last edit: ")}{html.escape(when)}'
                      + (f' · <b dir="ltr">{html.escape(who)}</b> {T("(حساب الشركة)","(company account)")}' if who else '')
                      + '</span>'
                      f'<a class="rb" href="dashboard.html">{T("سجل التعديلات","Edit history")}</a>'
                      f'<button class="rb" type="button">{T("رجوع للإصدار السابق","Roll back")}</button>'
                      '</div>')
    desc = _page_description(d)
    page_url = 'https://pharmandi.com/co/' + str(d.get('slug') or '') + '.html'
    return f"""<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{html.escape(d['title'])}</title>
<meta name="description" content="{html.escape(desc)}" />
<link rel="canonical" href="https://pharmandi.com/co/{d['slug']}.html" />
<link rel="icon" href="/favicon.ico" sizes="any" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
<link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Pharmandi" />
<meta property="og:title" content="{html.escape(d['title'])}" />
<meta property="og:description" content="{html.escape(desc)}" />
<meta property="og:url" content="https://pharmandi.com/co/{d['slug']}.html" />
<meta property="og:image" content="https://pharmandi.com/og-cover.jpg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<script type="application/ld+json">{_page_jsonld(d, page_url)}</script>
{"" if SITE else '<meta name="robots" content="noindex,nofollow" />'}
<style>{CSS}{BADGE_CSS}</style>
</head>
<body class="ar">
{SPRITE}
{header(d)}
{crumbs(d)}
<div class="pgwrap nosib">
<main class="pgmain">
{badge}
{hero(d)}
{facts(d)}
</main>
<div class="pgmain2">
{about(d)}
{capability(d)}
{products(d)}
{gallery(d)}
{contact(d)}
{sources(d)}
</div>
</div>
{footer(d)}
{BADGE_JS}</body>
</html>
"""

if __name__ == "__main__":   # the demo pages were the harness; importing this module must not write files

    # ---------------------------------------------------------------- EIPICO
    eipico = dict(
        title="إيبيكو — الشركة المصرية الدولية للصناعات الدوائية | Pharmandi (معاينة)",
        name_ar="إيبيكو",
        name_en_short="EIPICO",
        vchip=vchip_both("y"),
        name_en_full="Egyptian International Pharmaceutical Industries",
        name_line_ar="الشركة المصرية الدولية للصناعات الدوائية",
        name_line_en="Egyptian International Pharmaceutical Industries",
        logo="img/eipico-logo.png",
        lead_ar="من أكبر مصانع الأدوية في مصر والشرق الأوسط: مضادات حيوية ومستحضرات معقمة وقطرة عيون، وأكثر من 400 منتج بيوصل لأكثر من 70 دولة، وأكبر مصدّر أدوية مصرية.",
        lead_en="One of the largest pharmaceutical manufacturers in Egypt and the Middle East: antibiotics, sterile products and eye drops, with 400+ products reaching more than 70 countries, and Egypt's leading pharma exporter.",
        chips=[
            '<img src="assets/flags/eg.svg" alt="" />' + T('مصر','Egypt'),
            T('العاشر من رمضان','10th of Ramadan City'),
            T('تأسست 1980','Est. 1980'),
            T('مدرجة في البورصة المصرية','Listed on the EGX'),
        ],
        site="https://www.eipico.com.eg",
        hero_img="img/eipico-factory3.jpg",
        hero_cap_ar="مبنى إيبيكو 3 — مصنع المستحضرات الحيوية والشبيهة. الصورة من موقع الشركة.",
        hero_cap_en="EIPICO 3, the biologics and biosimilars plant. Photo from the company's website.",
        facts=[
            ((('القطاع','Sector')), ((('تصنيع أدوية: جنيسة، معقمة، حيوية','Pharmaceutical manufacturing: generics, sterile, biologics')))),
            ((('التأسيس','Founded')), ((('1980 — بدء الإنتاج 1985','1980 — production began 1985')))),
            ((('المصنع','Plant')), ((('مصنعان على 120,000 م²','Two plants over 120,000 m²')))),
            ((('التصدير','Exports')), ((('أكثر من 74 دولة','More than 74 countries')))),
        ],
        about=[
            ("تأسست إيبيكو في العاشر من رمضان سنة 1980 برأسمال 7 ملايين جنيه، وبدأت الإنتاج سنة 1985 وفق قواعد التصنيع الجيد (GMP)، ورأس المال الحالي 1.5 مليار جنيه. شركة مساهمة مصرية، ومدرجة في البورصة المصرية.",
             "EIPICO was established in 10th of Ramadan City in 1980 with EGP 7 million of capital and began production in 1985 under GMP rules; capital now stands at EGP 1.5 billion. It is an Egyptian joint-stock company listed on the Egyptian Exchange."),
            ("مصنعان على مساحة 120,000 متر مربع، و9 مناطق إنتاج معقمة توصف بأنها الأكبر والأكثر تقدمًا في مصر والشرق الأوسط، وأول مركز للتقنية الحيوية والهندسة الوراثية في مصر.",
             "Two plants over 120,000 m², with nine sterile production areas described as the largest and most advanced in Egypt and MENA, plus Egypt's first biotechnology and genetic engineering research centre."),
            ("أكثر من 400 منتج في 25 مجموعة علاجية. الشركة الأولى في مصر في المضادات الحيوية وقطرة العيون، وأكبر مصدّر للأدوية المصرية بحصة 26% من قيمة صادرات مصر الدوائية.",
             "More than 400 products across 25 therapeutic groups. EIPICO ranks first in Egypt in antibiotics and ophthalmic products, and is the country's leading pharma exporter with 26% of the value of Egypt's pharmaceutical exports."),
        ],
        mini=[
            ((('الاسم القانوني','Legal name')), ((('الشركة المصرية الدولية للصناعات الدوائية','Egyptian International Pharmaceutical Industries'))))  ,
            ((('الطرح في البورصة','Stock exchange')), ((('مدرجة منذ 1995','Listed since 1995'))))  ,
            ((('الموظفون','Employees')), ((('أكثر من 5,000','More than 5,000'))))  ,
            ((('رأس المال','Capital')), ((('1.5 مليار جنيه','EGP 1.5 billion'))))  ,
            ((('الاعتماد الدولي','International approvals')), ((('WHO وEU-GMP وMHRA','WHO, EU-GMP, MHRA'))))  ,
        ],
        cap_title_ar="التصنيع والقدرات",
        cap_title_en="Manufacturing and capability",
        caps=[
            ("مصنع 1 — 1980", "Factory 1 — 1980",
             "أول مصانع الشركة، أُعيد تجديده بمواد وأنظمة بناء وفق معايير ISPE لضمان بيئة نظيفة لكل غرف الإنتاج.",
             "The company's first plant, renewed to ISPE standards to guarantee a clean environment in every production room."),
            ("مصنع 2 — 2013", "Factory 2 — 2013",
             "افتُتح لتلبية الطلب المحلي والتصديري، ومصمم وفق أحدث قواعد cGMP ومنظمة الصحة العالمية.",
             "Opened to meet local and export demand, designed to the latest cGMP and WHO requirements."),
            ("إيبيكو 3 — المستحضرات الحيوية", "EIPICO 3 — biologics",
             "10,500 م² باستثمارات 100 مليون دولار، من خط الخلية حتى المادة الفعالة والمنتج النهائي. الأول من نوعه في مصر والمنطقة.",
             "10,500 m² with USD 100 million of investment, from cell line through drug substance to finished product. The first of its kind in Egypt and the region."),
            ("مصنع البلاستيك — 2000", "Plastic factory — 2000",
             "يغطي احتياجات الشركة من قوارير قطرة العين 5 و10 و15 مل، بمواصفات دولية.",
             "Covers the company's own need for 5, 10 and 15 ml eye-drop bottles to international standards."),
            ("إياكو EIACO — 2007", "EIACO — 2007",
             "شركة تابعة، وأكبر مُصنّع لمواد التعبئة الأولية في مصر، وحاصلة على ISO 9001:2015.",
             "An affiliate and the largest manufacturer of primary packaging materials in Egypt, ISO 9001:2015 certified."),
            ("9 مناطق إنتاج معقمة", "Nine sterile areas",
             "أكبر وأحدث مناطق الإنتاج المعقم في مصر والشرق الأوسط، وهي أساس قوة الشركة في الأمبولات والفايلات والمجفف بالتجميد.",
             "The largest and most advanced sterile production areas in Egypt and MENA, the base of the company's strength in ampoules, vials and lyophilised products."),
        ],
        tags=[
            ("EU-GMP ومسجلة في Eudralex","EU-GMP, listed on Eudralex"),
            ("منظمة الصحة العالمية — أول شركة في مصر والشرق الأوسط (2014)","WHO prequalified — first in Egypt and MENA (2014)"),
            ("MHRA — المملكة المتحدة","MHRA — UK"),
            ("PIC/S","PIC/S"),
            ("GCC","GCC"),
            ("SFDA — السعودية","SFDA — Saudi Arabia"),
            ("ISO 13485:2016 — مستحضرات العيون","ISO 13485:2016 — eye drops"),
            ("ISO 17025 — معايرة وجودة (EGAC)","ISO 17025 — calibration and QC (EGAC)"),
            ("أقراص وكبسولات (سبانسول)","Tablets and capsules (spansules)"),
            ("أمبولات وفايلات معقمة","Sterile ampoules and vials"),
            ("مجفف بالتجميد (Lyophilized)","Lyophilised products"),
            ("قطرة عيون معقمة","Sterile eye drops"),
            ("بخاخات (Inhaler)","Inhalers"),
            ("مستحضرات حيوية وشبيهة (إيبيكو 3)","Biologics and biosimilars (EIPICO 3)"),
        ],
        prod_title_ar="أشكال الإنتاج",
        prod_title_en="What the plants make",
        prod_sub_ar="الأشكال الدوائية المعلنة على موقع الشركة",
        prod_sub_en="Dosage forms published on the company's site",
        products=[
            ("أقراص وكبسولات", "Tablets and capsules", "خطوط أقراص وكبسولات، والشركة المورّد الرئيسي لكبسولات السبانسول في السوق المصري.", "Tablet and capsule lines; EIPICO is the main supplier of spansule capsules to the Egyptian market.", None),
            ("أمبولات وفايلات معقمة", "Sterile ampoules and vials", "9 مناطق إنتاج معقم، وهي أساس قوة الشركة في المستحضرات المعقمة.", "Nine sterile production areas, the base of the company's sterile business.", None),
            ("مجفف بالتجميد", "Lyophilised products", "مستحضرات مجففة بالتجميد (Lyophilized) ضمن خطوط الإنتاج المعقمة.", "Lyophilised products within the sterile lines.", None),
            ("قطرة عيون", "Eye drops", "الشركة الأولى في السوق المصري لقطرة العيون بالوحدات، وتصنع قواريرها في مصنعها البلاستيكي.", "Ranked first in the Egyptian ophthalmic market by units, and moulds its own dropper bottles.", None),
            ("بخاخات (Inhaler)", "Inhalers", "خط بخاخات ضمن قائمة الأشكال الدوائية المعلنة على موقع الشركة.", "Inhaler production, listed among the company's dosage forms.", None),
            ("مستحضرات حيوية وشبيهة", "Biologics and biosimilars", "إيبيكو 3: من خط الخلية حتى المادة الفعالة والمنتج النهائي.", "EIPICO 3: from cell line through drug substance to finished product.", None),
        ],
        gallery=[
            ("img/eipico-factory1.jpg", "مصنع 1 — بدأ 1980 وأُعيد تجديده. صورة من موقع الشركة.", "Factory 1, built 1980 and renewed. Photo from the company's site."),
            ("img/eipico-factory2.jpg", "مصنع 2 — افتُتح 2013. صورة من موقع الشركة.", "Factory 2, opened 2013. Photo from the company's site."),
            ("img/eipico-factory3.jpg", "إيبيكو 3 — المستحضرات الحيوية والشبيهة. صورة من موقع الشركة.", "EIPICO 3, biologics and biosimilars. Photo from the company's site."),
            ("img/eipico-mfg-hero.jpg", "خط إنتاج داخل أحد المصانع. صورة من موقع الشركة.", "A production line inside one of the plants. Photo from the company's site."),
        ],
        contact=[
            ("pin", "العنوان", "Address",
             "المنطقة الصناعية الأولى B1، العاشر من رمضان، محافظة الشرقية، مصر",
             "1st Industrial Zone B1, 10th of Ramadan City, Sharqia, Egypt",
             "مقر المصنع كما هو منشور على موقع الشركة.", "Plant address as published on the company's website."),
            ("tel", "التليفون", "Phone", '<a href="tel:+20554499199" dir="ltr">+20 55 449 9199</a>', '<a href="tel:+20554499199" dir="ltr">+20 55 449 9199</a>', "", ""),
            ("fax", "الفاكس", "Fax", '<span dir="ltr">+20 55 449 9306</span>', '<span dir="ltr">+20 55 449 9306</span>', "", ""),
            ("mail", "البريد الإلكتروني", "Email", '<a href="mailto:eipico@eipico.com.eg" dir="ltr">eipico@eipico.com.eg</a>', '<a href="mailto:eipico@eipico.com.eg" dir="ltr">eipico@eipico.com.eg</a>', "", ""),
            ("web", "الموقع الرسمي", "Website", '<a href="https://www.eipico.com.eg" target="_blank" rel="noopener" dir="ltr">eipico.com.eg</a>', '<a href="https://www.eipico.com.eg" target="_blank" rel="noopener" dir="ltr">eipico.com.eg</a>', "", ""),
            ("pin", "مكتب القاهرة — إدارة التصدير", "Cairo office — export department",
             "3 شارع المعز لدين الله، تقاطع أسماء فهمي، أرض الجولف، مدينة نصر، القاهرة — تليفون 02 24143550",
             "3 Al-Moez Ldin Allah St., Asmaa Fahmy Division St., Ard El Golf, Nasr City, Cairo — tel 02 24143550",
             "", ""),
        ],
        sources=[
            ("نبذة الشركة والتأسيس والقدرات", "Company profile, founding and capability", "https://www.eipico.com.eg/HTML.aspx?name=Eipico3_WhoWeAre"),
            ("المصانع وأشكال الإنتاج", "Plants and dosage forms", "https://www.eipico.com.eg/HTML.aspx?name=Eipico3_ManufacturingFacilities"),
            ("الشهادات والاعتمادات", "Certifications and approvals", "https://www.eipico.com.eg/HTML.aspx?name=Eipico3_GlobalAccreditation"),
            ("تاريخ الشركة", "Company history", "https://www.eipico.com.eg/HTML.aspx?name=Eipico3_OurHistory"),
            ("العنوان والتليفون والبريد", "Address, phone and email", "https://www.eipico.com.eg/CNTC2.aspx?name=Eipico3_ContactUs"),
            ("الاسم العربي والإدراج في البورصة", "Arabic name and EGX listing", "https://www.mubasher.info/markets/EGX/stocks/PHAR/profile/"),
            ("الصور والشعار", "Photos and logo", "https://www.eipico.com.eg/"),
        ],
        email_domain_hint="name@eipico.com.eg",
    )

    # ---------------------------------------------------------------- PHARCO
    pharco = dict(
        title="فاركو فارماسيوتيكالز — Pharco Pharmaceuticals | Pharmandi (معاينة)",
        name_ar="فاركو فارماسيوتيكالز",
        name_en_short="Pharco Pharmaceuticals",
        vchip=vchip_both("b"),
        name_en_full="Pharco Pharmaceuticals",
        name_line_ar="فاركو للأدوية",
        name_line_en="Pharco Pharmaceuticals",
        logo="img/pharco-logo.png",
        lead_ar="مصنع الأدوية الجنيسة الرئيسي في مجموعة فاركو: أكثر من 350 دواءً بعلامة تجارية في 12 مجالًا علاجيًا، وأول من أدخل كبسولات الجيلاتين اللينة إلى السوق المصري سنة 1987.",
        lead_en="The Pharco Group's flagship branded-generics manufacturer: 350+ branded generics across 12 therapeutic areas, and the company that first brought soft gelatin capsules to the Egyptian market in 1987.",
        chips=[
            '<img src="assets/flags/eg.svg" alt="" />' + T('مصر','Egypt'),
            T('بدأت في الإسكندرية','Started in Alexandria'),
            T('الافتتاح 1987','Opened 1987'),
            T('ضمن مجموعة من 13 شركة','Part of a 13-company group'),
        ],
        site="https://pharco.com",
        hero_img="img/pharco-mfg.jpg",
        hero_cap_ar="خط إنتاج في أحد مصانع فاركو. الصورة من موقع الشركة.",
        hero_cap_en="A production line in one of Pharco's plants. Photo from the company's website.",
        facts=[
            ((('القطاع','Sector')), ((('أدوية جنيسة بعلامة تجارية','Branded generics'))))  ,
            ((('التأسيس','Founded')), ((('1983 — الافتتاح 1987','1983 — opened 1987'))))  ,
            ((('المقر','Head office')), ((('التجمع الخامس، القاهرة الجديدة','5th Settlement, New Cairo'))))  ,
            ((('الأسواق','Markets')), ((('أكثر من 70 دولة','More than 70 countries'))))  ,
        ],
        about=[
            ("بدأت الحكاية بصيدلية جليم في الإسكندرية سنة 1957 مع الدكتور حسن حلمي، وتحوّلت على مدى العقود إلى مجموعة فاركو: 13 شركة تغطي سلسلة القيمة الدوائية كاملة، من تصنيع المادة الفعالة إلى التوزيع.",
             "It began with Glym Pharmacy in Alexandria in 1957, founded by Dr. Hassan Helmy, and grew over the decades into the Pharco Group: 13 companies covering the full pharmaceutical value chain, from API manufacturing to distribution."),
            ("فاركو فارماسيوتيكالز هي الشركة الرائدة في إنتاج الأدوية الجنيسة بعلامة تجارية داخل المجموعة، بتصنيع الأشكال الصلبة والسائلة وشبه الصلبة والمعقمة في عدة مجالات علاجية.",
             "Pharco Pharmaceuticals is the group's flagship branded-generics producer, manufacturing solid, liquid, semi-solid and sterile dosage forms across several therapeutic areas."),
            ("بدأت الشركة سنة 1983، وافتُتحت في 14 يناير 1987 كأول مُصنّع محلي لكبسولات الجيلاتين اللينة، وأدخلت أشكالًا دوائية ومضادات حيوية للسوق المصري لأول مرة، ثم جاءت شراكة R.P. Scherer لإنتاج الكبسولات اللينة محليًا.",
             "The company was founded in 1983 and opened on 14 January 1987 as a local manufacturer of soft gelatin capsules, bringing new dosage forms and antibiotics to the Egyptian market for the first time; a partnership with R.P. Scherer then moved soft-capsule technology into local production."),
        ],
        mini=[
            ((('الاسم في المجموعة','In the group')), ((('الشركة الرائدة في الأدوية الجنيسة','Flagship generics company'))))  ,
            ((('المنتجات','Products')), ((('أكثر من 350 دواءً','350+ products'))))  ,
            ((('المجالات العلاجية','Therapeutic areas')), ((('12 مجالًا','12 areas'))))  ,
            ((('شركات المجموعة','Group companies')), ((('13 شركة','13 companies'))))  ,
            ((('الإنتاج اليومي للمجموعة','Group output')), ((('1.6 مليون عبوة','1.6 million packs a day'))))  ,
        ],
        cap_title_ar="التصنيع والقدرات",
        cap_title_en="Manufacturing and capability",
        caps=[
            ("أشكال صلبة", "Solid dosage forms",
             "أقراص، وكبسولات جيلاتينية صلبة وطرية — وهي نقطة بداية الشركة سنة 1987.",
             "Tablets, and hard and soft gelatin capsules — where the company started in 1987."),
            ("أشكال سائلة وشبه صلبة", "Liquid and semi-solid",
             "شرابات ومعلقات وقطرات فموية وأنفية وموضعية، وكريمات ومراهم وجل وتحاميل.",
             "Syrups, suspensions, oral, nasal and topical drops, plus creams, ointments, gels and suppositories."),
            ("بيتا-لاكتام وكاربابينيم", "Beta-lactam and carbapenem",
             "أقراص وكبسولات ومساحيق معلقة وعبوات زجاجية في أجنحة منفصلة مخصصة.",
             "Tablets, capsules, powders for suspension and vials in dedicated, segregated suites."),
            ("معتمد وفق WHO-GMP وEU-GMP", "WHO-GMP and EU-GMP certified",
             "مصانع المجموعة معتمدة من هيئة الدواء المصرية، ومتوافقة مع PIC/S، وحاصلة على ISO 9001 و14001 و45001 و17025.",
             "Group plants are approved by the Egyptian Drug Authority, aligned with PIC/S, and certified to ISO 9001, 14001, 45001 and 17025."),
            ("8 شركاء تصنيع عالميين", "Eight global CMO partners",
             "تصنيع دوائي للغير لشركات من بينها بوهرنغر إنغلهايم ودوبلهرتز وGSK وساندوز وسينثون.",
             "Contract manufacturing for companies including Boehringer Ingelheim, Doppelherz, GSK, Sandoz and Synthon."),
            ("70+ سوقًا و4 مكاتب علمية", "70+ markets, four scientific offices",
             "تصدير عبر أفريقيا والشرق الأوسط وأوروبا وآسيا وأمريكا اللاتينية، مع أكثر من 100 موزع.",
             "Exports across Africa, the Middle East, Europe, Asia and Latin America, with more than 100 distributors."),
        ],
        tags=[
            ("مضادات الميكروبات","Antimicrobial"),
            ("صحة المرأة","Women's health"),
            ("الجهاز الهضمي","Gastrointestinal"),
            ("الفيتامينات والمكملات","Vitamins and supplements"),
            ("الجهاز التنفسي","Respiratory"),
            ("أمراض القلب والتمثيل الغذائي","Cardiometabolic"),
            ("الأورام","Oncology"),
            ("طب العيون","Ophthalmology"),
            ("الأمراض الجلدية","Dermatology"),
            ("الرعاية الأولية","Primary care"),
            ("الجهاز العصبي","CNS"),
            ("التخدير","Anaesthesia"),
        ],
        prod_title_ar="منتجات من محفظة الشركة",
        prod_title_en="Products from the portfolio",
        prod_sub_ar="أمثلة منشورة على الموقع الرسمي، بالاسم والمادة الفعالة",
        prod_sub_en="Examples published on the official site, with name and active ingredient",
        products=[
            ("Adolor", "Adolor", "كيتورولاك 30 مجم / 2 مل — أمبولات للحقن العضلي أو الوريدي.", "Ketorolac 30 mg / 2 ml — solution for IM or IV injection.", "img/pack-adolor.webp"),
            ("Azrolid", "Azrolid", "أزيثرومايسين 500 مجم — أقراص مغلفة، مضاد حيوي ماكروليدي.", "Azithromycin 500 mg — coated tablets, macrolide antibiotic.", "img/pack-azrolid.webp"),
            ("Cefaxone", "Cefaxone", "سيفترياكسون 1 جم — مسحوق لمحلول الحقن أو التسريب.", "Ceftriaxone 1 g — powder for solution for injection or infusion.", "img/pack-cefaxone.webp"),
            ("Ketolac", "Ketolac", "كيتورولاك 30 مجم / 2 مل — 20 أمبولة، للألم الحاد.", "Ketorolac 30 mg / 2 ml — 20 ampoules, for acute pain.", "img/pack-ketolac.webp"),
            ("Neurovit", "Neurovit", "فيتامينات B1 وB6 وB12 — 6 أمبولات 3 مل، لحالات التهاب الأعصاب.", "Vitamins B1, B6 and B12 — 6 ampoules of 3 ml, for neuritis.", "img/pack-neurovit.webp"),
            ("Bilichol", "Bilichol", "حمض ألفا ليبويك وسيليمارين — 24 قرصًا مغلفًا.", "Alpha lipoic acid with silymarin — 24 coated tablets.", "img/pack-bilichol.webp"),
        ],
        gallery=[
            ("img/pharco-Pharco.jpg", "مبنى فاركو — الصورة من موقع الشركة.", "The Pharco building. Photo from the company's site."),
            ("img/pharco-solid-dosage-forms.jpg", "خط أقراص — الصورة من موقع الشركة.", "A tablet line. Photo from the company's site."),
            ("img/pharco-Manufacturing.jpg", "خط تعبئة فايالات — الصورة من موقع الشركة.", "A vial filling line. Photo from the company's site."),
            ("img/pharco-lab.jpg", "معمل مراقبة جودة — الصورة من موقع الشركة.", "A quality control laboratory. Photo from the company's site."),
        ],
        contact=[
            ("pin", "المقر الرئيسي", "Head office",
             "قطعة 208، شارع التسعين الشمالي، التجمع الخامس، القاهرة الجديدة، مصر",
             "Plot 208, North 90 St., 5th Settlement, New Cairo, Egypt",
             "عنوان مقر مجموعة فاركو كما هو منشور على موقعها. عنوان مصنع الشركة غير منشور على الموقع.", "The group head office as published on its site. The company's plant address is not published there."),
            ("tel", "التليفون", "Phone", '<a href="tel:+202813842233" dir="ltr">+20 2 8138 4223</a>', '<a href="tel:+202813842233" dir="ltr">+20 2 8138 4223</a>',
             "منشور على الموقع بصيغة (+202813842233) و+20 28138422 (33) (44).", "Published on the site as (+202813842233) and +20 28138422 (33) (44)."),
            ("mail", "البريد الإلكتروني", "Email", '<a href="mailto:Pharco.commercial@pharco-corp.com" dir="ltr">Pharco.commercial@pharco-corp.com</a>', '<a href="mailto:Pharco.commercial@pharco-corp.com" dir="ltr">Pharco.commercial@pharco-corp.com</a>',
             "بريد تطوير الأعمال والتصنيع للغير، من صفحة التواصل الرسمية.", "Business development and CMO address, from the official contact page."),
            ("mail", "بريد التوظيف", "Careers email", '<a href="mailto:HR@pharco-corp.com" dir="ltr">HR@pharco-corp.com</a>', '<a href="mailto:HR@pharco-corp.com" dir="ltr">HR@pharco-corp.com</a>', "", ""),
            ("web", "الموقع الرسمي", "Website", '<a href="https://pharco.com" target="_blank" rel="noopener" dir="ltr">pharco.com</a>', '<a href="https://pharco.com" target="_blank" rel="noopener" dir="ltr">pharco.com</a>', "", ""),
        ],
        sources=[
            ("قصة الشركة والتأسيس والافتتاح", "Company story, founding and opening", "https://pharco.com/ar/our-story"),
            ("تاريخ فاركو (1983 و1987)", "Pharco history (1983 and 1987)", "https://pharco.com/en/history"),
            ("التصنيع والأشكال الدوائية والشهادات", "Manufacturing, dosage forms and certifications", "https://pharco.com/ar/science-manufacturing"),
            ("المجالات العلاجية", "Therapeutic areas", "https://pharco.com/ar/products-therapeutic-areas"),
            ("شركات المجموعة", "Group companies", "https://pharco.com/ar/pharco-group"),
            ("العنوان والتليفون والبريد", "Address, phone and email", "https://pharco.com/ar/contact"),
            ("المنتجات والصور", "Products and photos", "https://pharco.com/ar/products-overview"),
        ],
        email_domain_hint="name@pharco-corp.com",
    )

    for slug, d in (("eipico", eipico), ("pharco", pharco)):
        d['slug'] = slug
        with open(os.path.join(OUT, slug + ".html"), "w", encoding="utf-8") as f:
            f.write(page(d))
        print("wrote", slug + ".html")

    # claimed variant: the company has taken the page and replaced its hero photo
    claimed = dict(eipico)
    claimed.update(
        title="إيبيكو — صفحة موثّقة (معاينة)",
        claimed=True,
        hero_img="img/eipico-mfg-hero.jpg",
        hero_cap_ar="هذه الصورة رفعتها الشركة بنفسها من لوحة التحكم، واستبدلت صورة الموقع القديمة.",
        hero_cap_en="This photo was uploaded by the company from its dashboard, replacing the earlier one.",
    )
    claimed['gallery'] = list(claimed['gallery'])
    claimed['gallery'][0] = (claimed['gallery'][0][0],
        "صورة رفعتها الشركة من لوحة التحكم.",
        "A photo the company uploaded from its dashboard.")
    with open(os.path.join(OUT, "eipico-claimed.html"), "w", encoding="utf-8") as f:
        f.write(page(claimed, claimed=True))
    print("wrote eipico-claimed.html")

