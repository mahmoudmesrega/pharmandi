export type ApiPrice = {
  text: string; // e.g. '₹ 240/kg'
  seller?: string; // verified seller name from the listing page
  sellerCity: string;
  sellerCityAr: string;
  url: string; // exact verified listing
  accessed: string; // ISO date
};

export type ApiBenchmark = {
  usdKg: number; // global average $/kg from recorded import/export shipments
  period: string; // human label, e.g. '12 mo to Aug 2026'
  periodAr: string;
  url: string;
};

export type ApiEgSupplier = {
  name: string;
  city: string;
  cityAr: string;
  url: string; // verified supplier page for this material
};

export type Api = {
  id: string;
  nameEn: string;
  nameAr: string;
  cas: string;
  group: string;
  price?: ApiPrice; // absent = price on request
  benchmark?: ApiBenchmark; // global trade-data benchmark (pharmaoffer)
  egSupplier?: ApiEgSupplier; // verified Egyptian supplier, price on request
  photo?: string; // bundled real substance photo
  creditEn?: string;
  creditAr?: string;
};

export type ApiGroup = { id: string; nameEn: string; nameAr: string; icon: string };

export const apiGroups: ApiGroup[] = [
  { id: 'analgesics', nameEn: 'Analgesics & NSAIDs', nameAr: 'مسكنات ومضادات التهاب', icon: '💊' },
  { id: 'antibiotics', nameEn: 'Antibiotics', nameAr: 'مضادات حيوية', icon: '🧫' },
  { id: 'antidiabetic', nameEn: 'Antidiabetics', nameAr: 'أدوية السكري', icon: '🩸' },
  { id: 'gastro', nameEn: 'Gastrointestinal', nameAr: 'الجهاز الهضمي', icon: '🩺' },
  { id: 'cardio', nameEn: 'Cardiovascular', nameAr: 'القلب والضغط', icon: '❤️' },
  { id: 'antihistamine', nameEn: 'Antihistamines', nameAr: 'مضادات الحساسية', icon: '🤧' },
];

const D = '2026-11-28';

// USD conversion of published INR listing prices. Rate verified 2026-11-28.
export const FX = { inrPerUsd: 92.98, sourceEn: 'HDFC Sky market report', sourceAr: 'تقرير HDFC Sky', date: '2026-11-28' };

export function usdText(inrText: string): string {
  const n = Number(inrText.replace(/[^0-9.]/g, ''));
  if (!n) return '';
  const usd = n / FX.inrPerUsd;
  const r = usd >= 10 ? Math.round(usd) : Math.round(usd * 10) / 10;
  return `≈ $${r}/kg`;
}

export const apis: Api[] = [
  {
    id: 'paracetamol', nameEn: 'Paracetamol (Acetaminophen)', nameAr: 'باراسيتامول', cas: '103-90-2', group: 'analgesics',
    photo: 'apis/paracetamol.jpg', creditEn: "Paracetamol crystals under polarized light. Photo by SlavaOsin, CC BY 4.0, via Wikimedia Commons", creditAr: "بلورات باراسيتامول تحت ضوء مستقطب. تصوير SlavaOsin، CC BY 4.0، عبر Wikimedia Commons",
    benchmark: { usdKg: 5.42, period: '12 mo to Aug 2026', periodAr: '١٢ شهر حتى أغسطس ٢٠٢٦', url: 'https://pharmaoffer.com/api-excipient-supplier/transactions/paracetamol' },
    egSupplier: { name: 'PERAMERA', city: 'Alexandria, Egypt', cityAr: 'إسكندرية، مصر', url: 'https://www.peramera.com/products/apis/paracetamol-dc/' },
    price: { text: '₹ 240/kg', seller: 'Star Bio Pharma', sellerCity: 'Bengaluru, India', sellerCityAr: 'بنغالور، الهند', url: 'https://www.indiamart.com/proddetail/paracetamol-api-powder-2855278177148.html', accessed: D },
  },
  {
    id: 'ibuprofen', nameEn: 'Ibuprofen', nameAr: 'إيبوبروفين', cas: '15687-27-1', group: 'analgesics',
    photo: 'apis/ibuprofen.jpg', creditEn: "Crystalline ibuprofen powder. Photo by Mjolk1, CC0, via Wikimedia Commons", creditAr: "مسحوق إيبوبروفين متبلور. تصوير Mjolk1، CC0، عبر Wikimedia Commons",
    benchmark: { usdKg: 12.7, period: '12 mo to Jun 2026', periodAr: '١٢ شهر حتى يونيو ٢٠٢٦', url: 'https://pharmaoffer.com/api-excipient-supplier/transactions/ibuprofen' },
    price: { text: '₹ 600/kg', seller: 'Deepen Drugs Pvt Ltd', sellerCity: 'Ahmedabad, India', sellerCityAr: 'أحمد أباد، الهند', url: 'https://www.indiamart.com/proddetail/ibuprofen-ip-bp-2851916266488.html', accessed: D },
  },
  {
    id: 'diclofenac', nameEn: 'Diclofenac Sodium', nameAr: 'ديكلوفيناك صوديوم', cas: '15307-79-6', group: 'analgesics',
    benchmark: { usdKg: 25.54, period: '12 mo to Jun 2026', periodAr: '١٢ شهر حتى يونيو ٢٠٢٦', url: 'https://pharmaoffer.com/api-excipient-supplier/transactions/diclofenac' },
    price: { text: '₹ 560/kg', seller: 'Elision Pharma', sellerCity: 'Vadodara, India', sellerCityAr: 'فادودارا، الهند', url: 'https://www.indiamart.com/proddetail/diclofenac-sodium-ip-api-2854874806373.html', accessed: D },
  },
  {
    id: 'amoxicillin', nameEn: 'Amoxicillin Trihydrate', nameAr: 'أموكسيسيللين', cas: '61336-70-7', group: 'antibiotics',
    benchmark: { usdKg: 29.94, period: '12 mo to Jun 2026', periodAr: '١٢ شهر حتى يونيو ٢٠٢٦', url: 'https://pharmaoffer.com/api-excipient-supplier/transactions/amoxicillin' },
    price: { text: '₹ 2,850/kg', sellerCity: 'Roorkee, India', sellerCityAr: 'روركي، الهند', url: 'https://www.indiamart.com/proddetail/amoxicillin-trihydrate-powder-2854984700155.html', accessed: D },
  },
  {
    id: 'ciprofloxacin', nameEn: 'Ciprofloxacin HCl', nameAr: 'سيبروفلوكساسين', cas: '86393-32-0', group: 'antibiotics',
    photo: 'apis/ciprofloxacin.jpg', creditEn: "Ciprofloxacin powder sample. Photo by Leiem, CC BY-SA 4.0, via Wikimedia Commons", creditAr: "عينة مسحوق سيبروفلوكساسين. تصوير Leiem، CC BY-SA 4.0، عبر Wikimedia Commons",
    benchmark: { usdKg: 28.08, period: '12 mo to Aug 2026', periodAr: '١٢ شهر حتى أغسطس ٢٠٢٦', url: 'https://pharmaoffer.com/api-excipient-supplier/transactions/ciprofloxacin' },
    price: { text: '₹ 1,550/kg', sellerCity: 'Surat, India', sellerCityAr: 'سورت، الهند', url: 'https://www.indiamart.com/proddetail/ciprofloxacin-hcl-api-2858263625762.html', accessed: D },
  },
  {
    id: 'azithromycin', nameEn: 'Azithromycin Dihydrate', nameAr: 'أزيثروميسين', cas: '117772-70-0', group: 'antibiotics',
    benchmark: { usdKg: 141.88, period: '12 mo to Aug 2026', periodAr: '١٢ شهر حتى أغسطس ٢٠٢٦', url: 'https://pharmaoffer.com/api-excipient-supplier/transactions/azithromycin' },
    price: { text: '₹ 13,500/kg', seller: 'N R Life Care', sellerCity: 'Ahmedabad, India', sellerCityAr: 'أحمد أباد، الهند', url: 'https://www.indiamart.com/proddetail/azithromycin-dihydrate-api-25kg-24338342773.html', accessed: D },
  },
  {
    id: 'metformin', nameEn: 'Metformin HCl', nameAr: 'ميتفورمين', cas: '1115-70-4', group: 'antidiabetic',
    photo: 'apis/metformin.jpg', creditEn: "Metformin HCl substance. Photo by Rillke, CC BY-SA 3.0, via Wikimedia Commons", creditAr: "مادة ميتفورمين هيدروكلوريد. تصوير Rillke، CC BY-SA 3.0، عبر Wikimedia Commons",
    benchmark: { usdKg: 5.21, period: '12 mo to Aug 2026', periodAr: '١٢ شهر حتى أغسطس ٢٠٢٦', url: 'https://pharmaoffer.com/api-excipient-supplier/transactions/metformin' },
    price: { text: '₹ 295/kg', seller: 'N R Life Care', sellerCity: 'Ahmedabad, India', sellerCityAr: 'أحمد أباد، الهند', url: 'https://www.indiamart.com/proddetail/metformin-hcl-api-2851752238797.html', accessed: D },
  },
  {
    id: 'omeprazole', nameEn: 'Omeprazole', nameAr: 'أوميبرازول', cas: '73590-58-6', group: 'gastro',
    benchmark: { usdKg: 79.41, period: '12 mo to Jun 2026', periodAr: '١٢ شهر حتى يونيو ٢٠٢٦', url: 'https://pharmaoffer.com/api-excipient-supplier/transactions/omeprazole' },
    price: { text: '₹ 2,850/kg', sellerCity: 'Hyderabad, India', sellerCityAr: 'حيدر أباد، الهند', url: 'https://www.indiamart.com/proddetail/omeprazole-api-powder-2850820801730.html', accessed: D },
  },
  {
    id: 'pantoprazole', nameEn: 'Pantoprazole Sodium', nameAr: 'بانتوبرازول', cas: '138786-67-1', group: 'gastro',
    benchmark: { usdKg: 285.26, period: '12 mo to Sep 2026', periodAr: '١٢ شهر حتى سبتمبر ٢٠٢٦', url: 'https://pharmaoffer.com/api-excipient-supplier/transactions/pantoprazole' },
    price: { text: '₹ 2,156/kg', sellerCity: 'Pune, India', sellerCityAr: 'بيون، الهند', url: 'https://www.indiamart.com/proddetail/pantoprazole-sodium-api-17865450173.html', accessed: D },
  },
  {
    id: 'atorvastatin', nameEn: 'Atorvastatin Calcium', nameAr: 'أتورفاستاتين', cas: '134523-03-8', group: 'cardio',
    benchmark: { usdKg: 297.16, period: '12 mo to May 2026', periodAr: '١٢ شهر حتى مايو ٢٠٢٦', url: 'https://pharmaoffer.com/api-excipient-supplier/transactions/atorvastatin' },
    price: { text: '₹ 8,900/kg', sellerCity: 'Ahmedabad, India', sellerCityAr: 'أحمد أباد، الهند', url: 'https://www.indiamart.com/proddetail/atorvastatin-calcium-api-2853121858373.html', accessed: D },
  },
  {
    id: 'cetirizine', nameEn: 'Cetirizine HCl', nameAr: 'سيتيريزين', cas: '83881-52-1', group: 'antihistamine',
    benchmark: { usdKg: 74.35, period: '12 mo to Jul 2026', periodAr: '١٢ شهر حتى يوليو ٢٠٢٦', url: 'https://pharmaoffer.com/api-excipient-supplier/transactions/cetirizine' },
    price: { text: '₹ 2,500/kg', sellerCity: 'Surat, India', sellerCityAr: 'سورت، الهند', url: 'https://www.indiamart.com/proddetail/cetrizine-hydrochloride-api-powder-2852521992597.html', accessed: D },
  },
  {
    id: 'ceftriaxone', nameEn: 'Ceftriaxone Sodium', nameAr: 'سيفترياكسون', cas: '74578-69-1', group: 'antibiotics',
    benchmark: { usdKg: 88.74, period: '12 mo to Jun 2026', periodAr: '١٢ شهر حتى يونيو ٢٠٢٦', url: 'https://pharmaoffer.com/api-excipient-supplier/transactions/ceftriaxone' },
  },
  {
    id: 'meropenem', nameEn: 'Meropenem Trihydrate', nameAr: 'ميروبينيم', cas: '119478-56-7', group: 'antibiotics',
    price: { text: '₹ 41,002/kg', sellerCity: 'Rajkot, India', sellerCityAr: 'راجكوت، الهند', url: 'https://www.indiamart.com/proddetail/meropenem-trihydrate-api-23667838530.html', accessed: D },
  },
];

// Major global API manufacturers — verified official sites, all quote-only.
export const apiMakers = [
  { name: 'TAPI (Teva API)', country: 'إسرائيل', countryEn: 'Israel', site: 'https://www.teva-api.com/' },
  { name: "Divi's Laboratories", country: 'الهند', countryEn: 'India', site: 'https://www.divislabs.com/' },
  { name: "Dr. Reddy's API", country: 'الهند', countryEn: 'India', site: 'https://www.drreddys.com/' },
  { name: 'Aurobindo Pharma', country: 'الهند', countryEn: 'India', site: 'https://www.aurobindo.com/' },
];
