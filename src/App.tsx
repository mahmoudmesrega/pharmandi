import React, { useEffect, useMemo, useState } from 'react';
import { Callout, Caption, TextField } from './components';
import { departments, Dept } from './data';
import { brands, Brand } from './brands';
import { companies, companyCountries } from './companies';
import newsJson from './news.json';
type Lang = 'en' | 'ar';

type NewsItem = { title: string; link: string; source: string; sourceAr: string; date: string };
const news = newsJson as { generatedAt: string; items: NewsItem[] };

const norm = (s: string) => s
  .toLowerCase()
  .replace(/[أإآٱ]/g, 'ا')
  .replace(/ة/g, 'ه')
  .replace(/ى/g, 'ي')
  .replace(/[ً-ْٰ]/g, '')
  .trim();

const countryEn: Record<string, string> = {
  'مصر': 'Egypt', 'السعودية': 'Saudi Arabia', 'الإمارات': 'UAE', 'قطر': 'Qatar', 'إيطاليا': 'Italy',
  'الأردن': 'Jordan', 'عُمان': 'Oman', 'الكويت': 'Kuwait', 'البحرين': 'Bahrain', 'المغرب': 'Morocco',
  'الجزائر': 'Algeria', 'تونس': 'Tunisia', 'تركيا': 'Turkey', 'ألمانيا': 'Germany', 'سويسرا': 'Switzerland', 'الهند': 'India',
};

const deptIcons: Record<string, string> = {
  production: '🏭',
  quality: '🔬',
  packaging: '📦',
  warehouse: '🏬',
  utilities: '💧',
  companies: '🏢',
};

const strings = {
  en: {
    siteName: 'Pharmandi',
    navHome: 'Home',
    navCompanies: 'Companies',
    tickerLabel: 'Industry news',
    heroTag: 'Bilingual directory · verified brands · updated regularly',
    heroTitleA: 'Pharmandi',
    heroTitleB: '',
    intro: 'Pharmandi is a directory of pharmaceutical plant equipment with verified global brands: for each machine, the leading brands with country of manufacture, official website and contact details, so you know who to buy from and who to call. Open a section below, or search inside it.',
    statDepts: 'sections',
    statMachines: 'machines',
    statBrands: 'verified brands',
    sectionsHeading: 'Browse the directory',
    companiesTileName: 'Pharma companies',
    companiesTileBlurb: 'Real manufacturers across 16 countries to send your CV to.',
    machines: (n: string) => `${n} machines`,
    companiesCount: (n: string) => `${n} companies`,
    open: 'Open',
    newsHeading: 'Latest industry news',
    newsNote: (d: string) => `Real headlines with links to their original sources, refreshed every time the site is updated. Last refresh: ${d}.`,
    back: 'All sections',
    searchDept: 'Search a brand, machine or country',
    brandsCount: (n: string) => `${n} brands`,
    searchCompanies: 'Search a company or city',
    all: 'All',
    allCountries: 'All countries',
    noResults: 'No results',
    noResultsEquip: 'No machine matches your search. Try another name or part of a brand name.',
    noResultsCompanies: 'No company matches your search.',
    officialSite: 'Official website',
    contactPage: 'Contact page',
    egAgent: 'Agent in Egypt: ',
    howToBuy: 'How to buy',
    buyStepSite: 'Official site',
    buyStepQuote: 'Request a quote',
    buyStepShop: 'Online shop (prices listed)',
    priceQuote: 'Prices: by quote',
    companiesCalloutTitle: 'Pharma manufacturers to send your CV to',
    companiesCallout: 'Real medicine manufacturers (not distributors) across 16 countries, from Egypt and the Gulf to Europe, Turkey and India. Emails and links shown are taken from each company\'s official website; where a company publishes no verified email, its official application or contact page is linked instead.',
    noEmail: 'No verified email on its website, apply through its official application page.',
    applyPage: 'Official application page',
    appCalloutTitle: 'Use it like an app on your phone',
    appCallout: 'Open this page in your phone browser, then from the share button choose "Add to Home Screen", and it will sit there like any app and open full screen.',
    closing: 'Pharmandi. Brand data verified from official websites and authoritative sources, compiled on November 28, 2026. Anything that could not be verified was left out rather than guessed. Send any correction or addition, or an agent you know, and the directory will be updated right away.',
  },
  ar: {
    siteName: 'فارماندي',
    navHome: 'الرئيسية',
    navCompanies: 'الشركات',
    tickerLabel: 'أخبار الصناعة',
    heroTag: 'دليل ثنائي اللغة · ماركات موثقة · يتحدث باستمرار',
    heroTitleA: 'فارماندي',
    heroTitleB: '',
    intro: 'فارماندي: دليل معدات أقسام مصنع الأدوية بماركاتها العالمية الموثقة، لكل معدة أشهر الماركات مع بلد التصنيع والموقع الرسمي وبيانات التواصل، لتعرف تشتري منين وتكلم مين. افتح القسم الذي تريده من الأسفل، أو ابحث داخله.',
    statDepts: 'أقسام',
    statMachines: 'معدة',
    statBrands: 'ماركة موثقة',
    sectionsHeading: 'تصفح أقسام الدليل',
    companiesTileName: 'شركات الأدوية',
    companiesTileBlurb: 'شركات تصنيع حقيقية في ١٦ دولة لتقدّم لها بسيرتك.',
    machines: (n: string) => `${n} معدة`,
    companiesCount: (n: string) => `${n} شركة`,
    open: 'افتح',
    newsHeading: 'آخر أخبار الصناعة',
    newsNote: (d: string) => `عناوين حقيقية بروابط مصادرها الأصلية، تتحدث مع كل تحديث للموقع. آخر تحديث: ${d}.`,
    back: 'كل الأقسام',
    searchDept: 'ابحث عن ماركة أو معدة أو دولة',
    brandsCount: (n: string) => `${n} ماركة`,
    searchCompanies: 'ابحث عن شركة أو مدينة',
    all: 'الكل',
    allCountries: 'كل الدول',
    noResults: 'لا نتائج',
    noResultsEquip: 'لا توجد معدة مطابقة لبحثك. جرّب اسمًا آخر أو جزءًا من اسم الماركة.',
    noResultsCompanies: 'لا توجد شركة مطابقة لبحثك.',
    officialSite: 'الموقع الرسمي',
    contactPage: 'صفحة التواصل',
    egAgent: 'الوكيل في مصر: ',
    howToBuy: 'كيف تشتري',
    buyStepSite: 'الموقع الرسمي',
    buyStepQuote: 'اطلب عرض سعر',
    buyStepShop: 'متجر إلكتروني (الأسعار معلنة)',
    priceQuote: 'السعر: بعرض سعر',
    companiesCalloutTitle: 'شركات أدوية تقدّم لها بسيرتك',
    companiesCallout: 'شركات تصنيع أدوية حقيقية (ليست موزعين) في ١٦ دولة، من مصر والخليج إلى أوروبا وتركيا والهند. البريد والروابط الظاهرة مأخوذة من الموقع الرسمي لكل شركة؛ ومن لم تنشر بريدًا موثقًا يظهر معها رابط صفحة التقديم أو التواصل الرسمية في موقعها.',
    noEmail: 'لا يوجد بريد موثق على موقعها، قدّم عبر صفحة التقديم الرسمية.',
    applyPage: 'صفحة التقديم الرسمية',
    appCalloutTitle: 'شغّله كتطبيق على موبايلك',
    appCallout: 'افتح هذه الصفحة في متصفح موبايلك، ثم من زر المشاركة اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen)، وستجدها أيقونة كأي تطبيق تفتح بملء الشاشة.',
    closing: 'فارماندي. بيانات الماركات موثقة من مواقعها الرسمية ومصادر موثوقة، وجُمعت في ٢٨ نوفمبر ٢٠٢٦. ما تعذّر توثيقه حُذف بدلًا من تخمينه. أرسل أي تعديل أو إضافة أو وكيلًا تعرفه وسأحدّث الدليل فورًا.',
  },
} as const;

type Route = { page: 'home' } | { page: 'dept'; id: string; q?: string } | { page: 'companies'; q?: string };

function parseRoute(hash: string): Route {
  const m = hash.match(/^#\/dept\/([a-z]+)(?:\?q=(.*))?$/);
  if (m && departments.some((d) => d.id === m![1])) return { page: 'dept', id: m![1], q: m![2] ? decodeURIComponent(m![2]) : undefined };
  const cm = hash.match(/^#\/companies(?:\?q=(.*))?$/);
  if (cm) return { page: 'companies', q: cm[1] ? decodeURIComponent(cm[1]) : undefined };
  return { page: 'home' };
}

function BrandCard({ id, lang }: { id: string; lang: Lang }) {
  const t = strings[lang];
  const b = brands[id];
  if (!b) return null;
  const country = lang === 'ar' ? b.country : b.countryEn;
  const city = lang === 'ar' ? b.city : b.cityEn;
  return (
    <div className="phc-brand">
      <div className="phc-brand-head">
        <strong>{b.name}</strong>
        <span className="phc-brand-country">{country}{city ? ` · ${city}` : ''}</span>
      </div>
      <div className="phc-brand-links">
        <a href={b.site} target="_blank" rel="noreferrer">{t.officialSite}</a>
        {b.email
          ? <a href={`mailto:${b.email}`} dir="ltr">{b.email}</a>
          : b.contact
            ? <a href={b.contact} target="_blank" rel="noreferrer">{t.contactPage}</a>
            : null}
      </div>
      {b.egAgent && <div className="phc-brand-agent">{t.egAgent}{b.egAgent}</div>}
    </div>
  );
}

function Ticker({ lang }: { lang: Lang }) {
  const t = strings[lang];
  if (news.items.length === 0) return null;
  const row = (key: string) => (
    <div className="tk-track" key={key} aria-hidden={key === 'b'}>
      {news.items.map((it, i) => (
        <a key={i} className="tk-item" href={it.link} target="_blank" rel="noreferrer" tabIndex={key === 'b' ? -1 : 0}>
          <span className="tk-src">{lang === 'ar' ? it.sourceAr : it.source}</span>
          <span className="tk-title">{it.title}</span>
        </a>
      ))}
    </div>
  );
  return (
    <div className="tk-bar">
      <span className="tk-label">{t.tickerLabel}</span>
      <div className="tk-viewport">
        <div className="tk-marquee">{row('a')}{row('b')}</div>
      </div>
    </div>
  );
}


function CategoryBar({ lang }: { lang: Lang }) {
  const t = strings[lang];
  const [open, setOpen] = useState<string | null>(null);
  const cats = [
    ...departments.map((d) => ({
      id: d.id,
      icon: deptIcons[d.id],
      name: lang === 'ar' ? d.nameAr : d.nameEn,
      href: `#/dept/${d.id}`,
      items: d.items.map((it) => ({
        label: lang === 'ar' ? it.nameAr : it.nameEn,
        sub: lang === 'ar' ? it.nameEn : it.nameAr,
        href: `#/dept/${d.id}?q=${encodeURIComponent(it.nameEn)}`,
      })),
    })),
    {
      id: 'companies',
      icon: deptIcons.companies,
      name: t.companiesTileName,
      href: '#/companies',
      items: companies.map((c) => ({
        label: lang === 'ar' ? c.name : c.en,
        sub: lang === 'ar' ? `${c.country} · ${c.city}` : `${c.countryEn} · ${c.cityEn}`,
        href: `#/companies?q=${encodeURIComponent(c.en)}`,
      })),
    },
  ];
  const current = cats.find((c) => c.id === open);
  return (
    <div className="catbar" onMouseLeave={() => setOpen(null)}>
      <div className="catbar-row" role="menubar">
        {cats.map((c) => (
          <div key={c.id} className={`catbar-item${open === c.id ? ' is-open' : ''}`} onMouseEnter={() => setOpen(c.id)}>
            <button
              type="button"
              className="catbar-btn"
              aria-expanded={open === c.id}
              onClick={() => {
                if (window.matchMedia('(hover: hover)').matches) {
                  window.location.hash = c.href;
                } else {
                  setOpen(open === c.id ? null : c.id);
                }
              }}
            >
              <span className="catbar-icon" aria-hidden="true">{c.icon}</span>
              <span className="catbar-name">{c.name}</span>
              <span className="catbar-caret" aria-hidden="true">▾</span>
            </button>
          </div>
        ))}
      </div>
      {current && (
        <div className="catpanel">
          <a className="catpanel-head" href={current.href}>
            {current.name} <span className="catpanel-open">{t.open} {lang === 'ar' ? '←' : '→'}</span>
          </a>
          <div className="catpanel-grid">
            {current.items.map((it, i) => (
              <a key={i} className="catpanel-link" href={it.href}>
                <span className="catpanel-label">{it.label}</span>
                <span className="catpanel-sub">{it.sub}</span>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Nav({ lang, route, onLang }: { lang: Lang; route: Route; onLang: (l: Lang) => void }) {
  const t = strings[lang];
  return (
    <nav className="site-nav">
      <a className="site-logo" href="#/" aria-label={t.navHome}>
        <span className="site-logo-mark">P</span>
        <span className="site-logo-name">{t.siteName}</span>
      </a>
      <div className="site-nav-links">
        {departments.slice(0, 2).map((d) => (
          <a key={d.id} className={`site-nav-link${route.page === 'dept' && route.id === d.id ? ' is-active' : ''}`} href={`#/dept/${d.id}`}>
            {lang === 'ar' ? d.nameAr : d.nameEn}
          </a>
        ))}
        <a className={`site-nav-link${route.page === 'companies' ? ' is-active' : ''}`} href="#/companies">{t.navCompanies}</a>
      </div>
      <div className="phc-lang">
        <button type="button" className={`phc-lang-btn${lang === 'en' ? ' is-selected' : ''}`} onClick={() => onLang('en')}>EN</button>
        <button type="button" className={`phc-lang-btn${lang === 'ar' ? ' is-selected' : ''}`} onClick={() => onLang('ar')}>عربي</button>
      </div>
    </nav>
  );
}

export function App() {
  const [lang, setLang] = useState<Lang>('en');
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  const [query, setQuery] = useState(() => { const r = parseRoute(window.location.hash); return ('q' in r && r.q) || ''; });
  const [country, setCountry] = useState('all');

  useEffect(() => {
    const onHash = () => {
      const r = parseRoute(window.location.hash);
      setRoute(r);
      setQuery(('q' in r && r.q) || '');
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = lang === 'ar' ? 'فارماندي | Pharmandi' : 'Pharmandi | فارماندي';
  }, [lang]);

  const t = strings[lang];
  const num = (n: number) => lang === 'ar' ? n.toLocaleString('ar-EG') : n.toLocaleString('en-US');
  const total = departments.reduce((sum, d) => sum + d.items.length, 0);
  const brandCount = Object.keys(brands).length;
  const q = norm(query);

  const dept: Dept | undefined = route.page === 'dept' ? departments.find((d) => d.id === route.id) : undefined;

  const deptGroups = useMemo(() => {
    if (!dept) return [];
    const byBrand = new Map<string, { brand: Brand; machines: { ar: string; en: string }[] }>();
    for (const it of dept.items) {
      for (const id of it.brandIds) {
        const b = brands[id];
        if (!b) continue;
        if (!byBrand.has(id)) byBrand.set(id, { brand: b, machines: [] });
        byBrand.get(id)!.machines.push({ ar: it.nameAr, en: it.nameEn });
      }
    }
    let rows = [...byBrand.values()];
    if (q) {
      rows = rows.filter((r) => norm(`${r.brand.name} ${r.brand.country} ${r.brand.countryEn} ${r.brand.city ?? ''} ${r.brand.cityEn ?? ''} ${r.machines.map((m) => `${m.ar} ${m.en}`).join(' ')}`).includes(q));
    }
    const byCountry = new Map<string, { ar: string; en: string; rows: typeof rows }>();
    for (const r of rows) {
      const key = r.brand.countryEn;
      if (!byCountry.has(key)) byCountry.set(key, { ar: r.brand.country, en: r.brand.countryEn, rows: [] });
      byCountry.get(key)!.rows.push(r);
    }
    const groups = [...byCountry.values()];
    groups.sort((a, b) => b.rows.length - a.rows.length || a.en.localeCompare(b.en));
    for (const g of groups) g.rows.sort((a, b) => a.brand.name.localeCompare(b.brand.name));
    return groups;
  }, [dept, q]);

  const deptBrandTotal = useMemo(() => deptGroups.reduce((sum, g) => sum + g.rows.length, 0), [deptGroups]);

  const visibleCompanies = useMemo(() => companies.filter((c) => {
    if (country !== 'all' && c.country !== country) return false;
    if (!q) return true;
    return norm(`${c.name} ${c.en} ${c.country} ${c.countryEn} ${c.city} ${c.cityEn} ${c.email ?? ''}`).includes(q);
  }), [country, q]);

  const newsDate = new Date(news.generatedAt).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="site" lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <Ticker lang={lang} />
      <Nav lang={lang} route={route} onLang={setLang} />

      <main className="site-main">
        {route.page === 'home' && (
          <>
            <section className="hero">
              <span className="hero-tag">{t.heroTag}</span>
              <h1 className="hero-title">{t.heroTitleA} <span className="hero-title-b">{t.heroTitleB}</span></h1>
              <p className="hero-intro">{t.intro}</p>
              <CategoryBar lang={lang} />
            </section>

            <h2 className="site-h2">{t.sectionsHeading}</h2>
            <div className="tile-grid">
              {departments.map((d) => (
                <a key={d.id} className={`tile tile-${d.id}`} href={`#/dept/${d.id}`}>
                  <span className="tile-icon" aria-hidden="true">{deptIcons[d.id]}</span>
                  <strong className="tile-name">{lang === 'ar' ? d.nameAr : d.nameEn}</strong>
                  <span className="tile-count">{t.machines(num(d.items.length))}</span>
                  <span className="tile-open">{t.open} {lang === 'ar' ? '←' : '→'}</span>
                </a>
              ))}
              <a className="tile tile-companies" href="#/companies">
                <span className="tile-icon" aria-hidden="true">{deptIcons.companies}</span>
                <strong className="tile-name">{t.companiesTileName}</strong>
                <span className="tile-count">{t.companiesCount(num(companies.length))}</span>
                <span className="tile-open">{t.open} {lang === 'ar' ? '←' : '→'}</span>
              </a>
            </div>

            <h2 className="site-h2">{t.newsHeading}</h2>
            <div className="news-grid">
              {news.items.slice(0, 6).map((it, i) => (
                <a key={i} className="news-card" href={it.link} target="_blank" rel="noreferrer">
                  <span className="news-src">{lang === 'ar' ? it.sourceAr : it.source}</span>
                  <span className="news-title">{it.title}</span>
                  <span className="news-date">{new Date(it.date).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short' })}</span>
                </a>
              ))}
            </div>
            <p className="news-note">{t.newsNote(newsDate)}</p>

            <Callout title={t.appCalloutTitle}>{t.appCallout}</Callout>
          </>
        )}

        {route.page === 'dept' && dept && (
          <>
            <a className="back-link" href="#/">{lang === 'ar' ? '→' : '←'} {t.back}</a>
            <header className="dept-head">
              <span className="tile-icon" aria-hidden="true">{deptIcons[dept.id]}</span>
              <div>
                <h1 className="dept-title">{lang === 'ar' ? dept.nameAr : dept.nameEn} <span className="phc-dept-count">{t.brandsCount(num(deptBrandTotal))}</span></h1>
              </div>
            </header>
            <div className="phc-tools">
              <TextField label={t.searchDept} value={query} onChange={setQuery} />
            </div>
            {deptGroups.length === 0 && <Callout title={t.noResults}>{t.noResultsEquip}</Callout>}
            {deptGroups.map((g) => (
              <section key={g.en} className="ctry">
                <h2 className="ctry-name">{lang === 'ar' ? g.ar : g.en} <span className="ctry-count">{t.brandsCount(num(g.rows.length))}</span></h2>
                <div className="ctry-rows">
                  {g.rows.map((r) => (
                    <div key={r.brand.name} className="ctry-row">
                      <div className="ctry-row-main">
                        <strong className="ctry-brand">{r.brand.name}</strong>
                        <span className="ctry-city">{lang === 'ar' ? r.brand.city : (r.brand.cityEn ?? r.brand.city)}</span>
                      </div>
                      <span className="ctry-machines">{r.machines.map((m) => lang === 'ar' ? m.ar : m.en).join(lang === 'ar' ? '، ' : ', ')}</span>
                      <div className="howbuy">
                        <span className="howbuy-title">{t.howToBuy}:</span>
                        <a href={r.brand.site} target="_blank" rel="noreferrer">{t.buyStepSite}</a>
                        {(r.brand.email || r.brand.contact) && (
                          <>
                            <span className="howbuy-sep" aria-hidden="true">{lang === 'ar' ? '←' : '→'}</span>
                            {r.brand.email
                              ? <a href={`mailto:${r.brand.email}`} dir="ltr">{t.buyStepQuote}: {r.brand.email}</a>
                              : <a href={r.brand.contact} target="_blank" rel="noreferrer">{t.buyStepQuote}</a>}
                          </>
                        )}
                        {r.brand.egAgent && (
                          <>
                            <span className="howbuy-sep" aria-hidden="true">{lang === 'ar' ? '←' : '→'}</span>
                            <span className="howbuy-agent">{t.egAgent}{r.brand.egAgent}</span>
                          </>
                        )}
                        {r.brand.shop
                          ? (
                            <>
                              <span className="howbuy-sep" aria-hidden="true">{lang === 'ar' ? '←' : '→'}</span>
                              <a className="howbuy-shop" href={r.brand.shop} target="_blank" rel="noreferrer">{t.buyStepShop}</a>
                            </>
                          )
                          : <span className="howbuy-quote">{t.priceQuote}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </>
        )}

        {route.page === 'companies' && (
          <>
            <a className="back-link" href="#/">← {t.back}</a>
            <header className="dept-head">
              <span className="tile-icon" aria-hidden="true">{deptIcons.companies}</span>
              <div>
                <h1 className="dept-title">{t.companiesTileName} <span className="phc-dept-count">{t.companiesCount(num(companies.length))}</span></h1>
                <p className="dept-blurb">{t.companiesTileBlurb}</p>
              </div>
            </header>
            <Callout title={t.companiesCalloutTitle}>{t.companiesCallout}</Callout>
            <div className="phc-tools">
              <TextField label={t.searchCompanies} value={query} onChange={setQuery} />
              <div className="phc-chips" role="tablist" aria-label={lang === 'ar' ? 'الدول' : 'Countries'}>
                <button type="button" className={`phc-chip${country === 'all' ? ' is-selected' : ''}`} onClick={() => setCountry('all')}>{t.allCountries}</button>
                {companyCountries.map((c) => (
                  <button key={c} type="button" className={`phc-chip${country === c ? ' is-selected' : ''}`} onClick={() => setCountry(c)}>
                    {lang === 'ar' ? c : countryEn[c]}
                  </button>
                ))}
              </div>
            </div>
            {visibleCompanies.length === 0 && <Callout title={t.noResults}>{t.noResultsCompanies}</Callout>}
            {visibleCompanies.map((c) => (
              <article key={c.en} className="phc-item">
                <h3 className="phc-item-name">
                  {lang === 'ar' ? c.name : c.en} <span className="phc-company-en">{lang === 'ar' ? c.en : c.name}</span>
                </h3>
                <p className="phc-item-detail">{lang === 'ar' ? `${c.country} · ${c.city}` : `${c.countryEn} · ${c.cityEn}`}</p>
                {c.site && (
                  <div className="phc-brand-links"><a href={c.site} target="_blank" rel="noreferrer">{t.officialSite}</a></div>
                )}
                {c.email
                  ? <div className="phc-brand-links"><a href={`mailto:${c.email}`} dir="ltr">{c.email}</a></div>
                  : (!c.contact && !c.careers) && <p className="phc-item-detail">{t.noEmail}</p>}
                {c.contact && (
                  <div className="phc-brand-links"><a href={c.contact} target="_blank" rel="noreferrer">{t.contactPage}</a></div>
                )}
                {c.careers && (
                  <div className="phc-brand-links"><a href={c.careers} target="_blank" rel="noreferrer">{t.applyPage}</a></div>
                )}
              </article>
            ))}
          </>
        )}
      </main>

      <footer className="site-footer">{t.closing}</footer>
    </div>
  );
}
