#!/usr/bin/env python3
"""Refresh the medicine data snapshots used by the site's "Medicine data" section.

Sources (all free, all official):
  EMA   - https://www.ema.europa.eu/en/documents/report/medicines-output-medicines-report_en.xlsx
          the download table of all centrally authorised medicines, refreshed by EMA overnight.
  WHO   - https://extranet.who.int/prequal/medicines/prequalified/finished-pharmaceutical-products/export?_format=csv
          the WHO prequalification list of finished pharmaceutical products.
  FDA   - https://api.fda.gov/drug/enforcement.json   (recalls, current year)
          https://api.fda.gov/drug/shortages.json      (drug shortages)

Writes site/data/*.json. Run from the repo root:  python3 scripts/refresh-medicine-data.py
Needs: python3 with openpyxl (pip install openpyxl). No other dependency, no API key.
Nothing here touches the live site; the build copies site/ into dist/.
"""
import csv, io, json, os, sys, urllib.request, datetime

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'site', 'data')
UA = {'User-Agent': 'Mozilla/5.0 (compatible; pharmandi-data-refresh/1.0)'}
TODAY = datetime.date.today().isoformat()


def get(url, timeout=120):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def write(name, obj):
    os.makedirs(OUT, exist_ok=True)
    p = os.path.join(OUT, name)
    with io.open(p, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
    print('%-26s %7d items  %8.0f KB' % (name, obj.get('count', 0), os.path.getsize(p) / 1024.0))


def clean(v, n=None):
    if v is None:
        return ''
    if isinstance(v, (datetime.datetime, datetime.date)):
        s = v.strftime('%Y-%m-%d')
    else:
        s = str(v).strip()
    s = ' '.join(s.split())
    return s[:n] if n else s


def d8(v):
    """Normalise an FDA date to YYYY-MM-DD (accepts YYYYMMDD and MM/DD/YYYY)."""
    s = clean(v, 20)
    if len(s) == 8 and s.isdigit():
        return s[:4] + '-' + s[4:6] + '-' + s[6:]
    if len(s) == 10 and s[2] == '/' and s[5] == '/':
        return s[6:10] + '-' + s[0:2] + '-' + s[3:5]
    return s

def refresh_ema():
    import openpyxl
    url = 'https://www.ema.europa.eu/en/documents/report/medicines-output-medicines-report_en.xlsx'
    raw = get(url)
    open('/tmp/ema-src.xlsx', 'wb').write(raw)
    wb = openpyxl.load_workbook('/tmp/ema-src.xlsx', read_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = list(ws.iter_rows(values_only=True))
    # rows 0-7 are the title block; row 8 is the header
    hdr_i = next(i for i, r in enumerate(rows[:15]) if r and clean(r[0]).lower() == 'category')
    items = []
    for r in rows[hdr_i + 1:]:
        if not r or not r[1]:
            continue
        items.append({
            'c': clean(r[0], 10),
            'n': clean(r[1], 120),
            'e': clean(r[2], 40),
            's': clean(r[3], 30),
            'i': clean(r[6], 120),
            'atc': clean(r[11], 20) or clean(r[12], 20),
            't': '; '.join(clean(r[8], 400).split(';')[:3]),
            'd': clean(r[31], 10) or clean(r[26], 10),
            'u': clean(r[38], 200),
            'gen': 1 if clean(r[22]).lower() == 'yes' else 0,
            'bio': 1 if clean(r[19]).lower() == 'yes' else 0,
            'orph': 1 if clean(r[23]).lower() == 'yes' else 0,
        })
    write('ema-medicines.json', {
        'source': 'European Medicines Agency (EMA)', 'sourceUrl': url, 'snapshot': TODAY,
        'note': 'Download table of centrally authorised medicines, human and veterinary.',
        'count': len(items), 'items': items})


def refresh_who():
    url = ('https://extranet.who.int/prequal/medicines/prequalified/'
           'finished-pharmaceutical-products/export?_format=csv&page=1')
    txt = get(url).decode('utf-8-sig', 'replace')
    rd = csv.DictReader(io.StringIO(txt))
    items = []
    for row in rd:
        ref = clean(row.get('WHO Reference Number'), 40)
        if not ref:
            continue
        items.append({
            'r': ref,
            'p': clean(row.get('INN, Dosage Form and Strength'), 160),
            'k': clean(row.get('Product Type'), 40),
            't': clean(row.get('Therapeutic Area'), 60),
            'a': clean(row.get('Applicant'), 120),
            'f': clean(row.get('Dosage Form'), 40),
            'b': clean(row.get('Basis of Listing'), 40),
            'd': clean(row.get('Date of Prequalification'), 20),
        })
    write('who-pq.json', {
        'source': 'World Health Organization (WHO) prequalification', 'sourceUrl': url, 'snapshot': TODAY,
        'note': 'WHO list of prequalified finished pharmaceutical products.',
        'count': len(items), 'items': items})


def refresh_fda():
    year = datetime.date.today().year
    rurl = ('https://api.fda.gov/drug/enforcement.json?search=report_date:[%d0101+TO+%d1231]&limit=1000'
            % (year, year))
    d = json.loads(get(rurl).decode('utf-8'))
    items = []
    for r in d.get('results', []):
        items.append({
            'f': clean(r.get('recalling_firm'), 120),
            'p': clean(r.get('product_description'), 200),
            'y': clean(r.get('reason_for_recall'), 200),
            'c': clean(r.get('classification'), 20),
            's': clean(r.get('status'), 20),
            'co': clean(r.get('country'), 40),
            'ci': clean(r.get('city'), 60),
            'st': clean(r.get('state'), 40),
            'd': d8(r.get('report_date')),
            'q': clean(r.get('product_quantity'), 60),
            'di': clean(r.get('distribution_pattern'), 120),
        })
    items.sort(key=lambda x: x['d'], reverse=True)
    write('fda-recalls.json', {
        'source': 'openFDA drug enforcement reports (US FDA recalls)', 'sourceUrl': rurl, 'snapshot': TODAY,
        'note': 'Recalls with a report date in %d.' % year,
        'count': len(items), 'items': items})

    surl = 'https://api.fda.gov/drug/shortages.json?limit=1000'
    res, skip = [], 0
    while True:
        page = json.loads(get(surl + '&skip=%d' % skip).decode('utf-8'))
        got = page.get('results', [])
        res.extend(got)
        skip += 1000
        if len(got) < 1000 or skip >= page.get('meta', {}).get('results', {}).get('total', 0):
            break
    sitems = []
    for r in res:
        sitems.append({
            'g': clean(r.get('generic_name'), 120),
            'co': clean(r.get('company_name'), 120),
            's': clean(r.get('status'), 40),
            'f': clean(r.get('dosage_form'), 40),
            't': clean(r.get('therapeutic_category'), 60).strip("[]'\""),
            'pr': clean(r.get('presentation'), 160),
            'd': d8(r.get('initial_posting_date')),
            'u': d8(r.get('update_date')),
            'r': clean(r.get('related_info'), 160),
        })
    write('fda-shortages.json', {
        'source': 'openFDA drug shortages', 'sourceUrl': surl, 'snapshot': TODAY,
        'note': 'Current FDA drug shortage entries.',
        'count': len(sitems), 'items': sitems})


def _get_browser(url, referer):
    """Fetch a file that rejects scripted user agents."""
    req = urllib.request.Request(url, headers={
        'User-Agent': ('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 '
                       '(KHTML, like Gecko) Chrome/120.0 Safari/537.36'),
        'Referer': referer, 'Accept': '*/*'})
    with urllib.request.urlopen(req, timeout=180) as r:
        return r.read()


def refresh_manufacturers():
    """FDA drug establishment registrations (each site carries its country) plus
    the WHO prequalified suppliers behind the two WHO product lists."""
    import re, zipfile
    url = 'https://www.accessdata.fda.gov/cder/drls_reg.zip'
    ref = ('https://www.fda.gov/drugs/drug-approvals-and-databases/'
           'drug-establishments-current-registration-site')
    raw = _get_browser(url, ref)
    z = zipfile.ZipFile(io.BytesIO(raw))
    name = [n for n in z.namelist() if n.lower().endswith('.txt')][0]
    lines = z.read(name).decode('utf-8', 'replace').splitlines()
    hdr = [h.strip() for h in lines[0].split('\t')]
    ix = dict((h, i) for i, h in enumerate(hdr))
    items, countries = [], set()
    for ln in lines[1:]:
        if not ln.strip():
            continue
        c = ln.split('\t')
        if len(c) < len(hdr):
            continue
        ops = clean(c[ix['OPERATIONS']], 120)
        if 'MANUFACTURE' not in ops.upper():
            continue
        firm = clean(c[ix['FIRM_NAME']], 120)
        if not firm:
            continue
        addr = clean(c[ix['ADDRESS']], 200)
        m = re.search(r'\(([A-Z]{3})\)\s*$', addr)
        country = ''
        if m:
            tail = addr.rsplit(',', 1)[-1]
            country = re.sub(r'\s*\([A-Z]{3}\)\s*$', '', tail).strip() or m.group(1)
            countries.add(country)
        items.append({
            'f': firm,
            'co': country,
            'o': ops,
            'e': d8(c[ix['EXPIRATION_DATE']]),
            'i': clean(c[ix['FEI_NUMBER']], 20),
        })
    items.sort(key=lambda x: (x['co'], x['f']))
    write('fda-establishments.json', {
        'source': 'US FDA drug establishment registrations (DRLS)', 'sourceUrl': url, 'snapshot': TODAY,
        'note': ('Registered drug manufacturing establishments. Registration is not a GMP '
                 'certificate; it means the site is registered with the FDA.'),
        'count': len(items), 'countries': len(countries), 'items': items})

    sup = {}
    for wurl, label in (
        ('https://extranet.who.int/prequal/medicines/prequalified/'
         'finished-pharmaceutical-products/export?_format=csv&page=1', 'FPP'),
        ('https://extranet.who.int/prequal/medicines/prequalified/'
         'active-pharmaceutical-ingredients/export?_format=csv', 'API')):
        txt = get(wurl).decode('utf-8-sig', 'replace')
        for row in csv.DictReader(io.StringIO(txt)):
            a = clean(row.get('Applicant'), 120)
            if not a:
                continue
            e = sup.setdefault(a.lower(), {'a': a, 'n': 0, 't': set(), 'k': set()})
            e['n'] += 1
            ta = clean(row.get('Therapeutic Area') or row.get('Therapeutic area'), 60)
            if ta:
                e['t'].add(ta)
            e['k'].add(label)
    sitems = [{'a': e['a'], 'n': e['n'], 't': ', '.join(sorted(e['t'])),
               'k': ', '.join(sorted(e['k']))} for e in sup.values()]
    sitems.sort(key=lambda x: (-x['n'], x['a']))
    write('who-suppliers.json', {
        'source': 'WHO prequalification (applicants on the prequalified product lists)',
        'sourceUrl': 'https://extranet.who.int/prequal/medicines/prequalified/finished-pharmaceutical-products',
        'snapshot': TODAY,
        'note': ('Companies holding WHO prequalified products. WHO does not publish a country '
                 'column in these two lists.'),
        'count': len(sitems), 'items': sitems})


if __name__ == '__main__':
    which = sys.argv[1:] or ['ema', 'who', 'fda', 'mfr']
    if 'ema' in which:
        refresh_ema()
    if 'mfr' in which:
        refresh_manufacturers()
    if 'who' in which:
        refresh_who()
    if 'fda' in which:
        refresh_fda()
    print('done', TODAY)
