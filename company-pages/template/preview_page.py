#!/usr/bin/env python3
"""Render every company page in the agreed preview layout, from the same records.

16 Dec 2026: the live pages were being rendered by a second, simpler template (co_page.py) while the
design the owner agreed was the one in build.py. This is the bridge: it takes the record files the build
step prepares and hands each one to build.page(), so there is one page layout and it is the agreed one.

A block with no sourced content is dropped whole, heading included, rather than left as an empty band.
Nothing is invented to fill a section.
"""
import argparse, json, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build as B

B.SITE = True   # a page on the site, not the preview harness: no preview banner


ROLE_AR = {
    'manufacturer': 'مُصنّع',
    'equipment brand': 'علامة معدات',
    'API supplier': 'مورّد مواد فعالة',
    'API manufacturer': 'مُصنّع مواد فعالة',
    'distributor / service provider': 'موزّع / مقدّم خدمات',
}


def _title_name_key(s):
    """One name, stripped of the words and marks that do not tell two names apart.

    18 Dec 2026, the audit's doubled titles: the page title was "{Arabic} — {English}", so a company
    whose Arabic name is its English name with the word شركة in front printed the same name twice -
    "شركة ACG — ACG". The comparison is on the letters and digits only, with the company words and a
    leading article dropped, so "شركة ACG" and "ACG" are one name, while "أجا فارما" and
    "AJA Pharma Industries Co. Ltd." are two and both belong in the title.
    """
    t = (s or '').lower()
    t = t.replace('شركة', ' ').replace('company', ' ').replace('co.', ' ').replace('ltd', ' ')
    t = re.sub(r'[^\w\u0600-\u06FF]+', '', t)
    return t


def _page_title(rec):
    """The one place a company page's title is built, so the pattern is fixed once, not 160 times."""
    ar = (rec.get('name_ar') or '').strip()
    en = (rec.get('name_en') or '').strip()
    # 26 Dec 2026, the owner's rule: a missing name is shown as the other language has it, never as a
    # Latin spelling we made up. The slug used to stand in for a missing English name here, which put
    # "ايه بي جي فارما — abg-pharma" in the tab: the slug is our URL key, not the company's name.
    if not ar:
        return f"{en or rec.get('slug') or ''} | Pharmandi"
    if not en or _title_name_key(ar) == _title_name_key(en):
        return f"{ar} | Pharmandi"
    return f"{ar} — {en} | Pharmandi"


def _page_titles(rec):
    """The tab title in each language, 31 Dec 2026.

    His rule is one language per page, and the tab is part of the page. The title used to be built once
    as "{Arabic} — {English} | Pharmandi" and served to both views, so the English view carried an
    Arabic name in the tab while the page under it was English. Each view now gets its own title, and
    build.page() swaps them with the rest of the language switch.
    """
    ar = (rec.get('name_ar') or '').strip()
    en = (rec.get('name_en') or '').strip()
    slug = (rec.get('slug') or '').strip()
    ar_title = f"{ar or en or slug} | Pharmandi"
    en_title = f"{en or ar or slug} | Pharmandi"
    return ar_title, en_title


def _two_names(rec):
    ar = (rec.get('name_ar') or '').strip()
    en = (rec.get('name_en') or '').strip()
    return bool(ar and en and ar != en)


def _initials(name):
    # 21 Dec 2026: the owner objected to Arabic letters standing in for initials (رو, را, دو) on cards
    # and page tiles. A company with a Latin name gets its Latin initials; a company with no Latin name
    # gets no letters at all, and the template draws a neutral company glyph instead. Nothing is
    # transliterated to manufacture initials.
    words = [w for w in re.split(r'\s+', (name or '').strip()) if re.match(r'[A-Za-z]', w or '')]
    return ''.join(w[0] for w in words[:2]).upper()


def _paras(v):
    if not v:
        return []
    if isinstance(v, str):
        return [v]
    out = []
    for x in v:
        if isinstance(x, str):
            out.append(x)
        elif isinstance(x, (list, tuple)):
            out.extend([y for y in x if isinstance(y, str)])
    return out


def _pairs(ar, en):
    ar, en = _paras(ar), _paras(en)
    n = max(len(ar), len(en))
    return [(ar[i] if i < len(ar) else (en[i] if i < len(en) else ''),
             en[i] if i < len(en) else (ar[i] if i < len(ar) else '')) for i in range(n)]


def _drop_empty(html):
    def keep(m):
        body = m.group(0)
        # measure what is under the heading, not the heading itself: a section that is only its title
        # is an empty band with a label on it
        inner = re.sub(r'<div class="sec-h">.*?</div>\s*(?=<div|</div>)', '', body, count=1, flags=re.S)
        text = re.sub(r'\s+', '', re.sub(r'<[^>]+>', '', inner))
        has_media = '<img' in body
        return body if (len(text) > 30 or has_media) else ''
    html = re.sub(r'<section class="blk">.*?</section>', keep, html, flags=re.S)
    html = re.sub(r'<div class="card aside-facts">\s*(<div class="mini">\s*</div>)?\s*</div>', '', html)
    return html


def record_to_page(rec):
    contact = rec.get('contact') or {}
    cap = rec.get('capability') or {}
    hero = rec.get('hero') or {}
    photos = rec.get('photos') or []

    facts = []
    for f in (rec.get('facts') or []):
        if not isinstance(f, dict):
            continue
        v = f.get('value')
        v = v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)
        if not v:
            continue
        facts.append(((f.get('label_ar') or f.get('label_en') or '', f.get('label_en') or ''), (v, v)))

    # 17 Dec 2026: the chips are every fact the record carries about where and what the company is -
    # country, city, founding year, sector, and each role it holds - the same set the live pages showed.
    chips = []
    # 17 Dec 2026: a record with no country_code used to get the Egypt flag, which put Egypt on two
    # Palestinian companies. A chip carries a flag only when the record names its own country code.
    cc = (rec.get('country_code') or '').lower()
    if rec.get('country_en') or rec.get('country_ar'):
        flag = ('<img src="/flags/%s.svg" alt="" />' % cc) if cc else ''
        chips.append(flag + B.T(rec.get('country_ar') or '', rec.get('country_en') or ''))
    if rec.get('city_en') or rec.get('city_ar'):
        chips.append(B.T(rec.get('city_ar') or '', rec.get('city_en') or ''))
    if rec.get('founded'):
        chips.append(B.T('تأسست ' + str(rec['founded']), 'Founded ' + str(rec['founded'])))
    if rec.get('sector_en') or rec.get('sector_ar'):
        chips.append(B.T(rec.get('sector_ar') or rec.get('sector_en'), rec.get('sector_en') or rec.get('sector_ar')))
    for role in (rec.get('roles') or []):
        chips.append('<span class="chip role">' + B.T(ROLE_AR.get(role, role), role) + '</span>')

    tags_ar = cap.get('tags_ar') or []
    tags_en = cap.get('tags_en') or []
    tags = [(tags_ar[i] if i < len(tags_ar) else tags_en[i], tags_en[i]) for i in range(len(tags_en))]

    caps = []
    for c in (cap.get('items') or []):
        if isinstance(c, dict):
            caps.append((c.get('title_ar') or c.get('title_en') or '', c.get('title_en') or '',
                         c.get('body_ar') or c.get('body_en') or '', c.get('body_en') or ''))

    products = []
    for p in (rec.get('products') or []):
        if isinstance(p, dict):
            products.append((p.get('name') or '', p.get('name') or '', p.get('desc_ar') or p.get('desc_en') or '',
                             p.get('desc_en') or '', p.get('img') or ''))

    gallery = []
    for p in photos:
        if isinstance(p, dict) and p.get('file'):
            gallery.append(('/' + p['file'].lstrip('/'), p.get('caption_ar') or '', p.get('caption_en') or ''))
        elif isinstance(p, str):
            gallery.append(('/' + p.lstrip('/'), '', ''))

    rows = []
    if contact.get('address_ar') or contact.get('address_en'):
        rows.append(('pin', 'المقر الرئيسي', 'Head office', contact.get('address_ar') or contact.get('address_en'),
                     contact.get('address_en') or contact.get('address_ar'), '', ''))
    for ph in (contact.get('phone') or []):
        v = ph.get('value') if isinstance(ph, dict) else ph
        if v:
            rows.append(('tel', 'تليفون', 'Phone', v, v, '', ''))
    for em in (contact.get('email') or []):
        v = em.get('value') if isinstance(em, dict) else em
        if v:
            rows.append(('mail', 'بريد إلكتروني', 'Email', v, v, '', ''))
    if contact.get('site'):
        rows.append(('web', 'الموقع الرسمي', 'Official website', contact['site'], contact['site'], '', ''))

    sources = []
    for s in (rec.get('sources') or []):
        if isinstance(s, dict) and s.get('url'):
            sources.append((s.get('label_ar') or s.get('label_en') or '', s.get('label_en') or '', s['url']))

    _t_ar, _t_en = _page_titles(rec)
    return dict(
        slug=rec['slug'],
        title=_t_ar,
        title_ar=_t_ar,
        title_en=_t_en,
        name_ar=rec.get('name_ar') or rec.get('name_en') or '',
        name_en_short=rec.get('name_en') or '',
        name_en_full=rec.get('legal_en') or rec.get('name_en') or '',
        # 17 Dec 2026: the line under the title is the name in the reader's other language - Latin on the
        # Arabic page, Arabic on the English page - the same rule the directory cards follow. It used to
        # carry the same-language name, so once a record had an Arabic name the Arabic page printed that
        # name twice. A record with only one name gets no second line: repeating the title is not
        # information, and the owner's rule is no copy that is not needed.
        name_line_ar=(rec.get('name_en') or '').strip() if _two_names(rec) else '',
        name_line_en=(rec.get('name_ar') or '').strip() if _two_names(rec) else '',
        vchip='', logo=rec.get('logo') or '', logo_dark=bool(rec.get('logo_dark')),
        initials=_initials(rec.get('name_en') or rec.get('name_ar') or ''),
        lead_ar=rec.get('one_line_ar') or rec.get('lead_ar') or '',
        lead_en=rec.get('one_line_en') or rec.get('lead_en') or '',
        chips=chips, site=contact.get('site') or '',
        hero_img=hero.get('src') or '', hero_cap_ar=hero.get('caption_ar') or '', hero_cap_en=hero.get('caption_en') or '',
        facts=facts, about=_pairs(rec.get('about_ar'), rec.get('about_en')), mini=[],
        cap_title_ar=cap.get('title_ar') or '', cap_title_en=cap.get('title_en') or '',
        caps=caps, tags=tags,
        prod_title_ar=('المنتجات والمجالات العلاجية' if (rec.get('products_text') or rec.get('products_text_ar') or products) else ''),
        prod_title_en=('Products and therapeutic areas' if (rec.get('products_text') or rec.get('products_text_ar') or products) else ''),
        prod_sub_ar=('من موقع الشركة' if (rec.get('products_text') or rec.get('products_text_ar')) else ''),
        prod_sub_en=("From the company's own site" if (rec.get('products_text') or rec.get('products_text_ar')) else ''),
        prod_text_ar=rec.get('products_text_ar') or rec.get('products_text') or '',
        prod_text_en=rec.get('products_text') or rec.get('products_text_ar') or '',
        products=products, gallery=gallery, contact=rows,
        sources=sources,
        email_domain_hint=contact.get('domain_hint') or 'name@company.com',
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--records', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--prefix', default='')
    ap.add_argument('--site', action='store_true')
    ap.add_argument('--report', required=True)
    a = ap.parse_args()

    os.makedirs(a.out, exist_ok=True)
    # 17 Dec 2026: the header carries the site's search field, so the page ships the index it searches:
    # every company page on the site, built from the same records. Nothing here is invented.
    idx = []
    for f in sorted(os.listdir(a.records)):
        if not f.endswith('.json'):
            continue
        r = json.load(open(os.path.join(a.records, f), encoding='utf-8'))
        idx.append({'s': r['slug'], 'a': r.get('name_ar') or r.get('name_en') or '',
                    'e': r.get('name_en') or ''})
    B.CO_INDEX = json.dumps(idx, ensure_ascii=False)
    report = []
    for f in sorted(os.listdir(a.records)):
        if not f.endswith('.json'):
            continue
        rec = json.load(open(os.path.join(a.records, f), encoding='utf-8'))
        d = record_to_page(rec)
        html = _drop_empty(B.page(d))
        # the harness points at ./assets/…, which only exists beside the previews
        html = (html.replace('assets/flags/', '/flags/')
                    .replace('assets/mark-gear-p-navy.png', '/mark-gear-p-navy.png')
                    .replace('assets/mark-gear-p-66.png', '/mark-gear-p-66.png'))
        # the claim link carries the language the reader is in, set by the page's own script
        html = html.replace('href="/?lang=ar#claim-%s"' % d['slug'],
                            'href="/#claim-%s" data-claim-link="%s"' % (d['slug'], d['slug']))
        blocks = html.count('class="blk"')
        open(os.path.join(a.out, d['slug'] + '.html'), 'w', encoding='utf-8').write(html)
        report.append({'slug': d['slug'], 'blocks': blocks})
    json.dump(report, open(a.report, 'w', encoding='utf-8'))


if __name__ == '__main__':
    main()
