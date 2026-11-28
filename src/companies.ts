export type Company = { name: string; en: string; country: string; countryEn: string; city: string; cityEn: string; site?: string; contact?: string; email?: string; careers?: string; src?: string };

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
  { name: 'سيجما', en: 'Sigma Pharmaceutical Industries', country: 'مصر', countryEn: 'Egypt', city: 'السادس من أكتوبر', cityEn: '6th of October City', site: 'https://sigma-pharm.com/', contact: 'https://sigma-pharm.com/contact-us/', src: 'sigma-pharm.com contact-us (HQ First Industrial Zone, 6th October)' },
  { name: 'مينافارم', en: 'Minapharm Pharmaceuticals', country: 'مصر', countryEn: 'Egypt', city: 'القاهرة (مصر الجديدة) — المصنع: العاشر من رمضان', cityEn: 'Cairo (Heliopolis) — plant: 10th of Ramadan', site: 'https://www.minapharm.com/', careers: 'https://www.minapharm.com/Careers/career-opportunities', src: 'minapharm.com careers page' },
  { name: 'مارسيرل', en: 'Marcyrl Pharmaceutical Industries', country: 'مصر', countryEn: 'Egypt', city: 'العبور', cityEn: 'Obour City', site: 'https://marcyrl.com/', src: 'marcyrl.com official (under maintenance); city per Pharmacompass' },
  { name: 'دلتا فارما', en: 'Delta Pharma', country: 'مصر', countryEn: 'Egypt', city: 'العاشر من رمضان', cityEn: '10th of Ramadan City', site: 'https://deltapharma.eg/', careers: 'https://deltapharma.eg/join-us/', src: 'deltapharma.eg join-us' },
  { name: 'يوتوبيا', en: 'Utopia Pharmaceuticals', country: 'مصر', countryEn: 'Egypt', city: 'العاشر من رمضان', cityEn: '10th of Ramadan City', site: 'https://www.utopiapharma.com/', contact: 'https://www.utopiapharma.com/contact-us', src: 'utopiapharma.com contact-us (Plot 2, Industrial Zone A7)' },
  { name: 'أكتوبر فارما', en: 'October Pharma', country: 'مصر', countryEn: 'Egypt', city: 'السادس من أكتوبر', cityEn: '6th of October City', site: 'https://octoberpharma.com/', src: 'octoberpharma.com official (under construction)' },
  { name: 'النيل للأدوية', en: 'Nile Pharmaceuticals (Nile Pharma)', country: 'مصر', countryEn: 'Egypt', city: 'القاهرة (الأميرية)', cityEn: 'Cairo (Amiriya)', site: 'https://nilepharma.com.eg/', contact: 'https://nilepharma.com.eg/contact/', src: 'nilepharma.com.eg contact (5 El-Sawah Sq, Amiriya)' },
  { name: 'المصرية الدولية للأدوية (EIP)', en: 'EIP (Egyptian International Pharmaceuticals)', country: 'مصر', countryEn: 'Egypt', city: 'العاشر من رمضان', cityEn: '10th of Ramadan City', site: 'https://eipgp.com/', src: 'eipgp.com (Block 180, 3rd zone, 10th of Ramadan)' },
  { name: 'أبيكس فارما', en: 'Apex Pharma', country: 'مصر', countryEn: 'Egypt', city: 'القاهرة الجديدة', cityEn: 'New Cairo', site: 'https://apexpharmaeg.com/', careers: 'https://apexpharmaeg.com/talents-hub/', src: 'apexpharmaeg.com talents-hub' },
  { name: 'الشركة العربية للأدوية (أدكو)', en: 'ADCO (Arabian Drug Company)', country: 'مصر', countryEn: 'Egypt', city: 'القاهرة (الأميرية)', cityEn: 'Cairo (Amiriya)', site: 'https://www.adcopharma-eg.com/', src: 'adcopharma-eg.com; address 5 Al-Masanie St, Amiriya' },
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
  // الأردن
  { name: 'هيكما', en: 'Hikma Pharmaceuticals', country: 'الأردن', countryEn: 'Jordan', city: 'عمّان', cityEn: 'Amman', site: 'https://www.hikma.com', careers: 'https://www.hikma.com/careers/', src: 'hikma.com careers (200)' },
  { name: 'دار الدواء', en: 'Dar Al Dawa', country: 'الأردن', countryEn: 'Jordan', city: 'عمّان', cityEn: 'Amman', site: 'https://www.dadgroup.com', careers: 'https://www.dadgroup.com/careers/', src: 'dadgroup.com careers (200)' },
  { name: 'الجزيرة للصناعات الدوائية JPM', en: 'Jordanian Pharmaceutical Manufacturing (JPM)', country: 'الأردن', countryEn: 'Jordan', city: 'عمّان', cityEn: 'Amman', site: 'https://www.jpm.com.jo', contact: 'https://www.jpm.com.jo/en/contact-us', src: 'jpm.com.jo homepage' },
  { name: 'شركة عمّان للصناعات الدوائية', en: 'Amman Pharmaceutical Industries', country: 'الأردن', countryEn: 'Jordan', city: 'سحاب، عمّان', cityEn: 'Sahab, Amman', site: 'https://ammanpharma.com', email: 'BD@ammanpharma.com', careers: 'https://ammanpharma.com/en/careers', src: 'ammanpharma.com contact+careers' },
  { name: 'حياة للصناعات الدوائية', en: 'Hayat Pharmaceutical Industries', country: 'الأردن', countryEn: 'Jordan', city: 'عمّان', cityEn: 'Amman', site: 'https://www.hayat-pharma.com', src: 'hayat-pharma.com (address on page)' },
  // عُمان
  { name: 'إن بي آي', en: 'National Pharmaceutical Industries (NPI)', country: 'عُمان', countryEn: 'Oman', city: 'الرسيل الصناعية', cityEn: 'Rusayl Industrial Estate', site: 'https://npioman.om', email: 'info@npioman.om', src: 'npioman.om footer' },
  // الكويت
  { name: 'كسبيكو', en: 'Kuwait Saudi Pharmaceutical Industries (KSPICO)', country: 'الكويت', countryEn: 'Kuwait', city: 'صبحان الصناعية', cityEn: 'Subhan Industrial Area', site: 'https://www.kspico.com', src: 'kspico.com address' },
  // البحرين
  { name: 'البحرين فارما', en: 'Bahrain Pharma', country: 'البحرين', countryEn: 'Bahrain', city: 'الحد', cityEn: 'Hidd', site: 'https://www.bahrain-pharma.com', email: 'bd@bahrain-pharma.com', src: 'bahrain-pharma.com contact page' },
  // المغرب
  { name: 'كوبر فارما', en: 'Cooper Pharma', country: 'المغرب', countryEn: 'Morocco', city: 'الدار البيضاء', cityEn: 'Casablanca', site: 'https://www.cooperpharma.ma', email: 'contact@cooperpharma.ma', src: 'cooperpharma.ma contact' },
  { name: 'سوثيما', en: 'Sothema', country: 'المغرب', countryEn: 'Morocco', city: 'بوسكورة (الدار البيضاء)', cityEn: 'Bouskoura (Casablanca)', site: 'https://www.sothema.com', contact: 'https://www.sothema.com/contact/', src: 'sothema.com' },
  // الجزائر
  { name: 'فارماغريب', en: 'Pharmaghreb', country: 'الجزائر', countryEn: 'Algeria', city: 'حيدرة، الجزائر العاصمة', cityEn: 'Hydra, Algiers', site: 'https://pharmaghreb.dz', email: 'info@pharmaghreb.dz', src: 'pharmaghreb.dz contact' },
  // تونس
  { name: 'ميديس', en: 'Medis', country: 'تونس', countryEn: 'Tunisia', city: 'نابل', cityEn: 'Nabeul', site: 'https://www.medis.com.tn', email: 'contact@labomedis.com', src: 'medis.com.tn contact' },
  { name: 'ترياك', en: 'Teriak', country: 'تونس', countryEn: 'Tunisia', city: 'جبل الوسط (تونس)', cityEn: 'Jebel Ouest (Tunis)', site: 'https://www.teriak.com', email: 'teriak@teriak.com', src: 'teriak.com contact page' },
  { name: 'يونيميد', en: 'Unimed', country: 'تونس', countryEn: 'Tunisia', city: 'سوسة', cityEn: 'Sousse', site: 'https://www.unimed.com.tn', careers: 'https://www.unimed.com.tn/nous-rejoindre/', src: 'unimed.com.tn' },
  // تركيا
  { name: 'عبدي إبراهيم', en: 'Abdi İbrahim', country: 'تركيا', countryEn: 'Turkey', city: 'إسطنبول', cityEn: 'Istanbul', site: 'https://www.abdiibrahim.com.tr', careers: 'https://www.abdiibrahim.com.tr/en/career', src: 'abdiibrahim.com.tr career (200)' },
  { name: 'ديفا', en: 'Deva Holding', country: 'تركيا', countryEn: 'Turkey', city: 'إسطنبول', cityEn: 'Istanbul', site: 'https://www.deva.com.tr', contact: 'https://www.deva.com.tr/en/contact', src: 'deva.com.tr contact (200)' },
  { name: 'بيليم إيلاج', en: 'Bilim İlaç', country: 'تركيا', countryEn: 'Turkey', city: 'إسطنبول', cityEn: 'Istanbul', site: 'https://www.bilimilac.com.tr', careers: 'https://www.bilimilac.com.tr/en/careers', src: 'bilimilac.com.tr careers (200)' },
  // ألمانيا
  { name: 'ستادا', en: 'STADA', country: 'ألمانيا', countryEn: 'Germany', city: 'باد فيلبل', cityEn: 'Bad Vilbel', site: 'https://www.stada.com', careers: 'https://www.stada.com/career', src: 'stada.com/career (200)' },
  { name: 'باير', en: 'Bayer', country: 'ألمانيا', countryEn: 'Germany', city: 'ليفركوزن', cityEn: 'Leverkusen', site: 'https://www.bayer.com', careers: 'https://www.bayer.com/en/careers', src: 'bayer.com/en/careers (fetched)' },
  { name: 'بوهرنغر إنغلهايم', en: 'Boehringer Ingelheim', country: 'ألمانيا', countryEn: 'Germany', city: 'إنغلهايم', cityEn: 'Ingelheim', site: 'https://www.boehringer-ingelheim.com', careers: 'https://www.boehringer-ingelheim.com/careers', src: 'boehringer-ingelheim.com/careers (200)' },
  { name: 'ميرك', en: 'Merck KGaA', country: 'ألمانيا', countryEn: 'Germany', city: 'دارمشتات', cityEn: 'Darmstadt', site: 'https://www.merckgroup.com', careers: 'https://www.merckgroup.com/en/careers', src: 'merckgroup.com careers path exists (403 to bots only)' },
  // سويسرا
  { name: 'نوفارتس', en: 'Novartis', country: 'سويسرا', countryEn: 'Switzerland', city: 'بازل', cityEn: 'Basel', site: 'https://www.novartis.com', careers: 'https://www.novartis.com/careers', src: 'novartis.com/careers (200)' },
  { name: 'روش', en: 'Roche', country: 'سويسرا', countryEn: 'Switzerland', city: 'بازل', cityEn: 'Basel', site: 'https://www.roche.com', careers: 'https://www.roche.com/careers', src: 'roche.com/careers (200)' },
  // الهند
  { name: 'صن فارما', en: 'Sun Pharma', country: 'الهند', countryEn: 'India', city: 'مومباي', cityEn: 'Mumbai', site: 'https://sunpharma.com', careers: 'https://sunpharma.com/careers', src: 'sunpharma.com/careers (200)' },
  { name: 'سيبلا', en: 'Cipla', country: 'الهند', countryEn: 'India', city: 'مومباي', cityEn: 'Mumbai', site: 'https://www.cipla.com', careers: 'https://www.cipla.com/careers', src: 'cipla.com/careers (200)' },
  { name: 'دكتور ريديز', en: "Dr. Reddy's Laboratories", country: 'الهند', countryEn: 'India', city: 'حيدر أباد', cityEn: 'Hyderabad', site: 'https://www.drreddys.com', careers: 'https://careers.drreddys.com/', src: 'careers.drreddys.com exists (403 to bots only)' },
];

export const companyCountries = [...new Set(companies.map((c) => c.country))];
