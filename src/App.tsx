import React, { useEffect, useMemo, useState } from 'react';
import { Callout, Caption, Closing, FileCard, Header, Photos, TextField } from './components';
import { departments } from './data';
import { brands } from './brands';
import { companies, companyCountries } from './companies';
import tabletPress from './photos/tablet-press.jpg';
import hplc from './photos/hplc.jpg';
import coldStore from './photos/cold-store.jpg';
import cip from './photos/cip.jpg';

const photos = { tabletPress, hplc, coldStore, cip } as const;

type Lang = 'en' | 'ar';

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

const strings = {
  en: {
    title: 'Pharma Industry Atlas',
    intro: 'Pharma Industry Atlas (PIA) is a directory of pharmaceutical plant equipment with verified global brands: for each machine, the leading brands with country of manufacture, official website and contact details, so you know who to buy from and who to call. Search by machine, brand or country, or open a department.',
    equipTab: 'Equipment',
    companiesTab: 'Companies',
    heroAlt: 'A rotary tablet press in operation',
    appCalloutTitle: 'Use it like an app on your phone',
    appCallout: 'Open this page in your phone browser, then from the share button choose "Add to Home Screen", and it will sit there like any app and open full screen.',
    searchEquip: 'Search a machine, brand or country',
    searchCompanies: 'Search a company or city',
    all: 'All',
    allCountries: 'All countries',
    machines: (n: string) => `${n} machines`,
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
    fact: (d: string, t: string, b: string) => `${d} departments · ${t} machines · ${b} verified brands`,
    closing: 'Pharma Industry Atlas (PIA). Brand data verified from official websites and authoritative sources, compiled on November 28, 2026. Anything that could not be verified was left out rather than guessed. Send any correction or addition, or an agent you know, and the directory will be updated right away.',
  },
  ar: {
    title: 'أطلس صناعة الأدوية',
    intro: 'أطلس صناعة الأدوية (PIA): دليل معدات أقسام مصنع الأدوية بماركاتها العالمية الموثقة، لكل معدة أشهر الماركات مع بلد التصنيع والموقع الرسمي وبيانات التواصل، لتعرف تشتري منين وتكلم مين. ابحث باسم المعدة أو الماركة، أو افتح القسم الذي تريده.',
    equipTab: 'المعدات',
    companiesTab: 'الشركات',
    heroAlt: 'مكبس أقراص دوار أثناء التشغيل',
    appCalloutTitle: 'شغّله كتطبيق على موبايلك',
    appCallout: 'افتح هذه الصفحة في متصفح موبايلك، ثم من زر المشاركة اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen)، وستجدها أيقونة كأي تطبيق تفتح بملء الشاشة.',
    searchEquip: 'ابحث عن معدة أو ماركة أو دولة',
    searchCompanies: 'ابحث عن شركة أو مدينة',
    all: 'الكل',
    allCountries: 'كل الدول',
    machines: (n: string) => `${n} معدة`,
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
    fact: (d: string, t: string, b: string) => `${d} أقسام · ${t} معدة · ${b} ماركة موثقة`,
    closing: 'أطلس صناعة الأدوية (PIA). بيانات الماركات موثقة من مواقعها الرسمية ومصادر موثوقة، وجُمعت في ٢٨ نوفمبر ٢٠٢٦. ما تعذّر توثيقه حُذف بدلًا من تخمينه. أرسل أي تعديل أو إضافة أو وكيلًا تعرفه وسأحدّث الدليل فورًا.',
  },
} as const;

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

export function App() {
  const [lang, setLang] = useState<Lang>('en');
  const [section, setSection] = useState<'equip' | 'companies'>('equip');
  const [query, setQuery] = useState('');
  const [deptId, setDeptId] = useState('all');
  const [country, setCountry] = useState('all');

  const t = strings[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = lang === 'ar' ? 'أطلس صناعة الأدوية (PIA)' : 'Pharma Industry Atlas (PIA)';
  }, [lang]);
  const num = (n: number) => lang === 'ar' ? n.toLocaleString('ar-EG') : n.toLocaleString('en-US');
  const total = departments.reduce((sum, d) => sum + d.items.length, 0);
  const brandCount = Object.keys(brands).length;
  const q = norm(query);

  const visible = useMemo(() => departments
    .filter((d) => q || deptId === 'all' || d.id === deptId)
    .map((d) => ({
      ...d,
      items: q
        ? d.items.filter((it) => {
            const brandText = it.brandIds
              .map((id) => brands[id])
              .filter(Boolean)
              .map((b) => `${b.name} ${b.country} ${b.countryEn} ${b.city ?? ''} ${b.cityEn ?? ''}`)
              .join(' ');
            return norm(`${it.nameAr} ${it.nameEn} ${it.detailAr} ${it.detailEn} ${brandText} ${d.nameAr} ${d.nameEn}`).includes(q);
          })
        : d.items,
    }))
    .filter((d) => d.items.length > 0), [deptId, q]);

  const visibleCompanies = useMemo(() => companies.filter((c) => {
    if (country !== 'all' && c.country !== country) return false;
    if (!q) return true;
    return norm(`${c.name} ${c.en} ${c.country} ${c.countryEn} ${c.city} ${c.cityEn} ${c.email ?? ''}`).includes(q);
  }), [country, q]);

  return (
    <FileCard lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <div className="phc-topbar">
        <span className="phc-mark">PIA</span>
        <div className="phc-lang">
          <button
            type="button"
            className={`phc-lang-btn${lang === 'en' ? ' is-selected' : ''}`}
            onClick={() => setLang('en')}
          >
            EN
          </button>
          <button
            type="button"
            className={`phc-lang-btn${lang === 'ar' ? ' is-selected' : ''}`}
            onClick={() => setLang('ar')}
          >
            عربي
          </button>
        </div>
      </div>

      <Header
        title={t.title}
        fact={t.fact(num(departments.length), num(total), num(brandCount))}
        factKnown
        intro={t.intro}
      />

      <div className="phc-sections" role="tablist" aria-label={lang === 'ar' ? 'أقسام الدليل' : 'Directory sections'}>
        <button
          type="button"
          className={`phc-section${section === 'equip' ? ' is-selected' : ''}`}
          onClick={() => setSection('equip')}
        >
          {t.equipTab}
        </button>
        <button
          type="button"
          className={`phc-section${section === 'companies' ? ' is-selected' : ''}`}
          onClick={() => setSection('companies')}
        >
          {t.companiesTab}
        </button>
      </div>

      {section === 'companies' ? (
        <>
          <Callout title={t.companiesCalloutTitle}>
            {t.companiesCallout}
          </Callout>
          <div className="phc-tools">
            <TextField
              label={t.searchCompanies}
              value={query}
              onChange={setQuery}
            />
            <div className="phc-chips" role="tablist" aria-label={lang === 'ar' ? 'الدول' : 'Countries'}>
              <button
                type="button"
                className={`phc-chip${country === 'all' ? ' is-selected' : ''}`}
                onClick={() => setCountry('all')}
              >
                {t.allCountries}
              </button>
              {companyCountries.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`phc-chip${country === c ? ' is-selected' : ''}`}
                  onClick={() => setCountry(c)}
                >
                  {lang === 'ar' ? c : countryEn[c]}
                </button>
              ))}
            </div>
          </div>
          {visibleCompanies.length === 0 && (
            <Callout title={t.noResults}>{t.noResultsCompanies}</Callout>
          )}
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
      ) : (
        <>
          <Photos
            label={lang === 'ar' ? 'معدات إنتاج الأدوية' : 'Pharmaceutical production equipment'}
            items={[{ src: tabletPress, alt: t.heroAlt }]}
          />
          <Caption>{lang === 'ar' ? departments[0].creditAr : departments[0].creditEn}.</Caption>

          <Callout title={t.appCalloutTitle}>
            {t.appCallout}
          </Callout>

          <div className="phc-tools">
            <TextField
              label={t.searchEquip}
              value={query}
              onChange={setQuery}
            />
            <div className="phc-chips" role="tablist" aria-label={lang === 'ar' ? 'الأقسام' : 'Departments'}>
              <button
                type="button"
                className={`phc-chip${deptId === 'all' ? ' is-selected' : ''}`}
                onClick={() => setDeptId('all')}
              >
                {t.all}
              </button>
              {departments.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={`phc-chip${deptId === d.id ? ' is-selected' : ''}`}
                  onClick={() => setDeptId(d.id)}
                >
                  {lang === 'ar' ? d.nameAr : d.nameEn}
                </button>
              ))}
            </div>
          </div>

          {visible.length === 0 && (
            <Callout title={t.noResults}>{t.noResultsEquip}</Callout>
          )}

          {visible.map((d) => (
            <section key={d.id} className="phc-dept">
              <h2 className="phc-dept-title">
                {lang === 'ar' ? d.nameAr : d.nameEn}{' '}
                <span className="phc-dept-count">{t.machines(num(d.items.length))}</span>
              </h2>
              <p className="phc-dept-blurb">{lang === 'ar' ? d.blurbAr : d.blurbEn}</p>
              {d.photo && d.photo !== 'tabletPress' && (
                <>
                  <Photos
                    label={lang === 'ar' ? d.nameAr : d.nameEn}
                    items={[{ src: photos[d.photo], alt: (lang === 'ar' ? d.creditAr : d.creditEn) ?? (lang === 'ar' ? d.nameAr : d.nameEn) }]}
                  />
                  <Caption>{lang === 'ar' ? d.creditAr : d.creditEn}.</Caption>
                </>
              )}
              {d.items.map((it) => (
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
            </section>
          ))}
        </>
      )}

      <Closing>{t.closing}</Closing>
    </FileCard>
  );
}
