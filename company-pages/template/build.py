#!/usr/bin/env python3
# Builds two sample Pharmandi company pages (preview only) from real company data.
import os, shutil, html
from chip import CHIP_CSS, SPRITE, chip as vchip, both as vchip_both

OUT = "/tmp/build"
ASSETS = os.path.join(OUT, "assets")

def T(ar, en):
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
  --bg:#f6f8fc; --surface:#ffffff; --ink:#0a1e3c; --ink-2:#44597a; --ink-3:#6b7d99;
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
.hero-txt{padding:30px 32px 28px}
.logo-tile{min-width:96px;height:96px;border:1px solid var(--line);border-radius:18px;display:inline-flex;align-items:center;justify-content:center;background:#fff;padding:10px 16px;margin-bottom:16px}
.logo-tile img{max-height:72px;max-width:150px;object-fit:contain;margin:auto}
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
    ("الماركت بليس", "Marketplace", "/#marketplace"),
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

# 16 Dec 2026: the site build turns this on. The preview banner says the page is not published, which is
# true of a preview and false of a page on pharmandi.com, so the same template serves both.
SITE = False

def header(d):
    mnav = "".join(f'<a href="#">{T(ar, en)}</a>' for ar, en, _ in NAV)
    banner = "" if SITE else """
<div class="pv"><div class="wrap">
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v5M12 16.5v.5"/></svg>
  <span>{T('<b>معاينة</b> — صفحة شركة تجريبية أُنشئت من بيانات الشركة الرسمية. لم تُنشر على الموقع ولم تُرسل لأي شركة.', PV_EN)}</span>
</div></div>"""
    return f"""{banner}
<header class="top"><div class="wrap">
  <div class="hrow">
    <a class="brand" href="#"><img src="assets/mark-gear-p-navy.png" alt="" width="44" height="40" /><b>Pharma<span>ndi</span></b></a>
    <nav class="main">{nav_html()}</nav>
    <div class="langsw"><button type="button" data-lang="ar" class="on">ع</button><button type="button" data-lang="en">EN</button></div>
    <details class="mnav"><summary aria-label="Menu">☰</summary><div class="mm">{mnav}</div></details>
  </div>
</div></header>
"""

def crumbs(d):
    return f"""<div class="wrap"><div class="crumbs"><a href="#">{T('الرئيسية','Home')}</a><span>/</span><a href="#">{T('الشركات','Companies')}</a><span>/</span>{T(d['name_ar'], d['name_en_short'])}</div></div>"""

def hero(d):
    chips = "".join(f'<span class="chip">{c}</span>' for c in d["chips"])
    claim_btn = ''
    return f"""
<div class="hero"><div class="wrap"><div class="hero-card">
  <div class="hero-txt">
    <div class="logo-tile"><img src="{d['logo']}" alt="{html.escape(d['name_en_short'])} logo" /></div>
    <h1>{T(d['name_ar'], d['name_en_short'])}{d.get('vchip','')}</h1>
    <p class="nm-en">{T(d['name_line_ar'], d['name_line_en'])}</p>
    <p class="lead">{T(d['lead_ar'], d['lead_en'])}</p>
    <div class="chips">{chips}</div>
    <div class="cta">
      {claim_btn}
      <a class="btn ghost" href="{d['site']}" target="_blank" rel="noopener">{T('الموقع الرسمي','Official website')} ↗</a>
    </div>
  </div>
  <figure class="hero-photo"><img src="{d['hero_img']}" alt="" /><figcaption>{T(d['hero_cap_ar'], d['hero_cap_en'])}</figcaption></figure>
</div></div></div>
"""

def facts(d):
    items = "".join(f'<div class="fact"><div class="k">{T(k[0],k[1])}</div><div class="v">{T(v[0],v[1])}</div></div>' for k, v in d["facts"])
    line = '' if d.get('claimed') else (
        '<div class="claimline">'
        + f'<span>{T("هل دي شركتك؟","Is this your company?")}</span>'
        + f'<a href="/?lang=ar#claim-{d["slug"]}">{T("استلم الصفحة وعدّلها","Claim this page and edit it")} {T("←","→")}</a>'
        + f'<small>{T("الدخول بإيميل على دومين الشركة الرسمي، والطلب بيتراجع قبل ما أي حق تعديل يتفتح.","Sign in with an email on the company official domain; the claim is reviewed before any editing right opens.")}</small>'
        + '</div>')
    return f'<div class="wrap"><div class="facts">{items}</div>{line}</div>'

def about(d):
    paras = "".join(f'<p>{T(a, e)}</p>' for a, e in d["about"])
    mini = "".join(f'<div class="mini"><span class="k">{T(k[0],k[1])}</span><span class="v">{T(v[0],v[1])}</span></div>' for k, v in d["mini"])
    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T('نبذة عن الشركة','About the company')}</h2><span class="sub">{T('كل ما هنا منقول من مصادر الشركة نفسها',SUB_ABOUT)}</span></div>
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
    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T(d['prod_title_ar'], d['prod_title_en'])}</h2><span class="sub">{T(d['prod_sub_ar'], d['prod_sub_en'])}</span></div>
  <div class="prods">{items}</div>
</div></section>"""

def gallery(d):
    figs = ""
    for i, (img, ca, ce) in enumerate(d["gallery"]):
        tag = '<span class="galtag">' + T('رفعتها الشركة', 'Uploaded by the company') + '</span>' if (d.get('claimed') and i == 0) else ''
        figs += f'<figure><img src="{img}" alt="" loading="lazy" /><figcaption>{T(ca, ce)}{tag}</figcaption></figure>'
    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T('صور من الشركة','Photographs')}</h2><span class="sub">{T('مصدرها موقع الشركة الرسمي',SUB_GAL)}</span></div>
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
        rows += f'<div class="row"><div class="ic">{ICON[ic]}</div><div><div class="lb">{T(lab_ar, lab_en)}</div><div class="vl">{T(val_ar, val_en)}</div>{note}</div></div>'
    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T('بيانات التواصل','Contact details')}</h2></div>
  <div class="contact">
    <div class="card kv">{rows}</div>
    <div class="claimbox">
      <h3>{T('هذه شركتي — استلم الصفحة','This is my company — claim this page')}</h3>
      <p>{T('الصفحة دي معمولة من بيانات شركتكم المنشورة على موقعكم الرسمي. استلموها في دقيقة، وعدّلوا أي حاجة تحبوها.','This page was built from the data your company publishes on its own website. Claim it in a minute and change anything you like.')}</p>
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
    items = "".join(f'<li><b>{T(a,e)}</b> — <a href="{u}" target="_blank" rel="noopener">{u}</a></li>' for a, e, u in d["sources"])
    return f"""
<section class="blk"><div class="wrap"><div class="sources">
  <h3>{T('مصادر البيانات — تُحذف من الصفحة قبل نشرها','Data sources — removed from the page before it is published')}</h3>
  <ul>{items}</ul>
</div></div></section>"""

def footer(d):
    return f"""
<footer class="site"><div class="wrap">
  <div><b>Pharmandi</b><br/><small>{T('كل ما يخص صناعة الأدوية في مكان واحد.','Everything the pharma industry needs, in one place.')}</small></div>
  <small>{T('صفحة معاينة — بيانات الشركة مأخوذة من موقعها الرسمي.','Preview page — company data taken from its official website.')}</small>
</div></footer>
<dialog id="claimdlg"><div class="dlg">
  <h3>{T('استلم الصفحة','Claim this page')}</h3>
  <p>{T('اكتب بريدك على دومين الشركة. هنبعت رسالة تأكيد، وبعدها الصفحة تبقى تحت إيدك.','Use your company email address. We send a confirmation, then the page is yours to edit.')}</p>
  <label>{T('الاسم','Name')}</label><input type="text" data-ph-ar="اسمك" data-ph-en="Your name" />
  <label>{T('البريد الإلكتروني','Email')}</label><input type="email" data-ph-ar="{d['email_domain_hint']}" data-ph-en="{d['email_domain_hint']}" />
  <div class="row"><button class="btn claim" type="button" data-close>{T('إرسال طلب الاستلام','Send claim request')}</button><button class="btn ghost" type="button" data-close>{T('إلغاء','Cancel')}</button></div>
  <div class="fine">{T('معاينة فقط: مفيش أي حاجة بتتبعت فعلاً من الصفحة دي.','Preview only: nothing is actually sent from this page.')}</div>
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
  var startLang='ar';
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
  btns.forEach(function(x){{ x.addEventListener('click', fixClaimLang); }});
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
  <h3>{T('شركات تانية','Other companies')}</h3>
  <div class="sub2">{T('انتقل لصفحة شركة تانية من غير ما ترجع للقائمة','Jump to another company without going back to the list')}</div>
  <div class="sibgrid">{cards}</div>
  <a class="siball" href="companies.html">{T('كل الشركات ←','All companies →')}</a>
</aside>'''

def page(d, claimed=False):
    badge = ''
    if claimed:
        badge = ('<div class="claimbar">'
                 f'<div class="verified"><i>✓</i>{T("صفحة موثّقة — الشركة استلمتها","Verified page — claimed by the company")}</div>'
                 f'<a class="btn ghost editbtn" href="dashboard.html">{T("عدّل الصور من لوحة الشركة","Edit the photos from the company dashboard")} ↗</a>'
                 '</div>'
                 '<div class="auditline">'
                 f'<span>{T("آخر تعديل: ١٥ ديسمبر ٢٠٢٦، ٨:٥٤ م","Last edit: 15 Dec 2026, 8:54 PM")} · <b dir="ltr">ahmed.samy@eipico.com.eg</b> {T("(حساب الشركة)","(company account)")}</span>'
                 f'<a class="rb" href="dashboard.html">{T("سجل التعديلات","Edit history")}</a>'
                 f'<button class="rb" type="button">{T("رجوع للإصدار السابق","Roll back")}</button>'
                 '</div>')
    return f"""<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{html.escape(d['title'])}</title>
<meta name="robots" content="noindex,nofollow" />
<style>{CSS}</style>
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
<main class="pgmain2">
{about(d)}
{capability(d)}
{products(d)}
{gallery(d)}
{contact(d)}
{sources(d)}
</main>
</div>
{footer(d)}
</body>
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
        hero_cap_ar="الصورة دي رفعتها الشركة بنفسها من لوحة التحكم، واستبدلت صورة الموقع القديمة.",
        hero_cap_en="This photo was uploaded by the company from its dashboard, replacing the earlier one.",
    )
    claimed['gallery'] = list(claimed['gallery'])
    claimed['gallery'][0] = (claimed['gallery'][0][0],
        "صورة رفعتها الشركة من لوحة التحكم.",
        "A photo the company uploaded from its dashboard.")
    with open(os.path.join(OUT, "eipico-claimed.html"), "w", encoding="utf-8") as f:
        f.write(page(claimed, claimed=True))
    print("wrote eipico-claimed.html")

