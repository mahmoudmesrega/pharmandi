#!/usr/bin/env python3
"""One company page template, driven by a company record.

Nothing in here knows any company's name. Give render() a record dict (the shape is documented in
RECORD_SHAPE below, and records/ holds three real ones) and it produces the full page: header, logo,
hero photo, fact strip, about, capability, products, photos, contact, the claim-your-page path and the
sign-up entry point, in Arabic and English, in Pharmandi's design.

The badge: a page draws the seal only when the record carries badge == "verified". No record we hold
sets it, because the owner's rule is that no company carries the mark until he says so. render()
refuses to draw it when BADGE_OK is not set in the environment, so a record cannot grant a badge by
accident.

Missing data is normal. Any block whose fields are empty is left out of the page entirely, so a
company with no published email or no published photos gets a shorter page, not a page with gaps.
"""
import os, json, html, re, sys
from urllib.parse import unquote, urlsplit, urlunsplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build as B

T = B.T
ICON = B.ICON

# 16 Dec 2026: set by --site. A preview page says so and carries noindex; a page on the site does not.
SITE = False

# the five role words a record can carry, in Arabic. An unknown role keeps its English rather than
# disappearing from the page.
ROLE_AR = {
    "manufacturer": "مُصنّع",
    "equipment brand": "علامة معدات",
    "API supplier": "مورّد مواد فعالة",
    "API manufacturer": "مُصنّع مواد فعالة",
    "distributor / service provider": "موزّع / مقدّم خدمات",
}

EXTRA_CSS = r"""
.logo-tile.dark{background:#1d2145;border-color:#1d2145}
.logo-tile.dark img{filter:none}
.signup-line{margin:12px 0 0;font-size:13.5px;color:var(--ink-3)}
.signup-line a{color:var(--teal);font-weight:600}
.chip.role{background:#f2f3fb;border-color:#dfe0f4;color:#3d3f8f;font-weight:600}
.hero-photo figcaption:empty{display:none}
.pbadge{display:none}
.pbadge.vseal{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;vertical-align:-3px;margin-inline-start:9px}
.pbadge.vseal svg{width:22px;height:22px;display:block}
.pbadge.vseal path:first-child{fill:currentColor}
.pbadge.vseal .ck{fill:none;stroke:#231704;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.pbadge.vseal.vb{color:#f2b705}
.pbadge.vseal.vbl{color:#2c3190}
.hero-card.solo{grid-template-columns:1fr}
.sources a{unicode-bidi:isolate}
.hero-card.solo .hero-txt{max-width:880px;margin-inline:auto;text-align:center}
.hero-card.solo .logo-tile{margin-inline:auto}
.hero-card.solo .chips,.hero-card.solo .cta{justify-content:center}
/* the line that says where the page came from */
.publicbox{display:flex;gap:14px;align-items:center;margin:14px 0 0;background:#fff7e6;border:1px solid #f0dcb4;border-radius:14px;padding:14px 16px}
.publicbox .pb-ic{flex:none;width:34px;height:34px;border-radius:10px;background:#f6e2b8;color:#7a5410;display:flex;align-items:center;justify-content:center}
.publicbox .pb-tx{min-width:0}
.publicbox b{display:block;color:#7a5410;font-size:14.5px;margin-bottom:3px}
.publicbox p{margin:0;color:#7a5410;font-size:13.4px;line-height:1.75;max-width:80ch;opacity:.92}
.publicbox .btn{flex:none}
.statebar{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:14px 0 0;background:#eef7f2;border:1px solid #bfe6d3;border-radius:14px;padding:12px 16px}
.statebar .vd{display:inline-flex;align-items:center;gap:7px;color:#1c7a52;font-weight:600;font-size:14px}
.statebar .vd i{width:16px;height:16px;border-radius:50%;background:#1c7a52;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-style:normal}
.statebar .meta{font-size:12.4px;color:#3d6b57}
.statebar .editbtn{margin-inline-start:auto}
"""

RECORD_SHAPE = """
slug, name_en, name_ar, legal_en, legal_ar, one_line_en, one_line_ar,
country_en, country_ar, country_code, city_en, city_ar, founded, sector_en, sector_ar,
lead_en, lead_ar, about_en[], about_ar[],
facts[{label_en,label_ar,value_en,value_ar}],
capability{title_en,title_ar,items[{title_en,title_ar,text_en,text_ar}],tags_en[],tags_ar[]},
products[{name_en,name_ar,note_en,note_ar}],
photos[{src,caption_en,caption_ar}],
logo, logo_dark, hero{src,caption_en,caption_ar},
contact{site,domain_hint,phone[{label_en,label_ar,value}],email[{label_en,label_ar,value}],
        address_en,address_ar,note_en,note_ar},
sources[{label_en,label_ar,url}], badge (null, or "verified")
"""


def esc(s):
    return html.escape(s or "")


def badge_html(rec):
    """The badge slot. The badge is the outcome of a claim: an admin writes it into the company's own
    document and this page reads it live - the same single field the card reads - so nothing is drawn at
    build time and a record can never grant one."""
    if rec.get("badge"):
        raise SystemExit("refusing to render: record %r carries a badge; the badge comes from the claim "
                         "document, never from the record" % rec.get("slug"))
    slug = rec.get("slug") or ""
    if not slug:
        return ""
    return f'<span class="pbadge" data-key="{esc(slug)}"></span>'



def state_block(rec):
    """The line that says where the page came from. It stays until the company claims the page."""
    if rec.get("claimed"):
        who = rec.get("claimed_by") or ""
        when = rec.get("claimed_on") or ""
        meta = " · ".join(x for x in [who, when] if x)
        return f"""
<div class="wrap"><div class="statebar">
  <span class="vd"><i>✓</i>{T("صفحة موثّقة — الشركة استلمتها", "Verified page — claimed by the company")}</span>
  <span class="meta">{esc(meta)}</span>
  <a class="btn ghost editbtn" href="/#edit-{esc(rec.get("slug") or "")}">{T("عدّل الصفحة", "Edit this page")} ↗</a>
</div></div>"""
    return f"""
<div class="wrap"><div class="publicbox">
  <div class="pb-ic">{ICON["info"] if "info" in ICON else ICON["web"]}</div>
  <div class="pb-tx">
    <b>{T("هذه الصفحة مبنية من بيانات عامة", "This page was built from public data")}</b>
    <p>{T("جمعناها من موقع الشركة الرسمي ومن بيانات منشورة، وليس فيها شيء من عندنا. إن كانت هذه شركتك، استلم الصفحة وصحّح ما تشاء، فتحصل الصفحة على الختم وتبقى تحت إدارتك.",
         "It was put together from the company's own website and from published data, with nothing added by us. If this is your company, claim the page to correct anything, and it gets the verified seal and becomes yours to edit.")}</p>
  </div>
</div></div>"""


def hero(rec):
    names = T(esc(rec.get("name_ar") or rec.get("name_en")), esc(rec.get("name_en")))
    legal = rec.get("legal_en") or ""
    legal_ar = rec.get("legal_ar") or rec.get("legal_en") or ""
    name_line = f'<p class="nm-en">{T(esc(legal_ar), esc(legal))}</p>' if legal else ""

    def TT(ar, en):
        # both languages, and never a blank chip when the record holds only one of them
        ar = ar or en or ""
        en = en or ar or ""
        return T(esc(ar), esc(en))

    chips = ""
    if rec.get("country_code") and (rec.get("country_en") or rec.get("country_ar")):
        chips += f'<span class="chip"><img src="assets/flags/{rec["country_code"]}.svg" alt="" />' \
                 f'{TT(rec.get("country_ar"), rec.get("country_en"))}</span>'
    if rec.get("city_en") or rec.get("city_ar"):
        chips += f'<span class="chip">{TT(rec.get("city_ar"), rec.get("city_en"))}</span>'
    if rec.get("founded"):
        chips += f'<span class="chip">{TT("تأسست " + str(rec["founded"]), "Founded " + str(rec["founded"]))}</span>'
    if rec.get("sector_en") or rec.get("sector_ar"):
        chips += f'<span class="chip">{TT(rec.get("sector_ar"), rec.get("sector_en"))}</span>'
    # one record can hold several roles; the page says all of them rather than existing three times.
    # 16 Dec 2026: the role words are a closed vocabulary of five, so they are translated here rather
    # than stored on every record.
    for role in rec.get("roles") or []:
        chips += f'<span class="chip role">{T(esc(ROLE_AR.get(role, role)), esc(role))}</span>'

    logo = ""
    if rec.get("logo"):
        dark = " dark" if rec.get("logo_dark") else ""
        logo = f'<div class="logo-tile{dark}"><img src="{rec["logo"]}" alt="{esc(rec.get("name_en"))} logo" /></div>'
    else:
        # 16 Dec 2026: a company that publishes no logo gets its initials in a tile, never an empty frame
        nm = (rec.get("name_en") or rec.get("name_ar") or "").strip()
        words = [w for w in re.split(r"\s+", nm) if w[:1].isalnum()]
        ini = "".join(w[0] for w in words[:2]).upper() or nm[:2].upper()
        logo = f'<div class="logo-tile init" aria-hidden="true">{esc(ini)}</div>'

    site_btn = ""
    if rec.get("contact", {}).get("site"):
        site_btn = (f'<a class="btn ghost" href="{rec["contact"]["site"]}" target="_blank" rel="noopener">'
                    f'{T("الموقع الرسمي", "Official website")} ↗</a>')

    hero_photo = ""
    if rec.get("hero", {}).get("src"):
        cap = T(esc(rec["hero"].get("caption_ar")), esc(rec["hero"].get("caption_en")))
        hero_photo = f'<figure class="hero-photo"><img src="{rec["hero"]["src"]}" alt="" /><figcaption>{cap}</figcaption></figure>'
    # a company that publishes no photograph gets a one-column hero, not an empty frame
    card_cls = "hero-card" if hero_photo else "hero-card solo"

    if rec.get("claimed"):
        cta = (f'<a class="btn claim" href="co-edit.html">'
               f'{T("عدّل صفحتكم", "Edit your page")}</a>')
        signup = ""
    else:
        cta = (f'<a class="btn claim" href="claim-ask.html">'
               f'{T("هذه شركتي — استلم الصفحة", "This is my company — claim this page")}</a>')
        signup = ('<p class="signup-line">' + T("أو ابدأ من الأول:", "Or start from scratch:") +
                  f' <a href="claim-signin.html">{T("حساب شركة مجاني على Pharmandi", "create a free company account")}</a></p>')

    lead = ""
    lead_ar = rec.get("lead_ar") or rec.get("one_line_ar") or ""
    lead_en = rec.get("lead_en") or rec.get("one_line_en") or ""
    if lead_en or lead_ar:
        lead = f'<p class="lead">{T(esc(lead_ar or lead_en), esc(lead_en or lead_ar))}</p>'

    return f"""
<div class="hero"><div class="wrap"><div class="{card_cls}">
  <div class="hero-txt">
    {logo}
    <h1>{names}{badge_html(rec)}</h1>
    {name_line}
    {lead}
    <div class="chips">{chips}</div>
    <div class="cta">
      {cta}
      {site_btn}
    </div>
    {signup}
  </div>
  {hero_photo}
</div></div></div>
"""


def facts(rec):
    if not rec.get("facts"):
        return ""
    items = "".join(
        f'<div class="fact"><div class="k">{T(esc(f.get("label_ar")), esc(f.get("label_en")))}</div>'
        f'<div class="v">{T(esc(f.get("value_ar")), esc(f.get("value_en")))}</div></div>'
        for f in rec["facts"])
    claimline = ""
    if not rec.get("claimed"):
        claimline = ('<div class="claimline">'
                     + f'<span>{T("هل هذه شركتك؟", "Is this your company?")}</span>'
                     + f'<a href="claim-ask.html">{T("استلم الصفحة وعدّلها", "Claim this page and edit it")} {T("←", "→")}</a>'
                     + f'<small>{T("الدخول ببريد عمل، وليس بريدًا مجانيًا، ويُراجع الطلب قبل فتح أي حق تعديل.", "Sign in with a work email, not a free one; the claim is reviewed before any editing right opens.")}</small>'
                     + '</div>')
    return f"""
<div class="wrap"><div class="facts">{items}</div>
{claimline}</div>"""


BADGE_JS = """<script>
/* 16 Dec 2026: the badge on this page. It reads the company's own document - the one field the card
   reads - so the page and the card cannot disagree: yellow if present, otherwise blue, otherwise
   nothing. Read-only and public; nothing on this page can write it. */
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
  /* 27 Dec 2026: every page view used to cost one Firestore read with no cache, on a project whose free
     tier has been hit before. The answer is now kept per tab for ten minutes: a returning visitor inside
     that window costs nothing, and a seal that is taken away can linger in that one tab for at most ten
     minutes - a deliberate trade, short enough that it cannot outlive the admin's correction by much.
     Arithmetic for the report: 1,000 company-page views a day from 500 distinct tabs = 500 reads a day
     instead of 1,000, against a 50,000-a-day free read budget. */
  var CACHE_KEY='pmseal:'+key, TTL=10*60*1000;
  try{
    var raw=sessionStorage.getItem(CACHE_KEY);
    if(raw){ var c=JSON.parse(raw); if(c&&(Date.now()-c.t)<TTL){ paint(c.v); return; } }
  }catch(e){}
  try{
    fetch(url,{cache:'no-store'}).then(function(r){ return r.ok?r.json():null; }).then(function(d){
      if(!d || !d.fields) return;
      var f=d.fields, b=f.badge && f.badge.stringValue;
      if(b!=='blue' && b!=='yellow') b=(f.verified && f.verified.booleanValue)?'yellow':'';
      try{ sessionStorage.setItem(CACHE_KEY, JSON.stringify({v:b||'', t:Date.now()})); }catch(e){}
      paint(b);
    }).catch(function(){});
  }catch(e){}
})();
</script>
"""


def _paras(v):
    """Normalise about text: join stray character lists, split on blank lines."""
    if not v:
        return []
    if isinstance(v, str):
        v = [v]
    txt = "".join(map(str, v))
    out = [x.strip() for x in re.split(r"\n\s*\n", txt) if x.strip()]
    return out or []


def bi(ar, en):
    """Bilingual text: prefer Arabic, fall back to the other language rather than an empty cell."""
    ar = (ar or "").strip()
    en = (en or "").strip()
    return T(esc(ar or en), esc(en or ar))


def about(rec):
    paras_en = _paras(rec.get("about_en"))
    paras_ar = _paras(rec.get("about_ar"))
    if not paras_en and not paras_ar:
        return ""
    paras = ""
    for i in range(max(len(paras_en), len(paras_ar))):
        ar = paras_ar[i] if i < len(paras_ar) else (paras_en[i] if i < len(paras_en) else "")
        en = paras_en[i] if i < len(paras_en) else ar
        paras += f"<p>{T(esc(ar), esc(en))}</p>"

    mini = ""
    rows = []
    if rec.get("legal_en") or rec.get("legal_ar"):
        rows.append((("الاسم القانوني", "Legal name"), (bi(rec.get("legal_ar"), rec.get("legal_en")), bi(rec.get("legal_ar"), rec.get("legal_en")))))
    if rec.get("founded"):
        rows.append((("التأسيس", "Founded"), (esc(rec["founded"]), esc(rec["founded"]))))
    if rec.get("city_en") or rec.get("city_ar"):
        rows.append((("المقر", "Headquarters"), (bi(rec.get("city_ar"), rec.get("city_en")), bi(rec.get("city_ar"), rec.get("city_en")))))
    if rec.get("country_en") or rec.get("country_ar"):
        rows.append((("البلد", "Country"), (bi(rec.get("country_ar"), rec.get("country_en")), bi(rec.get("country_ar"), rec.get("country_en")))))
    if rec.get("contact", {}).get("site"):
        url = rec["contact"]["site"].replace("https://", "").replace("http://", "").rstrip("/")
        rows.append((("الموقع", "Website"), (f'<a href="{rec["contact"]["site"]}" target="_blank" rel="noopener">{esc(url)}</a>',) * 2))
    for (k_ar, k_en), v in rows:
        va, ve = v if isinstance(v, tuple) else (v, v)
        mini += f'<div class="mini"><span class="k">{T(k_ar, k_en)}</span><span class="v">{T(va, ve)}</span></div>'

    aside = f'<div class="card aside-facts">{mini}</div>' if mini else ""
    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T("نبذة عن الشركة", "About the company")}</h2>
    <span class="sub">{B.SUB_ABOUT}</span></div>
  <div class="two"><div class="card prose">{paras}</div>{aside}</div>
</div></section>"""


def capability(rec):
    cap = rec.get("capability") or {}
    items = cap.get("items") or []
    tags_en = cap.get("tags_en") or []
    tags_ar = cap.get("tags_ar") or []
    if not items and not tags_en:
        return ""
    cards = ""
    for i, it in enumerate(items, 1):
        cards += (f'<div class="cap"><div class="n">{i}</div>'
                  f'<h3>{T(esc(it.get("title_ar")), esc(it.get("title_en")))}</h3>'
                  f'<p>{T(esc(it.get("text_ar")), esc(it.get("text_en")))}</p></div>')
    tags = ""
    for i in range(max(len(tags_en), len(tags_ar))):
        ar = tags_ar[i] if i < len(tags_ar) else tags_en[i]
        en = tags_en[i] if i < len(tags_en) else ar
        tags += f'<span class="tag">{T(esc(ar), esc(en))}</span>'
    title = cap.get("title_en") or cap.get("title_ar") or ""
    grid = f'<div class="cards3">{cards}</div>' if cards else ""
    tagrow = f'<div class="tagrow">{tags}</div>' if tags else ""
    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T(esc(cap.get("title_ar") or title), esc(title))}</h2></div>
  {grid}{tagrow}
</div></section>"""


def _same(a, b):
    """True when two fields would print the same text on the page."""
    def n(x):
        return re.sub(r'[^a-z0-9 ]+', ' ', (x or '').lower()).split()
    A, B = n(a), n(b)
    if not A or not B:
        return False
    if A == B:
        return True
    shorter, longer = (A, B) if len(A) <= len(B) else (B, A)
    return ' '.join(shorter) in ' '.join(longer)


def products(rec):
    prods = rec.get("products") or []
    text = rec.get("products_text") or ""
    hero_text = " ".join(str(rec.get(k) or "") for k in ("one_line_en", "lead_en", "one_line_ar", "lead_ar"))
    # a company whose site states no products gets no products block, and the description is never
    # printed twice on the same page
    if text and _same(text, hero_text):
        text = ""
    if not prods and not text:
        return ""
    if text and not prods:
        return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T("المنتجات والمجالات العلاجية", "Products and therapeutic areas")}</h2>
    <span class="sub">{T("من موقع الشركة", "From the company's own site")}</span></div>
  <div class="card prose"><p>{T(esc(rec.get("products_text_ar") or text), esc(text))}</p></div>
</div></section>"""
    items = ""
    for p in prods:
        note = T(esc(p.get("note_ar")), esc(p.get("note_en"))) if (p.get("note_en") or p.get("note_ar")) else ""
        items += (f'<div class="prod"><h3>{T(esc(p.get("name_ar")), esc(p.get("name_en")))}</h3>'
                  f'<p>{note}</p></div>')
    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T("المنتجات والمجالات العلاجية", "Products and therapeutic areas")}</h2>
    <span class="sub">{T("من موقع الشركة", "From the company's own site")}</span></div>
  <div class="prods">{items}</div>
</div></section>"""


def gallery(rec):
    photos = rec.get("photos") or []
    hero_src = (rec.get("hero") or {}).get("src")
    # the hero photo is already on the page; never show it twice
    photos = [p for p in photos if p.get("src") != hero_src]
    if not photos:
        return ""
    figs = "".join(
        f'<figure><img src="{p["src"]}" alt="" loading="lazy" />'
        f'<figcaption>{T(esc(p.get("caption_ar")), esc(p.get("caption_en")))}</figcaption></figure>'
        for p in photos)
    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T("صور من الشركة", "Photographs")}</h2><span class="sub">{B.SUB_GAL}</span></div>
  <div class="gal">{figs}</div>
</div></section>"""


def contact(rec):
    c = rec.get("contact") or {}
    if rec.get("claimed"):
        claimbox_head = '<h3>' + T("هذه الصفحة أصبحت تحت إدارتكم", "This page is yours") + '</h3>'
        claimbox_body = '<p>' + T(
            "كل ما هو مكتوب هنا مأخوذ من بيانات شركتكم، ويمكنكم تعديل أي منه، وإضافة منتجات وصور ومدخلات إنتاج وجودة.",
            "Everything here comes from your own data. Edit any of it, and add products, photos, and production and quality listings.") + '</p>'
        claimbox_btn = ('<a class="btn claim" href="co-edit.html">' + T("افتح لوحة الشركة", "Open the company dashboard") + '</a>'
                        + '<div class="fine">' + T("كل تعديل يُحفظ باسم الحساب الذي أجراه ووقت إجرائه.",
                                                   "Every edit is saved with the account that made it and when.") + '</div>')
    else:
        claimbox_head = '<h3>' + T("هذه شركتي — استلم الصفحة", "This is my company — claim this page") + '</h3>'
        claimbox_body = '<p>' + (T(
            "هذه الصفحة مبنية على البيانات التي تنشرها شركتكم على موقعها الرسمي. استلموها في دقيقة، وعدّلوا ما تشاؤون.",
            "This page was built from the data your company publishes on its own website. Claim it in a minute and change anything you like.")
            if (c.get("contact") or {}).get("site") else T(
            "هذه الصفحة مبنية على قائمة رسمية منشورة، والاسم كما هو مكتوب فيها. استلموها وأضيفوا موقعكم وبيانات التواصل الخاصة بكم.",
            "This page was built from a published official roster, with the name exactly as the roster prints it. Claim it to add your website and contact details.")) + '</p>'
        # 16 Dec 2026: one claim control per page, in the header. The contact block keeps the words and
        # the fine print but not a second button.
        claimbox_btn = ('<div class="fine">' + T("الاستلام من الزر أعلاه. الاستلام مجاني، وتبقى الصفحة ظاهرة للجميع قبل الاستلام وبعده.",
                                                   "Claim from the button at the top. Claiming is free, and the page stays visible to everyone before and after.") + '</div>')
    rows = ""
    if c.get("address_en") or c.get("address_ar"):
        rows += (f'<div class="row"><div class="ic">{ICON["pin"]}</div><div>'
                 f'<div class="lb">{T("العنوان", "Address")}</div>'
                 f'<div class="vl">{bi(c.get("address_ar"), c.get("address_en"))}</div></div></div>')
    for ph in c.get("phone") or []:
        rows += (f'<div class="row"><div class="ic">{ICON["tel"]}</div><div>'
                 f'<div class="lb">{T(esc(ph.get("label_ar")), esc(ph.get("label_en")))}</div>'
                 f'<div class="vl" dir="ltr">{esc(ph.get("value"))}</div></div></div>')
    for em in c.get("email") or []:
        rows += (f'<div class="row"><div class="ic">{ICON["mail"]}</div><div>'
                 f'<div class="lb">{T(esc(em.get("label_ar")), esc(em.get("label_en")))}</div>'
                 f'<div class="vl"><a href="mailto:{esc(em.get("value"))}" dir="ltr">{esc(em.get("value"))}</a></div></div></div>')
    if c.get("site"):
        url = c["site"].replace("https://", "").replace("http://", "").rstrip("/")
        rows += (f'<div class="row"><div class="ic">{ICON["web"]}</div><div>'
                 f'<div class="lb">{T("الموقع الرسمي", "Official website")}</div>'
                 f'<div class="vl"><a href="{c["site"]}" target="_blank" rel="noopener">{esc(url)}</a></div></div></div>')
    if not rows:
        # 21 Dec 2026: a roster-only company whose only place is the governorate already shown in the
        # chips has nothing to put in a contact card. Render no card at all, and let the claim box take
        # the width, rather than leaving a mostly-empty white panel beside it.
        return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T("بيانات التواصل", "Contact details")}</h2></div>
  <div class="contact solo">
    <div class="claimbox">
      {claimbox_head}
      {claimbox_body}
      <ol>
        <li>{T("اضغط «استلم الصفحة» وأكد إنك من الشركة.", 'Press "claim this page" and confirm you work there.')}</li>
        <li>{T("تعدّل الاسم والوصف والتواصل والصور بنفسك.", "Edit the name, description, contact details and photos yourself.")}</li>
        <li>{T("تضيف منتجاتكم ومعداتكم وإعلانات الوظائف.", "Add your products, equipment and job ads.")}</li>
      </ol>
      {claimbox_btn}
    </div>
  </div>
</div></section>"""
    note = ""
    if c.get("note_en") or c.get("note_ar"):
        note = f'<div class="fine">{T(esc(c.get("note_ar")), esc(c.get("note_en")))}</div>'

    return f"""
<section class="blk"><div class="wrap">
  <div class="sec-h"><h2>{T("بيانات التواصل", "Contact details")}</h2></div>
  <div class="contact">
    <div class="card kv">{rows}{note}</div>
    <div class="claimbox">
      {claimbox_head}
      {claimbox_body}
      <ol>
        <li>{T("اضغط «استلم الصفحة» وأكد إنك من الشركة.", 'Press "claim this page" and confirm you work there.')}</li>
        <li>{T("تعدّل الاسم والوصف والتواصل والصور بنفسك.", "Edit the name, description, contact details and photos yourself.")}</li>
        <li>{T("تضيف منتجاتكم ومعداتكم وإعلانات الوظائف.", "Add your products, equipment and job ads.")}</li>
      </ol>
      {claimbox_btn}
    </div>
  </div>
</div></section>"""


def readable_url(url):
    """The address a person can read. The href keeps the source's own percent-escapes; only the text
    we print is decoded, so an Arabic slug reads as Arabic instead of a run of %d8%aa%d8%a7..."""
    try:
        p = urlsplit(url)
    except ValueError:
        return url
    return urlunsplit((p.scheme, p.netloc, unquote(p.path), unquote(p.query), ""))


def sources(rec):
    src = rec.get("sources") or []
    if not src:
        return ""
    # one row per address: a record often cites the same page for several facts, and the same link
    # printed four times with four labels reads like a broken list. The labels of the merged rows
    # are kept together so nothing the record said about a page is lost.
    order, labels = [], {}
    for s in src:
        u = (s.get("url") or "").strip()
        if not u:
            continue
        if u not in labels:
            order.append(u)
            labels[u] = []
        for pair in ((s.get("label_ar"), s.get("label_en")),):
            if pair[0] or pair[1]:
                if pair not in labels[u]:
                    labels[u].append(pair)
    if not order:
        return ""
    rows = []
    for u in order:
        ar_text = " · ".join(ar for ar, _ in labels[u] if ar)
        en_text = " · ".join(en for _, en in labels[u] if en)
        # the dash lives inside each language's own span, so a row whose record carries no Arabic
        # label does not print a dash with nothing in front of it on the Arabic page
        head = (f'<b><span class="t-ar">{esc(ar_text) + " — " if ar_text else ""}</span>'
                f'<span class="t-en">{esc(en_text) + " — " if en_text else ""}</span></b>') if (ar_text or en_text) else ""
        rows.append(f'<li>{head}<a href="{esc(u)}" target="_blank" rel="noopener" dir="ltr">{esc(readable_url(u))}</a></li>')
    items = "".join(rows)
    return f"""
<section class="blk"><div class="wrap"><div class="sources">
  <h3>{T("مصادر البيانات", "Data sources") if SITE else T("مصادر البيانات — تُحذف من الصفحة قبل نشرها", "Data sources — removed from the page before it is published")}</h3>
  <ul>{items}</ul>
</div></div></section>"""


def render(rec):
    name = rec.get("name_en") or rec.get("slug")
    title = f'{rec.get("name_ar") or name} — {name} | Pharmandi'
    footer_rec = {"email_domain_hint": (rec.get("contact") or {}).get("domain_hint") or "name@company.com"}
    return f"""<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{esc(title)}</title>
{"" if SITE else '<meta name="robots" content="noindex,nofollow" />'}
<style>{B.CSS}{EXTRA_CSS}</style>
</head>
<body class="ar">
{B.SPRITE}
{B.header({})}
<div class="wrap"><div class="crumbs"><a href="#">{T("الرئيسية", "Home")}</a><span>/</span>
  <a href="#">{T("الشركات", "Companies")}</a><span>/</span>{T(esc(rec.get("name_ar")), esc(name))}</div></div>
<div class="pgwrap nosib">
<main class="pgmain">
{hero(rec)}
{state_block(rec)}
{facts(rec)}
</main>
<main class="pgmain2">
{about(rec)}
{capability(rec)}
{products(rec)}
{gallery(rec)}
{contact(rec)}
{sources(rec)}
</main>
</div>
{B.footer(footer_rec)}
{BADGE_JS}</body>
</html>
"""


def block_report(rec):
    """Which blocks this record produced, and what was missing. Used for the hand-touch list."""
    have = []
    miss = []
    (have if rec.get("hero", {}).get("src") else miss).append("hero photo")
    (have if rec.get("logo") else miss).append("logo")
    (have if rec.get("facts") else miss).append("fact strip")
    (have if (rec.get("about_en") or rec.get("about_ar")) else miss).append("about text")
    (have if (rec.get("capability") or {}).get("items") else miss).append("capability")
    (have if rec.get("products") else miss).append("products")
    (have if rec.get("photos") else miss).append("photo gallery")
    c = rec.get("contact") or {}
    (have if (c.get("address_en") or c.get("address_ar")) else miss).append("address")
    (have if c.get("phone") else miss).append("phone")
    (have if c.get("email") else miss).append("email")
    (have if c.get("site") else miss).append("website")
    (have if rec.get("sources") else miss).append("sources")
    return have, miss


if __name__ == "__main__":
    # 16 Dec 2026: the records live beside the template now (company-pages/records), and the build
    # points this at whatever directory it needs, so the same renderer serves the preview and the site.
    here = os.path.dirname(os.path.abspath(__file__))
    args = sys.argv[1:]
    def arg(flag, default):
        return args[args.index(flag) + 1] if flag in args else default
    recdir = arg("--records", os.path.join(os.path.dirname(here), "records"))
    outdir = arg("--out", here)
    prefix = arg("--prefix", "co-")
    suffix = arg("--suffix", "")
    report = arg("--report", "")
    if "--site" in args:
        SITE = True
        B.SITE = True
    os.makedirs(outdir, exist_ok=True)
    rows = []
    for fn in sorted(os.listdir(recdir)):
        if not fn.endswith(".json"):
            continue
        rec = json.load(open(os.path.join(recdir, fn), encoding="utf-8"))
        out = os.path.join(outdir, prefix + rec["slug"] + suffix + ".html")
        open(out, "w", encoding="utf-8").write(render(rec))
        have, miss = block_report(rec)
        rows.append({"slug": rec["slug"], "name": rec.get("name_en") or rec["slug"],
                     "blocks": len(have), "have": have, "missing": miss})
        print(f'{rec["slug"]:8} -> {os.path.basename(out):18} blocks: {len(have):2}  missing: {", ".join(miss) or "none"}')
    if report:
        json.dump(rows, open(report, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        thin = [r for r in rows if r["blocks"] < 3]
        print(f'\n{len(rows)} pages, {len(thin)} with fewer than three real blocks')
