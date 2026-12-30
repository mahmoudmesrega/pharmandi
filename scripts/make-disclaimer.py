#!/usr/bin/env python3
"""Builds site/disclaimer.html with the site's own header and footer.

26 Dec 2026, his word: the notice page opened looking like a different site. It is now
rendered from the same template the company pages use, so it carries the same bar, the same
menu, the same language control and the same footer. The words of the notice are untouched:
the two paragraphs below are copied from the page as it stood.
"""
import html, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "company-pages" / "template"))
import build as B  # noqa: E402

# This page is part of the published site, not a preview of a company page: no preview banner.
B.SITE = True

AR_H = "إخلاء المسؤولية"
EN_H = "DISCLAIMER"
AR_P = ("بيانات الشركات في هذا الدليل مجموعة من المواقع الرسمية للشركات ومن سجلات ومصادر عامة متاحة للجميع. "
        "نراجعها، لكننا لا نضمن اكتمالها أو دقتها في كل وقت. جميع أسماء الشركات والعلامات التجارية والشعارات "
        "المعروضة في هذا الدليل ملك لأصحابها، وتُعرض فقط بغرض التعريف بالشركات العاملة في الصناعة الدوائية. "
        "وجود أي شركة أو شعار في فارماندي لا يعني وجود شراكة أو اعتماد أو تأييد من الشركة أو لفارماندي. "
        "إذا كنت ممثلًا لشركة وتريد تعديل بياناتها أو إزالة شعارها، تواصل معنا وسنقوم بالتعديل أو الإزالة دون تأخير.")
EN_P = ("Company information in this directory is collected from the companies' own official websites and from "
        "public registers and sources available to everyone. We review it, but we do not guarantee that it is "
        "complete or accurate at all times. All company names, trademarks, and logos shown in this directory "
        "belong to their respective owners and are displayed solely to identify companies operating in the "
        "pharmaceutical industry. The presence of any company or logo on Pharmandi does not imply any partnership, "
        "endorsement, or approval by or of that company. If you represent a company and would like its information "
        "corrected or its logo removed, please contact us and we will update or remove it promptly.")

EXTRA_CSS = """
.pglegal{max-width:820px;margin:34px auto 60px;padding:0 22px}
.pglegal .card{background:#fff;border:1px solid var(--line);border-radius:18px;box-shadow:0 14px 40px rgba(33,34,99,.08);padding:34px 34px 30px}
.pglegal h1{font-size:1.5rem;line-height:1.35;margin:0 0 16px;letter-spacing:-.01em}
.pglegal p{color:var(--ink-2);font-size:1.02rem;line-height:1.95;margin:0}
footer.site a{color:#c9d3ea;text-decoration:underline;text-underline-offset:2px}
footer.site a:hover{color:#fff}
body{min-height:100vh;display:flex;flex-direction:column}
main.pglegal{flex:1 0 auto}
body.ar .pglegal h1,body.ar .pglegal p{font-family:'PlexAr','Manrope',system-ui,sans-serif}
body.en .pglegal h1,body.en .pglegal p{font-family:'Manrope','PlexAr',system-ui,sans-serif}
"""

FOOTER = """
<footer class="site"><div class="wrap">
  <div><b>Pharmandi</b><br/><small><span class="t-ar">كل ما تحتاجه صناعة الأدوية في مكان واحد.</span><span class="t-en">Everything the pharma industry needs, in one place.</span></small></div>
  <small><a class="foot-notice" href="disclaimer.html"><span class="t-ar">إخلاء المسؤولية</span><span class="t-en">Disclaimer</span></a></small>
</div></footer>
<script>
(function(){
  var b=document.body, btns=document.querySelectorAll('[data-lang]');
  function setLang(l){
    b.classList.toggle('ar', l==='ar'); b.classList.toggle('en', l==='en');
    document.documentElement.lang=l; document.documentElement.dir=(l==='ar'?'rtl':'ltr');
    btns.forEach(function(x){ x.classList.toggle('on', x.getAttribute('data-lang')===l); });
    document.title=(l==='ar')?'إخلاء المسؤولية — Pharmandi':'Disclaimer — Pharmandi';
  }
  btns.forEach(function(x){ x.addEventListener('click', function(){ setLang(x.getAttribute('data-lang')); try{localStorage.setItem('pm_lang', JSON.stringify(x.getAttribute('data-lang')));}catch(e){} }); });
  var start='ar';
  try{ var qm=location.search.match(/[?&]lang=(ar|en)/);
       if(qm) start=qm[1];
       else { var st=JSON.parse(localStorage.getItem('pm_lang')||'null'); if(st==='ar'||st==='en') start=st; }
  }catch(e){}
  setLang(start);
})();
</script>
"""

d = {"slug": "disclaimer"}
out = f"""<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>إخلاء المسؤولية — Pharmandi</title>
<link rel="canonical" href="https://pharmandi.com/disclaimer.html" />
<meta name="robots" content="index,follow" />
<link rel="alternate" hreflang="ar" href="https://pharmandi.com/disclaimer.html?lang=ar" />
<link rel="alternate" hreflang="en" href="https://pharmandi.com/disclaimer.html?lang=en" />
<style>{B.CSS}{EXTRA_CSS}</style>
</head>
<body class="ar">
{B.SPRITE}
{B.header(d)}
<div class="wrap"><div class="crumbs"><a href="/"><span class="t-ar">الرئيسية</span><span class="t-en">Home</span></a><span>/</span><a href="/#companies"><span class="t-ar">الشركات</span><span class="t-en">Companies</span></a><span>/</span><span class="t-ar">{AR_H}</span><span class="t-en">Disclaimer</span></div></div>
<main class="pglegal">
  <div class="card">
    <h1><span class="t-ar">{AR_H}</span><span class="t-en">{EN_H}</span></h1>
    <p><span class="t-ar" lang="ar">{AR_P}</span><span class="t-en" lang="en">{EN_P}</span></p>
  </div>
</main>
{FOOTER}
</body>
</html>
"""
(ROOT / "site" / "disclaimer.html").write_text(out, encoding="utf-8")
print("wrote site/disclaimer.html", len(out), "bytes")
