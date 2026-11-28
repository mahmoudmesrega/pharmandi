export type Board = {
  id: string;
  name: string;
  noteAr: string;
  noteEn: string;
  url: (qEn: string, qAr: string, slug: string) => string;
};

export const boards: Board[] = [
  {
    id: 'wuzzuf',
    name: 'Wuzzuf',
    noteAr: 'أكبر موقع وظائف في مصر — بحث حي بآخر الوظائف',
    noteEn: 'Egypt’s biggest job board — live search with the latest postings',
    url: (qEn) => `https://wuzzuf.net/search/jobs/?q=${encodeURIComponent(qEn)}`,
  },
  {
    id: 'forasna',
    name: 'Forasna فرصنا',
    noteAr: 'قسم طب وصيدلة كامل بتحديث يومي',
    noteEn: 'A full medicine & pharmacy category, updated daily',
    url: () => 'https://forasna.com/a/%D9%88%D8%B8%D8%A7%D8%A6%D9%81-%D8%B7%D8%A8-%D9%88%D8%B5%D9%8A%D8%AF%D9%84%D8%A9-%D9%81%D9%8A-%D9%85%D8%B5%D8%B1',
  },
  {
    id: 'linkedin',
    name: 'LinkedIn Jobs',
    noteAr: 'وظائف الشركات الكبرى والمتعددة الجنسيات في مصر',
    noteEn: 'Big pharma and multinational postings in Egypt',
    url: (qEn) => `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(qEn)}&location=Egypt`,
  },
  {
    id: 'bayt',
    name: 'Bayt',
    noteAr: 'وظائف مصر والخليج',
    noteEn: 'Egypt and Gulf postings',
    url: (qEn) => `https://www.bayt.com/en/egypt/jobs/?q=${encodeURIComponent(qEn)}`,
  },
  {
    id: 'naukrigulf',
    name: 'Naukrigulf',
    noteAr: 'قوي في وظائف الخليج للصيادلة والكيميائيين',
    noteEn: 'Strong for Gulf roles for pharmacists and chemists',
    url: (_qEn, _qAr, slug) => `https://www.naukrigulf.com/${slug}-jobs-in-egypt`,
  },
];

export type RoleFamily = {
  id: string;
  icon: string;
  nameAr: string;
  nameEn: string;
  qEn: string;
  qAr: string;
  slug: string;
  titlesAr: string;
  titlesEn: string;
};

export const roleFamilies: RoleFamily[] = [
  {
    id: 'production', icon: '🏭', nameAr: 'الإنتاج', nameEn: 'Production',
    qEn: 'production pharmacist', qAr: 'إنتاج', slug: 'production-pharmacist',
    titlesAr: 'صيدلي إنتاج، مشغل ماكينات، مشرف خط، أخصائي تصنيع',
    titlesEn: 'Production pharmacist, machine operator, line supervisor, manufacturing associate',
  },
  {
    id: 'quality', icon: '🔬', nameAr: 'الجودة QC/QA', nameEn: 'Quality QC/QA',
    qEn: 'QC QA pharmaceutical', qAr: 'جودة', slug: 'qc-analyst',
    titlesAr: 'محلل QC، أخصائي QA، ميكروبيولوجي، مدير جودة',
    titlesEn: 'QC analyst, QA specialist, microbiologist, quality manager',
  },
  {
    id: 'regulatory', icon: '📋', nameAr: 'الشؤون التنظيمية', nameEn: 'Regulatory Affairs',
    qEn: 'regulatory affairs pharmaceutical', qAr: 'شؤون تنظيمية', slug: 'regulatory-affairs',
    titlesAr: 'أخصائي تسجيل، مسؤول ملفات هيئة الدواء',
    titlesEn: 'Registration specialist, regulatory associate, dossier officer',
  },
  {
    id: 'rd', icon: '🧪', nameAr: 'البحث والتطوير', nameEn: 'R&D',
    qEn: 'R&D formulation pharmaceutical', qAr: 'بحث وتطوير', slug: 'formulation-scientist',
    titlesAr: 'كيميائي تركيبات، باحث تطوير، أخصائي نقل تكنولوجيا',
    titlesEn: 'Formulation chemist, research scientist, tech transfer specialist',
  },
  {
    id: 'engineering', icon: '🔧', nameAr: 'الصيانة والهندسة', nameEn: 'Maintenance & Engineering',
    qEn: 'maintenance engineer pharmaceutical', qAr: 'صيانة', slug: 'maintenance-engineer',
    titlesAr: 'مهندس صيانة، فني معدات، مهندس كهرباء وميكانيكا',
    titlesEn: 'Maintenance engineer, equipment technician, electrical & mechanical engineer',
  },
  {
    id: 'sales', icon: '💼', nameAr: 'المبيعات والمندوبين', nameEn: 'Sales & Medical Reps',
    qEn: 'medical representative', qAr: 'مندوب مبيعات', slug: 'medical-representative',
    titlesAr: 'مندوب علمي، أخصائي منتج، مدير منطقة، مدير خط',
    titlesEn: 'Medical rep, product specialist, area manager, line manager',
  },
  {
    id: 'supply-chain', icon: '🚚', nameAr: 'سلاسل الإمداد والمخازن', nameEn: 'Supply Chain & Warehouse',
    qEn: 'supply chain pharmaceutical', qAr: 'سلاسل إمداد', slug: 'supply-chain',
    titlesAr: 'أخصائي تخطيط، أمين مخزن، مسؤول مشتريات',
    titlesEn: 'Planner, storekeeper, procurement officer',
  },
];

// Employer inquiries: no verified public contact address for the site yet.
// When Mahmoud supplies the address (email or WhatsApp), set it here and the
// "post a job" CTA becomes a live mailto/link automatically.
export const employerContact = '';

export const featuredSlots = [1, 2, 3];

export type JobPost = {
  id: string;
  family: string;
  titleEn: string;
  titleAr: string;
  companyEn: string;
  companyAr: string;
  cityEn: string;
  cityAr: string;
  applyUrl: string;
  verified: string;
};

export const jobPosts: JobPost[] = [
  {
    id: 'eva-prod-specialist', family: 'production',
    titleEn: 'Production Specialist', titleAr: 'أخصائي إنتاج',
    companyEn: 'Eva Pharma', companyAr: 'إيفا فارما',
    cityEn: 'Egypt', cityAr: 'مصر',
    applyUrl: 'https://apply.workable.com/eva-pharma/j/E57D4AFE61/', verified: '2026-11-28',
  },
  {
    id: 'eva-qc-specialist', family: 'quality',
    titleEn: 'Quality Control Specialist', titleAr: 'أخصائي كنترول QC',
    companyEn: 'Eva Pharma', companyAr: 'إيفا فارما',
    cityEn: 'Egypt', cityAr: 'مصر',
    applyUrl: 'https://apply.workable.com/j/61D746D893', verified: '2026-11-28',
  },
  {
    id: 'eva-qa-section-head', family: 'quality',
    titleEn: 'Vaccine Quality Assurance Section Head', titleAr: 'رئيس قسم ضمان الجودة للقاحات',
    companyEn: 'Eva Pharma', companyAr: 'إيفا فارما',
    cityEn: 'Egypt', cityAr: 'مصر',
    applyUrl: 'https://apply.workable.com/j/52349BAB04', verified: '2026-11-28',
  },
  {
    id: 'hikma-rd-pharmacist', family: 'rd',
    titleEn: 'Research & Development Pharmacist', titleAr: 'صيدلي بحث وتطوير',
    companyEn: 'Hikma Pharmaceuticals', companyAr: 'هيكما فارما',
    cityEn: 'Giza', cityAr: 'الجيزة',
    applyUrl: 'https://hikma12.jobs.hr.cloud.sap/job/Giza-Research-&-Development-Pharmacist-Giza/1439239933/', verified: '2026-11-28',
  },
  {
    id: 'hikma-medrep-chc', family: 'sales',
    titleEn: 'Medical Representative - CHC', titleAr: 'مندوب طبي CHC',
    companyEn: 'Hikma Pharmaceuticals', companyAr: 'هيكما فارما',
    cityEn: 'Giza', cityAr: 'الجيزة',
    applyUrl: 'https://hikma12.jobs.hr.cloud.sap/job/Giza-Medical-Representative-CHC/1461071133/', verified: '2026-11-28',
  },
];
