#!/usr/bin/env python3
"""The screen a claimed company lands on: its own page, editable.

Same company record as the public page. Everything on it was written from public data and sits in
front of the company to correct, and the company can add products, photos, and its production and
quality listings. Preview only: nothing saves anywhere.
"""
import json, os, sys, html

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build as B
import co_page as P

T = B.T
esc = P.esc

CSS = B.CSS + P.EXTRA_CSS + r"""
.pagehead{padding:22px 0 6px}
.pagehead h1{font-size:26px;margin:0 0 6px}
.pagehead p{margin:0;color:var(--ink-2);font-size:14.5px;max-width:78ch}
.dash{display:grid;grid-template-columns:236px minmax(0,1fr);gap:18px;align-items:start;padding:14px 0 8px}
.side{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:14px;position:sticky;top:14px}
.who{display:flex;gap:10px;align-items:center;padding-bottom:12px;border-bottom:1px solid var(--line);margin-bottom:10px}
.who .lt{width:44px;height:44px;border-radius:10px;border:1px solid var(--line);display:flex;align-items:center;justify-content:center;padding:5px;background:#fff}
.who .lt img{max-width:34px;max-height:34px;object-fit:contain}
.who b{font-size:14px;display:block}
.who small{font-size:11.5px;color:#1c7a52;font-weight:600}
.side nav{display:grid;gap:2px}
.side nav a{font-size:13.2px;color:var(--ink-2);padding:8px 10px;border-radius:9px}
.side nav a.on{background:var(--teal-soft);color:var(--teal);font-weight:600}
.panel{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:18px 20px;margin-bottom:14px}
.panel h3{margin:0 0 3px;font-size:16.5px}
.panel .sub{margin:0 0 14px;font-size:12.8px;color:var(--ink-3)}
.frow{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:10px}
.f{display:flex;flex-direction:column;gap:5px}
.f label{font-size:12px;color:var(--ink-3)}
.f input,.f textarea{border:1px solid var(--line);border-radius:10px;padding:10px 11px;font:inherit;font-size:13.6px;background:#fff;color:var(--ink);direction:ltr;text-align:left}
.f textarea{min-height:74px;resize:vertical}
.pillrow{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 12px}
.pill2{border:1px solid var(--line);background:#fff;border-radius:999px;padding:6px 11px;font-size:12.4px;color:var(--ink-2);display:inline-flex;gap:7px;align-items:center}
.pill2 i{font-style:normal;color:var(--ink-3);font-size:14px;line-height:1}
.listing{border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-bottom:10px;display:grid;grid-template-columns:1fr auto;gap:10px;align-items:center}
.listing b{font-size:13.8px}
.listing small{display:block;color:var(--ink-3);font-size:12px;margin-top:2px}
.listing .acts{display:flex;gap:8px}
.listing .acts button{border:1px solid var(--line);background:#fff;border-radius:9px;padding:7px 11px;font:inherit;font-size:12px;color:var(--teal);font-weight:600;cursor:pointer}
.empty{border:1px dashed var(--line);border-radius:12px;padding:16px;text-align:center;color:var(--ink-3);font-size:13px;margin-bottom:10px}
.addtile{border:1px dashed #c9d3e6;border-radius:12px;padding:14px;text-align:center;color:var(--teal);font-weight:600;font-size:13.4px;background:#fbfcfe;cursor:pointer}
.savebar{display:flex;justify-content:space-between;align-items:center;gap:12px;background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:12px 16px;position:sticky;bottom:10px}
.savebar small{color:var(--ink-3);font-size:12px}
.notestrip{background:#fff7e6;border:1px solid #f0dcb4;color:#7a5410;border-radius:12px;padding:11px 14px;font-size:12.8px;margin:0 0 14px}
@media (max-width:900px){.dash{grid-template-columns:1fr}.side{position:static}.frow{grid-template-columns:1fr}}
"""


def listing(rec, kind):
    """One row per production or quality entry the company has listed."""
    rows = rec.get(kind) or []
    if not rows:
        return ('<div class="empty">'
                + T("مفيش أي إدخال لسه. الشركة تقدر تضيف أول واحد من تحت.",
                    "No entries yet. The company adds the first one below.")
                + '</div>')
    out = ""
    for r in rows:
        out += (f'<div class="listing"><div><b>{esc(r.get("title_en"))}</b>'
                f'<small>{esc(r.get("detail_en"))}</small></div>'
                f'<div class="acts"><button type="button">{T("تعديل", "Edit")}</button>'
                f'<button type="button">{T("حذف", "Remove")}</button></div></div>')
    return out


def first(v):
    """26 Dec 2026: contact phone and email are stored as plain strings in the records; the dashboard
    template still expected a list of {value: ...} objects and crashed on five of twelve sampled pages.
    Both shapes are accepted here so no record has to be rewritten for the screen to open."""
    if not v:
        return ""
    it = v[0] if isinstance(v, (list, tuple)) else v
    if isinstance(it, dict):
        return it.get("value", "")
    return str(it)


def render(rec):
    name = esc(rec.get("name_en"))
    c = rec.get("contact") or {}
    def f(lbl_ar, lbl_en, val, ph="", area=False):
        v = esc(val)
        field = (f'<textarea dir="ltr" placeholder="{esc(ph)}">{v}</textarea>' if area
                 else f'<input type="text" dir="ltr" value="{v}" placeholder="{esc(ph)}" />')
        return f'<div class="f"><label>{T(lbl_ar, lbl_en)}</label>{field}</div>'

    nav = ""
    for ar, en, on in [("بيانات الصفحة", "Page details", True), ("المنتجات", "Products", False),
                       ("الصور", "Photos", False), ("الإنتاج", "Production", False),
                       ("الجودة", "Quality", False), ("الوظائف", "Jobs", False), ("السير الذاتية", "CVs", False)]:
        cls = ' class="on"' if on else ''
        nav += f'<a href="#"{cls}>{T(ar, en)}</a>'

    details = f"""
    <div class="panel">
      <h3>{T("بيانات الصفحة", "Page details")}</h3>
      <p class="sub">{T("دي البيانات اللي جمعناها من موقعكم. صحّحوا أي حاجة، والحفظ بيحدّث الصفحة على طول.",
                        "This is what we collected from your own site. Correct anything; saving updates the page straight away.")}</p>
      <div class="frow">{f("الاسم بالعربي", "Name in Arabic", rec.get("name_ar"))}{f("الاسم بالإنجليزي", "Name in English", rec.get("name_en"))}</div>
      <div class="frow">{f("سطر التعريف", "One-line description", rec.get("one_line_en"), "One line about the company", True)}{f("العنوان", "Address", c.get("address_en"), "", True)}</div>
      <div class="frow">{f("تليفون", "Phone", first(c.get("phone")))}{f("إيميل", "Email", first(c.get("email")))}</div>
      <div class="frow">{f("الموقع الرسمي", "Official website", c.get("site"))}{f("سنة التأسيس", "Founded", rec.get("founded"), "YYYY")}</div>
    </div>"""

    products = f"""
    <div class="panel">
      <h3>{T("المنتجات والمجالات", "Products and therapeutic areas")}</h3>
      <p class="sub">{T("اللي على الصفحة دلوقتي، وزرار لإضافة منتج.", "What is on the page now, and a button to add a product.")}</p>
      <div class="pillrow">
        {''.join(f'<span class="pill2">{esc(t)} <i>×</i></span>' for t in (rec.get("capability") or {}).get("tags_en", [])[:8])}
      </div>
      <div class="addtile">+ {T("أضف منتج أو مجال", "Add a product or area")}</div>
    </div>"""

    photos = f"""
    <div class="panel">
      <h3>{T("الشعار والصور", "Logo and photos")}</h3>
      <p class="sub">{T("الشعار الحالي من موقعكم. ارفعوا صور المصنع والخطوط عشان الصفحة تبقى أقوى.",
                        "The current logo comes from your site. Upload plant and line photos to strengthen the page.")}</p>
      <div class="pillrow"><span class="pill2">{T("الشعار مرفوع", "Logo in place")} · {os.path.basename(rec.get("logo") or "logo")}</span>
      <span class="pill2">{T("صور المصنع", "Plant photos")} · {len(rec.get("photos") or [])}</span></div>
      <div class="addtile">+ {T("ارفع صور (JPG أو PNG، حتى 5 ميجا)", "Upload photos (JPG or PNG, up to 5 MB)")}</div>
    </div>"""

    production = f"""
    <div class="panel">
      <h3>{T("إدخالات الإنتاج", "Production listings")}</h3>
      <p class="sub">{T("خطوط ومعدات وقدرات إنتاجية تظهر في قسم الإنتاج وفي صفحتكم.",
                        "Lines, machines and capacity that show in the Production section and on your page.")}</p>
      {listing(rec, 'production')}
      <div class="addtile">+ {T("أضف إدخال إنتاج", "Add a production listing")}</div>
    </div>"""

    quality = f"""
    <div class="panel">
      <h3>{T("إدخالات الجودة", "Quality listings")}</h3>
      <p class="sub">{T("معامل، اعتمادات، وخدمات IPC تظهر في قسم الجودة وفي صفحتكم.",
                        "Labs, certifications and IPC services that show in the Quality section and on your page.")}</p>
      {listing(rec, 'quality')}
      <div class="addtile">+ {T("أضف إدخال جودة", "Add a quality listing")}</div>
    </div>"""

    # 26 Dec 2026: the heading printed a dash with nothing after it whenever name_ar was empty. The
    # company's own name follows the dash in the reader's language, and a record with no name at all
    # gets no dash.
    _n_ar = rec.get("name_ar") or rec.get("name_en_short") or rec.get("name_en") or ""
    _n_en = rec.get("name_en_short") or rec.get("name_en") or rec.get("name_ar") or ""
    dash_name = (" — " + T(_n_ar, _n_en)) if (_n_ar or _n_en) else ""

    body = f"""<div class="wrap">
<div class="pagehead">
  <h1>{T("لوحة الشركة", "Company dashboard")}{dash_name}</h1>
  <p>{T("استلمتوا الصفحة، وبقت تحت إيدكم: عدّلوا البيانات، ضيفوا منتجات وصور، وأضيفوا إدخالات الإنتاج والجودة.",
        "You have claimed the page and it is yours: correct the details, add products and photos, and add your production and quality listings.")}</p>
</div>
<div class="notestrip">{T("معاينة: الحفظ ورفع الصور مش متوصلين بأي سيرفر. الشكل والبيانات بس.",
                          "Preview: saving and uploads are not connected to any server. Layout and data only.")}</div>
<div class="dash">
  <div class="side">
    <div class="who">
      <div class="lt"><img src="{rec.get('logo') or ''}" alt="" /></div>
      <div><b>{esc(rec.get("name_ar"))}</b><small>{T("✓ موثّقة — استلمتها الشركة", "✓ Verified — claimed by the company")}</small></div>
    </div>
    <nav>{nav}</nav>
  </div>
  <div class="main-col">
    {details}
    {products}
    {photos}
    {production}
    {quality}
    <div class="savebar">
      <small>{T("آخر حفظ: من غير تغييرات", "Last saved: no changes yet")}</small>
      <span style="display:flex;gap:10px">
        <a class="btn ghost" href="co-sedico-claimed.html">{T("شوف الصفحة", "View the page")} ↗</a>
        <button class="btn" type="button">{T("احفظ", "Save")}</button>
      </span>
    </div>
  </div>
</div>
</div>"""
    return f"""<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Company dashboard — {name} | Pharmandi</title>
<meta name="robots" content="noindex,nofollow" />
<style>{CSS}</style></head>
<body class="ar">
{B.SPRITE}
{B.header({})}
{body}
{B.footer({"email_domain_hint": "name@sedicopharma.com"})}
</body></html>
"""


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    rec = json.load(open(os.path.join(here, "records-dir", "sedico.json"), encoding="utf-8"))
    rec["claimed"] = True
    open(os.path.join(here, "co-edit.html"), "w", encoding="utf-8").write(render(rec))
    print("wrote co-edit.html")
