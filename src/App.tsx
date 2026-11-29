import React, { useEffect, useMemo, useState } from 'react';
import { Callout, Caption, TextField } from './components';
import { departments, Dept } from './data';
import { brands, Brand } from './brands';
import { companies, companyCountries } from './companies';
import { boards, roleFamilies, jobPosts } from './jobs';
import { apis, apiGroups, apiMakers, usdText, FX } from './apis';
import newsJson from './news.json';
type Lang = 'en' | 'ar';

type NewsItem = { titleAr: string; titleEn: string; link: string; source: string; sourceAr: string; date: string };
const news = newsJson as { generatedAt: string; items: NewsItem[] };
const newsTitle = (it: NewsItem, lang: Lang) => (lang === 'ar' ? it.titleAr || it.titleEn : it.titleEn || it.titleAr);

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

const FLAG_CODE: Record<string, string> = {
  'Egypt': 'eg', 'Saudi Arabia': 'sa', 'UAE': 'ae', 'Qatar': 'qa',
  'Jordan': 'jo', 'Oman': 'om', 'Kuwait': 'kw', 'Bahrain': 'bh',
  'Morocco': 'ma', 'Algeria': 'dz', 'Tunisia': 'tn', 'Turkey': 'tr',
  'Germany': 'de', 'Switzerland': 'ch', 'Italy': 'it', 'United States': 'us',
  'United Kingdom': 'gb', 'Japan': 'jp', 'Sweden': 'se', 'Canada': 'ca',
  'China': 'cn', 'Spain': 'es', 'Austria': 'at', 'Belgium': 'be',
  'Singapore': 'sg', 'Netherlands': 'nl', 'Luxembourg': 'lu', 'Ireland': 'ie',
  'France': 'fr', 'Finland': 'fi', 'India': 'in', 'South Korea': 'kr',
};

function Flag({ en, inline }: { en: string; inline?: boolean }) {
  const code = FLAG_CODE[en];
  if (!code) return null;
  return <img className={inline ? 'flag-inline' : 'flag-img'} src={`${import.meta.env.BASE_URL}flags/${code}.svg`} alt={en} loading="lazy" />;
}
const ctryKey = (en: string) => en.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const monogram = (name: string) => name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '\u2022';

const deptIcons: Record<string, string> = {
  production: '🏭',
  quality: '🔬',
  packaging: '📦',
  warehouse: '🏬',
  utilities: '💧',
  companies: '🏢',
  jobs: '💼',
  apis: '⚗️',
  news: '📰',
};

const strings = {
  en: {
    siteName: 'Pharmandi',
    navHome: 'Home',
    navCompanies: 'Companies',
    navJobs: 'Jobs',
    navApis: 'APIs',
    navNews: 'News',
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
    jobsTileName: 'Jobs',
    jobsTileBlurb: 'Pharma hiring in Egypt and the Gulf: live searches on the big job boards plus official company careers pages.',
    jobsFamilies: (n: string) => `${n} role families`,
    jobsCalloutTitle: 'How this section works',
    jobsCallout: 'Hand-picked openings with official apply links, each verified on the date shown. The live board searches and company careers pages below cover everything else.',
    roleFamiliesHeading: 'Browse by role family',
    careersHeading: 'Official careers pages',
    careersNote: 'Verified manually from each company\u2019s own website. If a page changes, send a note and it gets fixed.',
    boardsHeading: 'Live searches on the job boards',
    openingsHeading: 'Latest verified openings',
    openingVerified: 'Link verified',
    typicalTitles: 'Typical titles',
    apisTileName: 'Active ingredients (APIs)',
    apisTileBlurb: 'Raw material prices from public wholesale listings, with source and date, plus the big manufacturers.',
    apisCount: (n: string) => `${n} materials`,
    priceOnRequest: 'Price on request',
    priceDisclaimer: `Prices are public wholesale listings from Indian suppliers on IndiaMART, converted to US dollars at 1 USD = ${FX.inrPerUsd} INR (${FX.sourceEn}, ${FX.date}). Figures are approximate, per kg, indicative only and not a purchase offer; market prices move daily. The original rupee price and the check date appear on each material page. No verified public price means we show "price on request" instead of guessing.`,
    makersHeading: 'Major manufacturers (quote only)',
    listingLabel: 'Public listing',
    checkedLabel: 'Price checked',
    benchmarkLabel: 'Global trade benchmark',
    benchmarkNote: 'average of recorded import/export shipments, not a quote',
    egSupplierLabel: 'Egyptian supplier',
    sellersHeading: 'Sellers & suppliers',
    supplierFallback: 'Verified IndiaMART supplier',
    groupAll: 'All groups',
    noPriceCallout: 'No verified public wholesale price is published for this material. Request a quote from the major manufacturers below; a price appears here once a public source is found.',
    newsTileName: 'News',
    newsCount: (n: string) => `${n} headlines`,
    jobsCountriesHeading: 'Company careers pages by country',
    companiesInCountry: (n: string) => `${n} companies`,
    familyOpenings: 'Verified openings in this family',
    careersInCountry: 'Official careers and application pages of companies in this country.',
    companiesTileBlurb: 'Real manufacturers across 16 countries to send your CV to.',
    machines: (n: string) => `${n} machines`,
    companiesCount: (n: string) => `${n} companies`,
    open: 'Open',
    newsHeading: 'Latest industry news',
    newsNote: (d: string) => `Real headlines with links to their original sources, refreshed every time the site is updated. Last refresh: ${d}.`,
    back: 'All sections',
    searchDept: 'Search a brand, machine or country',
    brandsCount: (n: string) => `${n} brands`,
    machinesLabel: 'Machines in this directory',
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
    navJobs: 'التوظيف',
    navApis: 'المواد الفعالة',
    navNews: 'الأخبار',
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
    jobsTileName: 'التوظيف',
    jobsTileBlurb: 'وظائف الدواء في مصر والخليج: بحث حي على مواقع التوظيف الكبيرة + صفحات التوظيف الرسمية للشركات.',
    jobsFamilies: (n: string) => `${n} مجالات`,
    jobsCalloutTitle: 'إزاي يشتغل القسم ده',
    jobsCallout: 'وظايف مختارة بلينكات التقديم الرسمية، كل واحدة متأكدين منها في التاريخ المكتوب. وتحت هتلاقي بحث حي على مواقع التوظيف الكبيرة وصفحات التوظيف الرسمية للشركات.',
    roleFamiliesHeading: 'اختار مجال الوظيفة',
    careersHeading: 'صفحات التوظيف الرسمية للشركات',
    careersNote: 'موثقة يدويًا من الموقع الرسمي لكل شركة. لو صفحة اتغيرت، ابعت ملاحظة وتتصلح فورًا.',
    boardsHeading: 'بحث حي على مواقع التوظيف',
    openingsHeading: 'أحدث الوظايف الموثقة',
    openingVerified: 'اللينك اتأكد',
    typicalTitles: 'المسميات الشائعة',
    apisTileName: 'المواد الفعالة (APIs)',
    apisTileBlurb: 'أسعار الخامات من إعلانات بيع جملة منشورة، بالمصدر والتاريخ، إلى جانب كبار المصنعين.',
    apisCount: (n: string) => `${n} مادة`,
    priceOnRequest: 'السعر عند الطلب',
    priceDisclaimer: `الأسعار إعلانات بيع جملة منشورة لموردين هنود على IndiaMART، محوّلة إلى الدولار الأمريكي بسعر 1 دولار = ${FX.inrPerUsd} روبية (${FX.sourceAr}، ${FX.date}). الأرقام تقريبية للكيلو، استرشادية وليست عرض بيع، وتتغير مع السوق يوميًا. السعر الأصلي بالروبية وتاريخ المراجعة على صفحة كل مادة. وعند تعذر إيجاد سعر منشور موثق نظهر «السعر عند الطلب» بدل التخمين.`,
    makersHeading: 'كبار المصنعين (سعر عند الطلب)',
    listingLabel: 'إعلان منشور',
    checkedLabel: 'تاريخ مراجعة السعر',
    benchmarkLabel: 'متوسط التجارة العالمية',
    benchmarkNote: 'متوسط شحنات استيراد وتصدير موثقة، مش عرض سعر',
    egSupplierLabel: 'مورد مصري',
    sellersHeading: 'البائعون والموردون',
    supplierFallback: 'مورد موثق على IndiaMART',
    groupAll: 'كل المجموعات',
    noPriceCallout: 'لم نجد سعر جملة منشورًا موثقًا لهذه المادة. يمكن طلب عرض سعر من كبار المصنعين أدناه، وسيظهر السعر هنا عند توفر مصدر منشور.',
    newsTileName: 'الأخبار',
    newsCount: (n: string) => `${n} خبر`,
    jobsCountriesHeading: 'صفحات التوظيف الرسمية حسب الدولة',
    companiesInCountry: (n: string) => `${n} شركة`,
    familyOpenings: 'وظايف موثقة في المجال ده',
    careersInCountry: 'صفحات التوظيف والتقديم الرسمية للشركات في الدولة دي.',
    companiesTileBlurb: 'شركات تصنيع حقيقية في ١٦ دولة لتقدّم لها بسيرتك.',
    machines: (n: string) => `${n} معدة`,
    companiesCount: (n: string) => `${n} شركة`,
    open: 'افتح',
    newsHeading: 'آخر أخبار الصناعة',
    newsNote: (d: string) => `عناوين حقيقية بروابط مصادرها الأصلية، تتحدث مع كل تحديث للموقع. آخر تحديث: ${d}.`,
    back: 'كل الأقسام',
    searchDept: 'ابحث عن ماركة أو معدة أو دولة',
    brandsCount: (n: string) => `${n} ماركة`,
    machinesLabel: 'الماكينات في هذا القسم',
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

type Route = { page: 'home' } | { page: 'dept'; id: string; country?: string; brand?: string; q?: string } | { page: 'companies'; q?: string } | { page: 'jobs'; family?: string; countryKey?: string; q?: string } | { page: 'apis'; api?: string } | { page: 'news' };

function parseRoute(hash: string): Route {
  const m = hash.match(/^#\/dept\/([a-z]+)(?:\/([^/?]+))?(?:\/([^/?]+))?(?:\?q=(.*))?$/);
  if (m && departments.some((d) => d.id === m![1])) return { page: 'dept', id: m![1], country: m![2], brand: m![3], q: m![4] ? decodeURIComponent(m![4]) : undefined };
  const cm = hash.match(/^#\/companies(?:\?q=(.*))?$/);
  if (cm) return { page: 'companies', q: cm[1] ? decodeURIComponent(cm[1]) : undefined };
  const jm = hash.match(/^#\/jobs(?:\/(family|country)\/([a-z0-9-]+))?(?:\?q=(.*))?$/);
  if (jm) return { page: 'jobs', family: jm[1] === 'family' ? jm[2] : undefined, countryKey: jm[1] === 'country' ? jm[2] : undefined, q: jm[3] ? decodeURIComponent(jm[3]) : undefined };
  if (hash === '#/news') return { page: 'news' };
  const am = hash.match(/^#\/apis(?:\/([a-z-]+))?$/);
  if (am) return { page: 'apis', api: am[1] };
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
  // Repeat the items inside each half so one half is always much wider than the
  // viewport: translateX(-50%) then loops seamlessly with no gaps or jumps.
  const repeats = Math.max(1, Math.ceil(10 / news.items.length));
  const seq = Array.from({ length: repeats }, () => news.items).flat();
  const row = (key: string) => (
    <div className="tk-track" key={key} aria-hidden={key === 'b'}>
      {seq.map((it, i) => (
        <a key={i} className="tk-item" href={it.link} target="_blank" rel="noreferrer" tabIndex={key === 'b' ? -1 : 0}>
          <span className="tk-src">{lang === 'ar' ? it.sourceAr : it.source}</span>
          <span className="tk-title">{newsTitle(it, lang)}</span>
        </a>
      ))}
    </div>
  );
  const duration = seq.length * 14; // roughly constant scroll speed
  return (
    <div className="tk-bar">
      <span className="tk-label">{t.tickerLabel}</span>
      <div className="tk-viewport">
        <div className="tk-marquee" style={{ animationDuration: `${duration}s` }}>{row('a')}{row('b')}</div>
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
        <a className={`site-nav-link${route.page === 'apis' ? ' is-active' : ''}`} href="#/apis">{t.navApis}</a>
        <a className={`site-nav-link${route.page === 'jobs' ? ' is-active' : ''}`} href="#/jobs">{t.navJobs}</a>
        <a className={`site-nav-link${route.page === 'companies' ? ' is-active' : ''}`} href="#/companies">{t.navCompanies}</a>
        <a className={`site-nav-link${route.page === 'news' ? ' is-active' : ''}`} href="#/news">{t.navNews}</a>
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
  const [apiGroup, setApiGroup] = useState('all');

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
    const byBrand = new Map<string, { id: string; brand: Brand; machines: { ar: string; en: string }[] }>();
    for (const it of dept.items) {
      for (const id of it.brandIds) {
        const b = brands[id];
        if (!b) continue;
        if (!byBrand.has(id)) byBrand.set(id, { id, brand: b, machines: [] });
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
          <div className="home-layout">
            <aside className="home-side" aria-label={t.sectionsHeading}>
              <span className="home-side-title">{t.sectionsHeading}</span>
              {departments.map((d) => (
                <a key={d.id} className="side-row" href={`#/dept/${d.id}`}>
                  <span className="side-icon" aria-hidden="true">{deptIcons[d.id]}</span>
                  <span className="side-name">{lang === 'ar' ? d.nameAr : d.nameEn}</span>
                  <span className="side-count">{t.machines(num(d.items.length))}</span>
                  <span className="side-chev" aria-hidden="true">{lang === 'ar' ? '‹' : '›'}</span>
                </a>
              ))}
              <a className="side-row" href="#/jobs">
                <span className="side-icon" aria-hidden="true">{deptIcons.jobs}</span>
                <span className="side-name">{t.jobsTileName}</span>
                <span className="side-count">{t.jobsFamilies(num(roleFamilies.length))}</span>
                <span className="side-chev" aria-hidden="true">{lang === 'ar' ? '‹' : '›'}</span>
              </a>
              <a className="side-row" href="#/apis">
                <span className="side-icon" aria-hidden="true">{deptIcons.apis}</span>
                <span className="side-name">{t.apisTileName}</span>
                <span className="side-count">{t.apisCount(num(apis.length))}</span>
                <span className="side-chev" aria-hidden="true">{lang === 'ar' ? '‹' : '›'}</span>
              </a>
              <a className="side-row" href="#/companies">
                <span className="side-icon" aria-hidden="true">{deptIcons.companies}</span>
                <span className="side-name">{t.companiesTileName}</span>
                <span className="side-count">{t.companiesCount(num(companies.length))}</span>
                <span className="side-chev" aria-hidden="true">{lang === 'ar' ? '‹' : '›'}</span>
              </a>
              <a className="side-row" href="#/news">
                <span className="side-icon" aria-hidden="true">{deptIcons.news}</span>
                <span className="side-name">{t.newsTileName}</span>
                <span className="side-count">{t.newsCount(num(news.items.length))}</span>
                <span className="side-chev" aria-hidden="true">{lang === 'ar' ? '‹' : '›'}</span>
              </a>
            </aside>
            <div className="home-body">
              <section className="hero">
                <span className="hero-tag">{t.heroTag}</span>
                <h1 className="hero-title">{t.heroTitleA} <span className="hero-title-b">{t.heroTitleB}</span></h1>
                <p className="hero-intro">{t.intro}</p>
              </section>
              <Callout title={t.appCalloutTitle}>{t.appCallout}</Callout>
            </div>
          </div>
        )}

        {route.page === 'dept' && dept && (() => {
          const chev = lang === 'ar' ? '\u2039' : '\u203a';
          const backArrow = lang === 'ar' ? '\u2192' : '\u2190';
          const mIdx = route.country && /^m\d+$/.test(route.country) ? Number(route.country.slice(1)) : undefined;
          const machine = mIdx !== undefined ? dept.items[mIdx] : undefined;
          const bdet = machine && route.brand ? brands[route.brand] : undefined;
          if (machine && bdet) {
            const b = bdet;
            const machinesOfBrand = dept.items.filter((it) => it.brandIds.includes(route.brand!));
            return (
              <>
                <a className="back-link" href={`#/dept/${dept.id}/m${mIdx}`}>{backArrow} {lang === 'ar' ? machine.nameAr : machine.nameEn}</a>
                <header className="brand-head">
                  {b.logo
                    ? <span className="picker-tile logo-tile" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}${b.logo}`} alt="" /></span>
                    : <span className="picker-tile mono" aria-hidden="true">{monogram(b.name)}</span>}
                  <div>
                    <h1 className="dept-title">{b.name}</h1>
                    <p className="brand-sub"><Flag en={b.countryEn} inline />{lang === 'ar' ? b.country : b.countryEn}{b.city ? ` \u00b7 ${lang === 'ar' ? b.city : (b.cityEn ?? b.city)}` : ''}</p>
                  </div>
                </header>
                <h2 className="site-h2">{t.machinesLabel}</h2>
                <div className="picker">
                  {machinesOfBrand.map((m, i) => (
                    <div key={i} className="picker-row picker-row-static">
                      <span className="picker-name">{lang === 'ar' ? m.nameAr : m.nameEn}</span>
                    </div>
                  ))}
                </div>
                <h2 className="site-h2">{t.howToBuy}</h2>
                <div className="picker">
                  <div className="picker-row picker-row-static howbuy">
                    <a href={b.site} target="_blank" rel="noreferrer">{t.buyStepSite}</a>
                    {(b.email || b.contact) && (
                      <>
                        <span className="howbuy-sep" aria-hidden="true">{'\u2190'}</span>
                        {b.email
                          ? <a href={`mailto:${b.email}`} dir="ltr">{t.buyStepQuote}: {b.email}</a>
                          : <a href={b.contact} target="_blank" rel="noreferrer">{t.buyStepQuote}</a>}
                      </>
                    )}
                    {b.egAgent && (
                      <>
                        <span className="howbuy-sep" aria-hidden="true">{'\u2190'}</span>
                        <span className="howbuy-agent">{t.egAgent}{b.egAgent}</span>
                      </>
                    )}
                    {b.shop
                      ? (
                        <>
                          <span className="howbuy-sep" aria-hidden="true">{'\u2190'}</span>
                          <a className="howbuy-shop" href={b.shop} target="_blank" rel="noreferrer">{t.buyStepShop}</a>
                        </>
                      )
                      : <span className="howbuy-quote">{t.priceQuote}</span>}
                  </div>
                </div>
              </>
            );
          }
          if (machine) {
            const byCountry = new Map<string, { ar: string; en: string; rows: { id: string; b: Brand }[] }>();
            for (const id of machine.brandIds) {
              const b = brands[id];
              if (!b) continue;
              if (!byCountry.has(b.countryEn)) byCountry.set(b.countryEn, { ar: b.country, en: b.countryEn, rows: [] });
              byCountry.get(b.countryEn)!.rows.push({ id, b });
            }
            const groups = [...byCountry.values()].sort((x, y) => y.rows.length - x.rows.length || x.en.localeCompare(y.en));
            for (const g of groups) g.rows.sort((x, y) => x.b.name.localeCompare(y.b.name));
            return (
              <>
                <a className="back-link" href={`#/dept/${dept.id}`}>{backArrow} {lang === 'ar' ? dept.nameAr : dept.nameEn}</a>
                <header className="dept-head">
                  {machine.photo
                    ? <span className="mach-hero" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}${machine.photo}`} alt="" /></span>
                    : <span className="tile-icon" aria-hidden="true">{deptIcons[dept.id]}</span>}
                  <div>
                    <h1 className="dept-title">{lang === 'ar' ? machine.nameAr : machine.nameEn} <span className="phc-dept-count">{t.brandsCount(num(machine.brandIds.length))}</span></h1>
                    <p className="dept-blurb">{lang === 'ar' ? machine.detailAr : machine.detailEn}</p>
                    {machine.creditEn && <p className="mach-credit">{lang === 'ar' ? machine.creditAr : machine.creditEn}</p>}
                  </div>
                </header>
                {groups.map((g) => (
                  <section key={g.en}>
                    <h3 className="site-h3"><Flag en={g.en} inline /> {lang === 'ar' ? g.ar : g.en} <span className="phc-dept-count">{t.brandsCount(num(g.rows.length))}</span></h3>
                    <div className="picker">
                      {g.rows.map(({ id, b }) => (
                        <a key={id} className="picker-row" href={`#/dept/${dept.id}/m${mIdx}/${id}`}>
                          {b.logo
                            ? <span className="picker-tile logo-tile" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}${b.logo}`} alt="" loading="lazy" /></span>
                            : <span className="picker-tile mono" aria-hidden="true">{monogram(b.name)}</span>}
                          <span className="picker-name">{b.name}</span>
                          <span className="picker-sub">{lang === 'ar' ? (b.city ?? '') : (b.cityEn ?? b.city ?? '')}</span>
                          <span className="picker-chev" aria-hidden="true">{chev}</span>
                        </a>
                      ))}
                    </div>
                  </section>
                ))}
              </>
            );
          }
          const machines = dept.items.map((it, i) => ({ it, i })).filter(({ it }) => !q || norm(`${it.nameEn} ${it.nameAr} ${it.detailEn} ${it.detailAr} ${it.brandIds.map((x) => brands[x]?.name ?? '').join(' ')}`).includes(q));
          return (
            <>
              <a className="back-link" href="#/">{backArrow} {t.back}</a>
              <header className="dept-head">
                <span className="tile-icon" aria-hidden="true">{deptIcons[dept.id]}</span>
                <div>
                  <h1 className="dept-title">{lang === 'ar' ? dept.nameAr : dept.nameEn} <span className="phc-dept-count">{t.machines(num(dept.items.length))}</span></h1>
                  <p className="dept-blurb">{lang === 'ar' ? dept.blurbAr : dept.blurbEn}</p>
                </div>
              </header>
              <div className="phc-tools">
                <TextField label={t.searchDept} value={query} onChange={setQuery} />
              </div>
              {machines.length === 0 && <Callout title={t.noResults}>{t.noResultsEquip}</Callout>}
              <div className="picker">
                {machines.map(({ it, i }) => (
                  <a key={i} className="picker-row" href={`#/dept/${dept.id}/m${i}`}>
                    {it.photo
                      ? <span className="picker-tile mach-thumb" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}${it.photo}`} alt="" loading="lazy" /></span>
                      : <span className="picker-tile" aria-hidden="true">{'\u2699\ufe0f'}</span>}
                    <span className="picker-name">{lang === 'ar' ? it.nameAr : it.nameEn}</span>
                    <span className="picker-sub">{lang === 'ar' ? it.detailAr : it.detailEn}</span>
                    <span className="picker-count">{t.brandsCount(num(it.brandIds.length))}</span>
                    <span className="picker-chev" aria-hidden="true">{chev}</span>
                  </a>
                ))}
              </div>
            </>
          );
        })()}

        {route.page === 'jobs' && (() => {
          const chev = lang === 'ar' ? '‹' : '›';
          const backArrow = lang === 'ar' ? '→' : '←';
          const fam = route.family ? roleFamilies.find((f) => f.id === route.family) : undefined;
          const careersByCountry = companyCountries
            .map((c) => ({ ar: c, en: countryEn[c], rows: companies.filter((x) => x.country === c && x.careers) }))
            .filter((g) => g.en && g.rows.length > 0)
            .sort((a, b) => b.rows.length - a.rows.length || a.en.localeCompare(b.en));
          const openingRow = (j: (typeof jobPosts)[number]) => (
            <a key={j.id} className="picker-row" href={j.applyUrl} target="_blank" rel="noreferrer">
              <span className="picker-tile mono" aria-hidden="true">{monogram(j.companyEn)}</span>
              <span className="picker-name">{lang === 'ar' ? j.titleAr : j.titleEn}</span>
              <span className="picker-sub">{lang === 'ar' ? j.companyAr : j.companyEn}{' · '}{lang === 'ar' ? j.cityAr : j.cityEn}{' · '}{t.openingVerified} {j.verified}</span>
              <span className="picker-chev" aria-hidden="true">↗</span>
            </a>
          );
          if (fam) {
            const famJobs = jobPosts.filter((j) => j.family === fam.id);
            return (
              <>
                <a className="back-link" href="#/jobs">{backArrow} {t.jobsTileName}</a>
                <header className="dept-head">
                  <span className="tile-icon" aria-hidden="true">{fam.icon}</span>
                  <div>
                    <h1 className="dept-title">{lang === 'ar' ? fam.nameAr : fam.nameEn}</h1>
                    <p className="dept-blurb">{t.typicalTitles}: {lang === 'ar' ? fam.titlesAr : fam.titlesEn}</p>
                  </div>
                </header>
                {famJobs.length > 0 && (
                  <>
                    <h2 className="site-h2">{t.familyOpenings}</h2>
                    <div className="picker">{famJobs.map(openingRow)}</div>
                  </>
                )}
                <h2 className="site-h2">{t.boardsHeading}</h2>
                <div className="picker">
                  {boards.map((b) => (
                    <a key={b.id} className="picker-row" href={b.url(fam.qEn, fam.qAr, fam.slug)} target="_blank" rel="noreferrer">
                      <span className="picker-tile mono" aria-hidden="true">{monogram(b.name)}</span>
                      <span className="picker-name">{b.name}</span>
                      <span className="picker-sub">{lang === 'ar' ? b.noteAr : b.noteEn}</span>
                      <span className="picker-chev" aria-hidden="true">↗</span>
                    </a>
                  ))}
                </div>
              </>
            );
          }
          if (route.countryKey) {
            const grp = careersByCountry.find((g) => ctryKey(g.en) === route.countryKey);
            if (grp) {
              return (
                <>
                  <a className="back-link" href="#/jobs">{backArrow} {t.jobsTileName}</a>
                  <header className="dept-head">
                    <span className="picker-tile flag" aria-hidden="true"><Flag en={grp.en} /></span>
                    <div>
                      <h1 className="dept-title">{lang === 'ar' ? grp.ar : grp.en} <span className="phc-dept-count">{t.companiesInCountry(num(grp.rows.length))}</span></h1>
                      <p className="dept-blurb">{t.careersInCountry}</p>
                    </div>
                  </header>
                  <div className="picker">
                    {grp.rows.map((c) => (
                      <a key={c.en} className="picker-row" href={c.careers} target="_blank" rel="noreferrer">
                        <span className="picker-tile mono" aria-hidden="true">{monogram(c.en)}</span>
                        <span className="picker-name">{lang === 'ar' ? c.name : c.en}</span>
                        <span className="picker-sub">{lang === 'ar' ? c.city : c.cityEn}</span>
                        <span className="picker-chev" aria-hidden="true">↗</span>
                      </a>
                    ))}
                  </div>
                  <p className="news-note">{t.careersNote}</p>
                </>
              );
            }
          }
          return (
            <>
              <a className="back-link" href="#/">{backArrow} {t.back}</a>
              <header className="dept-head">
                <span className="tile-icon" aria-hidden="true">{deptIcons.jobs}</span>
                <div>
                  <h1 className="dept-title">{t.jobsTileName}</h1>
                  <p className="dept-blurb">{t.jobsTileBlurb}</p>
                </div>
              </header>
              <Callout title={t.jobsCalloutTitle}>{t.jobsCallout}</Callout>
              <h2 className="site-h2">{t.openingsHeading}</h2>
              <div className="picker">{jobPosts.map(openingRow)}</div>
              <h2 className="site-h2">{t.roleFamiliesHeading}</h2>
              <div className="picker">
                {roleFamilies.map((f) => (
                  <a key={f.id} className="picker-row" href={`#/jobs/family/${f.id}`}>
                    <span className="picker-tile" aria-hidden="true">{f.icon}</span>
                    <span className="picker-name">{lang === 'ar' ? f.nameAr : f.nameEn}</span>
                    <span className="picker-sub">{lang === 'ar' ? f.titlesAr.split('،')[0] : f.titlesEn.split(',')[0]}</span>
                    <span className="picker-chev" aria-hidden="true">{chev}</span>
                  </a>
                ))}
              </div>
              <h2 className="site-h2">{t.jobsCountriesHeading}</h2>
              <div className="picker">
                {careersByCountry.map((g) => (
                  <a key={g.en} className="picker-row" href={`#/jobs/country/${ctryKey(g.en)}`}>
                    <span className="picker-tile flag" aria-hidden="true"><Flag en={g.en} /></span>
                    <span className="picker-name">{lang === 'ar' ? g.ar : g.en}</span>
                    <span className="picker-count">{t.companiesInCountry(num(g.rows.length))}</span>
                    <span className="picker-chev" aria-hidden="true">{chev}</span>
                  </a>
                ))}
              </div>
            </>
          );
        })()}

        {route.page === 'news' && (() => {
          const backArrow = lang === 'ar' ? '→' : '←';
          return (
            <>
              <a className="back-link" href="#/">{backArrow} {t.back}</a>
              <header className="dept-head">
                <span className="tile-icon" aria-hidden="true">{deptIcons.news}</span>
                <div>
                  <h1 className="dept-title">{t.newsTileName} <span className="phc-dept-count">{t.newsCount(num(news.items.length))}</span></h1>
                  <p className="dept-blurb">{t.newsNote(newsDate)}</p>
                </div>
              </header>
              <div className="news-grid">
                {news.items.map((it, i) => (
                  <a key={i} className="news-card" href={it.link} target="_blank" rel="noreferrer">
                    <span className="news-src">{lang === 'ar' ? it.sourceAr : it.source}</span>
                    <span className="news-title">{newsTitle(it, lang)}</span>
                    <span className="news-date">{new Date(it.date).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short' })}</span>
                  </a>
                ))}
              </div>
            </>
          );
        })()}

        {route.page === 'apis' && (() => {
          const chev = lang === 'ar' ? '\u2039' : '\u203a';
          const backArrow = lang === 'ar' ? '\u2192' : '\u2190';
          const api = apis.find((x) => x.id === route.api);
          if (api) {
            const grp = apiGroups.find((g) => g.id === api.group);
            return (
              <>
                <a className="back-link" href="#/apis">{backArrow} {t.apisTileName}</a>
                <header className="dept-head">
                  {api.photo
                    ? <span className="mach-hero" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}${api.photo}`} alt="" /></span>
                    : <span className="tile-icon" aria-hidden="true">{grp?.icon}</span>}
                  <div>
                    <h1 className="dept-title">{lang === 'ar' ? api.nameAr : api.nameEn}</h1>
                    <p className="dept-blurb">CAS {api.cas} · {lang === 'ar' ? grp?.nameAr : grp?.nameEn}</p>
                    {api.creditEn && <p className="mach-credit">{lang === 'ar' ? api.creditAr : api.creditEn}</p>}
                  </div>
                </header>
                {!api.price && <Callout title={t.priceOnRequest}>{t.noPriceCallout}</Callout>}
                <h2 className="site-h2">{t.sellersHeading}</h2>
                <div className="picker">
                  {api.price && (
                    <a className="picker-row" href={api.price.url} target="_blank" rel="noreferrer">
                      <span className="picker-tile mono" aria-hidden="true">{monogram(api.price.seller ?? 'IndiaMART')}</span>
                      <span className="picker-name">{api.price.seller ?? t.supplierFallback}</span>
                      <span className="picker-sub"><strong className="api-price-inline" dir="ltr">{usdText(api.price.text)}</strong>{' '}<span className="api-inr" dir="ltr">({api.price.text})</span>{' · '}{lang === 'ar' ? api.price.sellerCityAr : api.price.sellerCity}{' · '}{t.checkedLabel} {api.price.accessed}</span>
                      <span className="picker-chev" aria-hidden="true">↗</span>
                    </a>
                  )}
                  {api.benchmark && (
                    <a className="picker-row" href={api.benchmark.url} target="_blank" rel="noreferrer">
                      <span className="picker-tile mono" aria-hidden="true">PO</span>
                      <span className="picker-name">{t.benchmarkLabel} · Pharmaoffer</span>
                      <span className="picker-sub"><strong className="api-price-inline" dir="ltr">≈ ${api.benchmark.usdKg}/kg</strong>{' · '}{lang === 'ar' ? api.benchmark.periodAr : api.benchmark.period}{' · '}{t.benchmarkNote}</span>
                      <span className="picker-chev" aria-hidden="true">↗</span>
                    </a>
                  )}
                  {api.egSupplier && (
                    <a className="picker-row" href={api.egSupplier.url} target="_blank" rel="noreferrer">
                      <span className="picker-tile mono" aria-hidden="true">{monogram(api.egSupplier.name)}</span>
                      <span className="picker-name">{api.egSupplier.name}</span>
                      <span className="picker-sub"><Flag en="Egypt" inline />{lang === 'ar' ? api.egSupplier.cityAr : api.egSupplier.city}{' · '}{t.egSupplierLabel}{' · '}{t.priceOnRequest}</span>
                      <span className="picker-chev" aria-hidden="true">↗</span>
                    </a>
                  )}
                  {apiMakers.map((m) => (
                    <a key={m.name} className="picker-row" href={m.site} target="_blank" rel="noreferrer">
                      <span className="picker-tile mono" aria-hidden="true">{monogram(m.name)}</span>
                      <span className="picker-name">{m.name}</span>
                      <span className="picker-sub"><Flag en={m.countryEn} inline />{lang === 'ar' ? m.country : m.countryEn}{' · '}{t.priceOnRequest}</span>
                      <span className="picker-chev" aria-hidden="true">↗</span>
                    </a>
                  ))}
                </div>
                <p className="news-note">{t.priceDisclaimer}</p>
              </>
            );
          }
          const filteredApis = apis.filter((x) => (apiGroup === 'all' || x.group === apiGroup) && (!q || norm(`${x.nameEn} ${x.nameAr} ${x.cas}`).includes(q)));
          return (
            <>
              <a className="back-link" href="#/">{backArrow} {t.back}</a>
              <header className="dept-head">
                <span className="tile-icon" aria-hidden="true">{deptIcons.apis}</span>
                <div>
                  <h1 className="dept-title">{t.apisTileName} <span className="phc-dept-count">{t.apisCount(num(apis.length))}</span></h1>
                  <p className="dept-blurb">{t.apisTileBlurb}</p>
                </div>
              </header>
              <Callout title={t.listingLabel}>{t.priceDisclaimer}</Callout>
              <div className="phc-tools">
                <TextField label={t.searchCompanies} value={query} onChange={setQuery} />
                <div className="phc-chips" role="tablist" aria-label={lang === 'ar' ? '\u0627\u0644\u0645\u062c\u0645\u0648\u0639\u0627\u062a' : 'Groups'}>
                  <button type="button" className={`phc-chip${apiGroup === 'all' ? ' is-selected' : ''}`} onClick={() => setApiGroup('all')}>{t.groupAll}</button>
                  {apiGroups.map((g) => (
                    <button key={g.id} type="button" className={`phc-chip${apiGroup === g.id ? ' is-selected' : ''}`} onClick={() => setApiGroup(g.id)}>
                      {g.icon} {lang === 'ar' ? g.nameAr : g.nameEn}
                    </button>
                  ))}
                </div>
              </div>
              {filteredApis.length === 0 && <Callout title={t.noResults}>{t.noResultsCompanies}</Callout>}
              <div className="api-grid">
                {filteredApis.map((x) => {
                  const g = apiGroups.find((gg) => gg.id === x.group);
                  return (
                    <a key={x.id} className="api-card" href={`#/apis/${x.id}`}>
                      <span className="api-card-icon" aria-hidden="true">{g?.icon}</span>
                      <strong className="api-card-name">{lang === 'ar' ? x.nameAr : x.nameEn}</strong>
                      <span className="api-card-cas" dir="ltr">CAS {x.cas}</span>
                      {x.price
                        ? <span className="api-card-price" dir="ltr">{usdText(x.price.text)}</span>
                        : <span className="api-card-price-req">{t.priceOnRequest}</span>}
                    </a>
                  );
                })}
              </div>
              <h2 className="site-h2">{t.makersHeading}</h2>
              <div className="picker">
                {apiMakers.map((m) => (
                  <a key={m.name} className="picker-row" href={m.site} target="_blank" rel="noreferrer">
                    <span className="picker-tile mono" aria-hidden="true">{monogram(m.name)}</span>
                    <span className="picker-name">{m.name}</span>
                    <span className="picker-sub"><Flag en={m.countryEn} inline />{lang === 'ar' ? m.country : m.countryEn}{' · '}{t.priceOnRequest}</span>
                    <span className="picker-chev" aria-hidden="true">↗</span>
                  </a>
                ))}
              </div>
            </>
          );
        })()}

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
                    <Flag en={countryEn[c]} inline />{lang === 'ar' ? c : countryEn[c]}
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
