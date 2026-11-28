import React, { useEffect, useMemo, useState } from 'react';
import { Callout, Caption, Photos, TextField } from './components';
import { departments, Dept } from './data';
import { brands } from './brands';
import { companies, companyCountries } from './companies';
import newsJson from './news.json';
import tabletPress from './photos/tablet-press.jpg';
import hplc from './photos/hplc.jpg';
import coldStore from './photos/cold-store.jpg';
import cip from './photos/cip.jpg';

const photos = { tabletPress, hplc, coldStore, cip } as const;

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
    companiesTileBlurb: 'Real manufacturers in Egypt, Italy, Saudi Arabia, the UAE and Qatar to send your CV to.',
    machines: (n: string) => `${n} machines`,
    companiesCount: (n: string) => `${n} companies`,
    open: 'Open',
    newsHeading: 'Latest industry news',
    newsNote: (d: string) => `Real headlines with links to their original sources, refreshed every time the site is updated. Last refresh: ${d}.`,
    back: 'All sections',
    searchDept: 'Search this section: machine, brand or country',
    searchCompanies: 'Search a company or city',
    all: 'All',
    allCountries: 'All countries',
    noResults: 'No results',
    noResultsEquip: 'No machine matches your search. Try another name or part of a brand name.',
    noResultsCompanies: 'No company matches your search.',
    officialSite: 'Official website',
    contactPage: 'Contact page',
    egAgent: 'Agent in Egypt: ',
    companiesCalloutTitle: 'Pharma manufacturers to send your CV to',
    companiesCallout: 'Real medicine manufacturers (not distributors) in Egypt, Italy, Saudi Arabia, the UAE and Qatar. Emails shown are taken from each company\'s official website; where a company publishes no verified email, its official application page is linked instead.',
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
    companiesTileBlurb: 'شركات تصنيع حقيقية في مصر وإيطاليا والسعودية والإمارات وقطر لتقدّم لها بسيرتك.',
    machines: (n: string) => `${n} معدة`,
    companiesCount: (n: string) => `${n} شركة`,
    open: 'افتح',
    newsHeading: 'آخر أخبار الصناعة',
    newsNote: (d: string) => `عناوين حقيقية بروابط مصادرها الأصلية، تتحدث مع كل تحديث للموقع. آخر تحديث: ${d}.`,
    back: 'كل الأقسام',
    searchDept: 'ابحث داخل القسم: معدة أو ماركة أو دولة',
    searchCompanies: 'ابحث عن شركة أو مدينة',
    all: 'الكل',
    allCountries: 'كل الدول',
    noResults: 'لا نتائج',
    noResultsEquip: 'لا توجد معدة مطابقة لبحثك. جرّب اسمًا آخر أو جزءًا من اسم الماركة.',
    noResultsCompanies: 'لا توجد شركة مطابقة لبحثك.',
    officialSite: 'الموقع الرسمي',
    contactPage: 'صفحة التواصل',
    egAgent: 'الوكيل في مصر: ',
    companiesCalloutTitle: 'شركات أدوية تقدّم لها بسيرتك',
    companiesCallout: 'شركات تصنيع أدوية حقيقية (ليست موزعين) في مصر وإيطاليا والسعودية والإمارات وقطر. البريد الظاهر مأخوذ من الموقع الرسمي لكل شركة؛ ومن لم تنشر بريدًا موثقًا يظهر معها رابط صفحة التقديم الرسمية في موقعها.',
    noEmail: 'لا يوجد بريد موثق على موقعها، قدّم عبر صفحة التقديم الرسمية.',
    applyPage: 'صفحة التقديم الرسمية',
    appCalloutTitle: 'شغّله كتطبيق على موبايلك',
    appCallout: 'افتح هذه الصفحة في متصفح موبايلك، ثم من زر المشاركة اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen)، وستجدها أيقونة كأي تطبيق تفتح بملء الشاشة.',
    closing: 'فارماندي. بيانات الماركات موثقة من مواقعها الرسمية ومصادر موثوقة، وجُمعت في ٢٨ نوفمبر ٢٠٢٦. ما تعذّر توثيقه حُذف بدلًا من تخمينه. أرسل أي تعديل أو إضافة أو وكيلًا تعرفه وسأحدّث الدليل فورًا.',
  },
} as const;

type Route = { page: 'home' } | { page: 'dept'; id: string } | { page: 'companies' };

function parseRoute(hash: string): Route {
  const m = hash.match(/^#\/dept\/([a-z]+)/);
  if (m && departments.some((d) => d.id === m![1])) return { page: 'dept', id: m![1] };
  if (hash.startsWith('#/companies')) return { page: 'companies' };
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
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState('all');

  useEffect(() => {
    const onHash = () => { setRoute(parseRoute(window.location.hash)); setQuery(''); window.scrollTo(0, 0); };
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

  const deptItems = useMemo(() => {
    if (!dept) return [];
    if (!q) return dept.items;
    return dept.items.filter((it) => {
      const brandText = it.brandIds
        .map((id) => brands[id])
        .filter(Boolean)
        .map((b) => `${b.name} ${b.country} ${b.countryEn} ${b.city ?? ''} ${b.cityEn ?? ''}`)
        .join(' ');
      return norm(`${it.nameAr} ${it.nameEn} ${it.detailAr} ${it.detailEn} ${brandText} ${dept.nameAr} ${dept.nameEn}`).includes(q);
    });
  }, [dept, q]);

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
              <div className="hero-stats">
                <div className="hero-stat"><strong>{num(departments.length)}</strong><span>{t.statDepts}</span></div>
                <div className="hero-stat"><strong>{num(total)}</strong><span>{t.statMachines}</span></div>
                <div className="hero-stat"><strong>{num(brandCount)}</strong><span>{t.statBrands}</span></div>
                <div className="hero-stat"><strong>{num(companies.length)}</strong><span>{t.companiesCount(num(companies.length)).replace(/^[^\s]*\s/, '')}</span></div>
              </div>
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
            <a className="back-link" href="#/">← {t.back}</a>
            <header className="dept-head">
              <span className="tile-icon" aria-hidden="true">{deptIcons[dept.id]}</span>
              <div>
                <h1 className="dept-title">{lang === 'ar' ? dept.nameAr : dept.nameEn} <span className="phc-dept-count">{t.machines(num(dept.items.length))}</span></h1>
                <p className="dept-blurb">{lang === 'ar' ? dept.blurbAr : dept.blurbEn}</p>
              </div>
            </header>
            {dept.photo && (
              <>
                <Photos
                  label={lang === 'ar' ? dept.nameAr : dept.nameEn}
                  items={[{ src: photos[dept.photo], alt: (lang === 'ar' ? dept.creditAr : dept.creditEn) ?? (lang === 'ar' ? dept.nameAr : dept.nameEn) }]}
                />
                <Caption>{lang === 'ar' ? dept.creditAr : dept.creditEn}.</Caption>
              </>
            )}
            <div className="phc-tools">
              <TextField label={t.searchDept} value={query} onChange={setQuery} />
            </div>
            {deptItems.length === 0 && <Callout title={t.noResults}>{t.noResultsEquip}</Callout>}
            {deptItems.map((it) => (
              <article key={it.nameEn} className="phc-item">
                <h3 className="phc-item-name">
                  {lang === 'ar' ? it.nameAr : it.nameEn}{' '}
                  <span className="phc-company-en">{lang === 'ar' ? it.nameEn : it.nameAr}</span>
                </h3>
                <p className="phc-item-detail">{lang === 'ar' ? it.detailAr : it.detailEn}</p>
                <div className="phc-brands">
                  {it.brandIds.map((id) => <BrandCard key={id} id={id} lang={lang} />)}
                </div>
              </article>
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
                {c.email
                  ? <div className="phc-brand-links"><a href={`mailto:${c.email}`} dir="ltr">{c.email}</a></div>
                  : <p className="phc-item-detail">{t.noEmail}</p>}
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
