export type Company = { name: string; en: string; country: string; countryEn: string; city: string; cityEn: string; email?: string; careers?: string; src?: string };

export const companies: Company[] = [
  // مصر
  { name: 'إيبيكو', en: 'EIPICO', country: 'مصر', countryEn: 'Egypt', city: 'العاشر من رمضان', cityEn: '10th of Ramadan City', email: 'eipico@eipico.com.eg', src: 'eipico.com.eg contact' },
  { name: 'أمون', en: 'Amoun Pharmaceutical', country: 'مصر', countryEn: 'Egypt', city: 'العبور', cityEn: 'Obour City', careers: 'https://www.amoun.com/careers/' },
  { name: 'فاركو', en: 'Pharco Pharmaceuticals', country: 'مصر', countryEn: 'Egypt', city: 'الإسكندرية (العامرية)', cityEn: 'Alexandria (Amreya)', email: 'HR@pharco-corp.com', src: 'pharco.com contact' },
  { name: 'إيفا فارما', en: 'Eva Pharma', country: 'مصر', countryEn: 'Egypt', city: 'العاشر من رمضان', cityEn: '10th of Ramadan City', careers: 'https://evapharma.com/careers' },
  { name: 'راميدا', en: 'Rameda', country: 'مصر', countryEn: 'Egypt', city: 'السادس من أكتوبر', cityEn: '6th of October City', email: 'info@rameda.com', src: 'rameda.com (footer)' },
  { name: 'سيديكو', en: 'SEDICO', country: 'مصر', countryEn: 'Egypt', city: 'السادس من أكتوبر', cityEn: '6th of October City', email: 'info@sedicopharma.com', src: 'sedicopharma.com contact' },
  { name: 'أدويا', en: 'Adwia Pharmaceuticals', country: 'مصر', countryEn: 'Egypt', city: 'القاهرة الجديدة', cityEn: 'New Cairo', email: 'adwia@adwia.com', src: 'adwia.com contact' },
  { name: 'ممفيس', en: 'Memphis Pharmaceuticals', country: 'مصر', countryEn: 'Egypt', city: 'القاهرة (الأميرية)', cityEn: 'Cairo (Amiriya)', email: 'memphis@memphis.com.eg', src: 'memphis.com.eg' },
  { name: 'سيد CID', en: 'CID (Chemical Industries Development)', country: 'مصر', countryEn: 'Egypt', city: 'الجيزة (أبو رواش)', cityEn: 'Giza (Abu Rawash)', email: 'ahmed.fayyad@cid-pharma.com', src: 'cid-pharma.com' },
  { name: 'جلوبال نابي', en: 'Global Napi Pharmaceuticals', country: 'مصر', countryEn: 'Egypt', city: 'السادس من أكتوبر', cityEn: '6th of October City', email: 'jobs@globalnapi.com', src: 'globalnapi.com contact' },
  { name: 'كيميفارم', en: 'Chemipharm', country: 'مصر', countryEn: 'Egypt', city: 'السادس من أكتوبر', cityEn: '6th of October City', email: 'info@chemipharm.com', src: 'chemipharm.net' },
  { name: 'ميباكو', en: 'Mepaco', country: 'مصر', countryEn: 'Egypt', city: 'القاهرة', cityEn: 'Cairo', email: 'mepaco@mepaco-pharma.net', src: 'mepaco-pharma.net contact' },
  { name: 'هيكما مصر', en: 'Hikma Pharmaceuticals Egypt', country: 'مصر', countryEn: 'Egypt', city: 'برج العرب، الإسكندرية', cityEn: 'Borg El Arab, Alexandria', careers: 'https://www.hikma.com/careers/roles-at-hikma/' },
  { name: 'بورج', en: 'Borg Pharmaceutical Industries', country: 'مصر', countryEn: 'Egypt', city: 'برج العرب، الإسكندرية', cityEn: 'Borg El Arab, Alexandria', careers: 'https://www.borg-pharma.com/career/' },
  // السعودية
  { name: 'سبيماكو', en: 'SPIMACO', country: 'السعودية', countryEn: 'Saudi Arabia', city: 'الرياض', cityEn: 'Riyadh', email: 'jobs@spimaco.sa', src: 'spimaco.com.sa contact' },
  { name: 'جمجوم فارما', en: 'Jamjoom Pharma', country: 'السعودية', countryEn: 'Saudi Arabia', city: 'جدة', cityEn: 'Jeddah', email: 'info@jamjoompharma.com', src: 'jamjoompharma.com careers' },
  { name: 'تبوك', en: 'Tabuk Pharmaceuticals', country: 'السعودية', countryEn: 'Saudi Arabia', city: 'تبوك', cityEn: 'Tabuk', email: 'info@tabukpharmaceuticals.com', src: 'tabukpharmaceuticals.com contacts' },
  { name: 'الرياض فارما', en: 'Riyadh Pharma', country: 'السعودية', countryEn: 'Saudi Arabia', city: 'الرياض', cityEn: 'Riyadh', email: 'Ask@riyadhpharma.com', src: 'riyadhpharma.com career' },
  { name: 'أجا فارما', en: 'AJA Pharma', country: 'السعودية', countryEn: 'Saudi Arabia', city: 'الرياض (المصنع: حائل)', cityEn: 'Riyadh (plant: Hail)', email: 'info@ajapharma.com', src: 'ajapharma.com contact' },
  { name: 'أفالون فارما', en: 'Avalon Pharma', country: 'السعودية', countryEn: 'Saudi Arabia', city: 'الرياض', cityEn: 'Riyadh', email: 'info@avalon.com.sa', src: 'avalonpharmaceutical.com contact' },
  { name: 'سدير فارما', en: 'Sudair Pharma', country: 'السعودية', countryEn: 'Saudi Arabia', city: 'مدينة سدير', cityEn: 'Sudair City', email: 'info@sudairpharma.com', src: 'sudairpharma.com' },
  { name: 'ساجا', en: 'Saja Pharmaceuticals', country: 'السعودية', countryEn: 'Saudi Arabia', city: 'الرياض', cityEn: 'Riyadh', careers: 'https://www.sajapharma.com/jobs/' },
  { name: 'بي إس آي', en: 'Pharmaceutical Solutions Industry (PSI)', country: 'السعودية', countryEn: 'Saudi Arabia', city: 'جدة', cityEn: 'Jeddah', careers: 'http://psiltd.com/career-form/' },
  // الإمارات
  { name: 'جلفار', en: 'Julphar (Gulf Pharmaceutical Industries)', country: 'الإمارات', countryEn: 'UAE', city: 'رأس الخيمة', cityEn: 'Ras Al Khaimah', careers: 'https://careers.julphar.net/' },
  { name: 'نيوفارما', en: 'Neopharma', country: 'الإمارات', countryEn: 'UAE', city: 'أبوظبي (مصفح)', cityEn: 'Abu Dhabi (Mussafah)', email: 'neopharma@neopharma.com', src: 'neopharma.com contact' },
  { name: 'جلوبال فارما', en: 'Globalpharma', country: 'الإمارات', countryEn: 'UAE', city: 'دبي', cityEn: 'Dubai', email: 'careers@globalpharma.ae', src: 'globalpharma.ae careers' },
  { name: 'ميدفارما', en: 'Medpharma', country: 'الإمارات', countryEn: 'UAE', city: 'الشارقة', cityEn: 'Sharjah', careers: 'https://www.medpharma.ae/join-our-team/' },
  // قطر
  { name: 'قطر فارما', en: 'Qatar Pharma', country: 'قطر', countryEn: 'Qatar', city: 'الدوحة', cityEn: 'Doha', email: 'info@qatarpharma.org', src: 'qatarpharma.org contact' },
  { name: 'كيو بي آي', en: 'Qatar Pharmaceutical Industries (QPI)', country: 'قطر', countryEn: 'Qatar', city: 'الدوحة', cityEn: 'Doha', email: 'info@qpi-qa.com', src: 'qpi-qa.com contact' },
  // إيطاليا
  { name: 'ميناريني', en: 'Menarini', country: 'إيطاليا', countryEn: 'Italy', city: 'فلورنسا', cityEn: 'Florence', careers: 'https://www.menarini.com/it-it/carriere.html' },
  { name: 'كيزي', en: 'Chiesi Farmaceutici', country: 'إيطاليا', countryEn: 'Italy', city: 'بارما', cityEn: 'Parma', careers: 'https://careers.chiesi.com/' },
  { name: 'ريكورداتي', en: 'Recordati', country: 'إيطاليا', countryEn: 'Italy', city: 'ميلانو', cityEn: 'Milan', careers: 'https://careers.recordati.com/' },
  { name: 'زامبون', en: 'Zambon', country: 'إيطاليا', countryEn: 'Italy', city: 'ميلانو', cityEn: 'Milan', careers: 'https://career.zambon.com/' },
  { name: 'أنجليني فارما', en: 'Angelini Pharma', country: 'إيطاليا', countryEn: 'Italy', city: 'روما', cityEn: 'Rome', careers: 'https://www.angelinipharma.com/careers/working-with-us/' },
  { name: 'ألفا سيجما', en: 'Alfasigma', country: 'إيطاليا', countryEn: 'Italy', city: 'بولونيا', cityEn: 'Bologna', careers: 'https://www.alfasigma.com/careers/' },
  { name: 'دومبيه', en: 'Dompé', country: 'إيطاليا', countryEn: 'Italy', city: 'ميلانو', cityEn: 'Milan', careers: 'https://www.dompe.com/it/careers/' },
  { name: 'إيتالفارماكو', en: 'Italfarmaco', country: 'إيطاليا', countryEn: 'Italy', city: 'ميلانو', cityEn: 'Milan', careers: 'https://www.italfarmaco.it/lavora-con-noi/' },
  { name: 'إبسا', en: 'IBSA', country: 'إيطاليا', countryEn: 'Italy', city: 'لودي', cityEn: 'Lodi', careers: 'https://www.ibsagroup.com/it/people-careers.html' },
  { name: 'كيدريون', en: 'Kedrion Biopharma', country: 'إيطاليا', countryEn: 'Italy', city: 'لوكا', cityEn: 'Lucca', careers: 'https://careers.kedrion.com/' },
];

export const companyCountries = ['مصر', 'السعودية', 'الإمارات', 'قطر', 'إيطاليا'];
