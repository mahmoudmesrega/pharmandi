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
    """30 Dec 2026, his decision: the claim ships without an editor, so this screen is not an editor.

    It was a preview of a dashboard with eleven fields, a Save button and a subtitle promising that
    saving updates the page straight away. None of that was ever connected to anything, and a claim
    that leads to a screen which cannot save is worse than no claim at all. The fields and the Save
    button are gone rather than left dead; what is left says what a claim does today and what this
    screen cannot do, and shows the company its own record as it stands, read-only.
    """
    name = esc(rec.get("name_en"))
    c = rec.get("contact") or {}
    rows = [
        ("الاسم بالعربي", "Name in Arabic", rec.get("name_ar")),
        ("الاسم بالإنجليزي", "Name in English", rec.get("name_en")),
        ("العنوان", "Address", c.get("address")),
        ("تليفون", "Phone", first(c.get("phone"))),
        ("إيميل", "Email", first(c.get("email"))),
        ("الموقع الرسمي", "Official website", c.get("site")),
        ("سنة التأسيس", "Founded", rec.get("founded")),
    ]
    shown = ""
    for ar, en, val in rows:
        if not val:
            continue
        shown += f'<div class="ro"><span>{T(ar, en)}</span><b dir="ltr">{esc(val)}</b></div>'

    _n_ar = rec.get("name_ar") or rec.get("name_en_short") or rec.get("name_en") or ""
    _n_en = rec.get("name_en_short") or rec.get("name_en") or rec.get("name_ar") or ""
    dash_name = (" — " + T(_n_ar, _n_en)) if (_n_ar or _n_en) else ""

    body = f"""<div class="wrap">
<div class="pagehead">
  <h1>{T("لوحة الشركة", "Company dashboard")}{dash_name}</h1>
</div>
<div class="panel">
  <p class="lead2">{T("هذه الصفحة لكم. استلامها يوثّق الشركة على فارماندي: الشارة الصفراء على صفحتكم، وبطاقتكم في دليل الشركات، وحق نشر الوظائف باسم الشركة.",
                     "This page is yours. Claiming it verifies the company on Pharmandi: the yellow badge on your page, your company card in the directory, and the right to post jobs as the company.")}</p>
  <p class="lead2">{T("لا يمكن تعديل نص الصفحة أو صورها من هذه الشاشة حالياً.",
                     "The page's text and photos cannot be edited from this screen today.")}</p>
</div>
<div class="panel">
  <h3>{T("ما تعرضه صفحتكم الآن", "What your page shows now")}</h3>
  <p class="sub">{T("للقراءة فقط.", "Read only.")}</p>
  {shown}
  <p class="out"><a class="btn ghost" href="/co/{esc(rec.get("slug"))}.html">{T("عرض الصفحة", "View the page")} ↗</a></p>
</div>
</div>"""
    out = f"""<!doctype html>
<html lang="en" dir="ltr">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Company dashboard — {name} | Pharmandi</title>
<meta name="robots" content="noindex,nofollow" />
<style>{CSS}
.lead2{{margin:0 0 10px;font-size:15.5px;color:var(--ink);line-height:1.75}}
.lead2:last-child{{margin-bottom:0}}
.ro{{display:flex;gap:14px;align-items:baseline;padding:8px 0;border-bottom:1px solid var(--line);font-size:14px}}
.ro:last-child{{border-bottom:0}}
.ro span{{color:var(--ink-3);min-width:150px}}
.ro b{{font-weight:600;color:var(--ink)}}
</style></head>
<body class="ar">
{B.SPRITE}
{B.header({})}
{body}
{B.footer({"email_domain_hint": "name@sedicopharma.com"})}
</body></html>
"""
    # the footer carries the claim dialog for a public page; the dashboard is not that page, so the
    # dialog and nothing else leaves this screen. A dead form on the dashboard is the thing this
    # change exists to remove.
    import re as _re
    out = _re.sub(r'<dialog id="claimdlg">.*?</dialog>', '', out, flags=_re.S)
    return out


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    rec = json.load(open(os.path.join(here, "records-dir", "sedico.json"), encoding="utf-8"))
    rec["claimed"] = True
    open(os.path.join(here, "co-edit.html"), "w", encoding="utf-8").write(render(rec))
    print("wrote co-edit.html")
