export type LocalityZoneCode = 'A' | 'B' | 'C' | 'D' | 'E';
export type RolloutPhase = 1 | 2 | 3 | 4;

export interface CoverageLocality {
  id: string;
  name: string;
  nameUr: string;
  zone: LocalityZoneCode;
  phase: RolloutPhase;
  lat: number;
  lng: number;
  approx?: boolean;
}

export const LOCALITY_ZONES: Record<
  LocalityZoneCode,
  { en: string; ur: string; phase: RolloutPhase }
> = {
  A: { en: 'Hakim Abad side', ur: 'حکیم آباد سائیڈ', phase: 2 },
  B: { en: 'Nowshera city & surrounding', ur: 'نوشہرہ سٹی اور گردونواح', phase: 3 },
  C: { en: 'ASC Colony & housing societies', ur: 'اے ایس سی کالونی و سوسائٹیز', phase: 1 },
  D: { en: 'Armour Colony & surrounding', ur: 'آرمر کالونی اور گردونواح', phase: 1 },
  E: { en: 'Aman Garh side', ur: 'امان گڑھ سائیڈ', phase: 4 },
};

/**
 * Revised CARwaan working locality coverage list (Hakim Abad – Nowshera – Aman Garh).
 * Explicitly excluded areas (Paradise City, Fazal Colony, Golden Villas, Gulberg Model City,
 * Satellite Town, unfamiliar Lines/Mohalla entries, and ASC Colony Phase II Manki Sharif Road side)
 * are intentionally omitted.
 */
export const CARWAAN_LOCALITIES: CoverageLocality[] = [
  // A. Hakim Abad side (Phase 2)
  { id: 'loc-hakim-abad', name: 'Hakim Abad', nameUr: 'حکیم آباد', zone: 'A', phase: 2, lat: 34.0118, lng: 72.0333 },
  { id: 'loc-riaz-colony', name: 'Riaz Colony, Hakim Abad', nameUr: 'ریاض کالونی، حکیم آباد', zone: 'A', phase: 2, lat: 34.0132, lng: 72.0298, approx: true },
  { id: 'loc-labour-colony-old', name: 'Labour Colony (Old), Hakim Abad', nameUr: 'لیبر کالونی (پرانی)، حکیم آباد', zone: 'A', phase: 2, lat: 34.0145, lng: 72.0352, approx: true },
  { id: 'loc-labour-colony-352', name: 'Labour Colony – 352 Family Flats', nameUr: 'لیبر کالونی – 352 فیملی فلیٹس', zone: 'A', phase: 2, lat: 34.0156, lng: 72.0371, approx: true },
  { id: 'loc-armour-chs-p2-hakim', name: 'Armour Cooperative Housing Society Phase 2, Hakim Abad', nameUr: 'آرمر کوآپریٹو ہاؤسنگ سوسائٹی فیز 2، حکیم آباد', zone: 'A', phase: 2, lat: 34.0094, lng: 72.0315, approx: true },
  { id: 'loc-ac-colony', name: 'A.C. Colony', nameUr: 'اے سی کالونی', zone: 'A', phase: 2, lat: 34.0108, lng: 72.0274, approx: true },
  { id: 'loc-meetha-khel', name: 'Mohalla Meetha Khel', nameUr: 'محلہ میٹھا خیل', zone: 'A', phase: 2, lat: 34.0124, lng: 72.0385, approx: true },
  { id: 'loc-khattak-colony', name: 'Khattak Colony', nameUr: 'خٹک کالونی', zone: 'A', phase: 2, lat: 34.0085, lng: 72.0289, approx: true },

  // B. Nowshera city and surrounding areas (Phase 3)
  { id: 'loc-nowshera-city', name: 'Nowshera City', nameUr: 'نوشہرہ سٹی', zone: 'B', phase: 3, lat: 34.0153, lng: 71.9747 },
  { id: 'loc-akramabad', name: 'Akramabad', nameUr: 'اکرم آباد', zone: 'B', phase: 3, lat: 34.001, lng: 71.9787 },
  { id: 'loc-khat-kalay', name: 'Khat Kalay', nameUr: 'کھٹ کلے', zone: 'B', phase: 3, lat: 34.0096, lng: 71.956 },
  { id: 'loc-nowshera-cantt', name: 'Nowshera Cantt', nameUr: 'نوشہرہ کینٹ', zone: 'B', phase: 3, lat: 33.9945, lng: 71.9882 },
  { id: 'loc-cantt-residential', name: 'Nowshera Cantonment residential area', nameUr: 'نوشہرہ کینٹونمنٹ رہائشی علاقہ', zone: 'B', phase: 3, lat: 33.9912, lng: 71.9865, approx: true },
  { id: 'loc-badrashi', name: 'Badrashi', nameUr: 'بدرشی', zone: 'B', phase: 3, lat: 33.9886, lng: 72.025 },
  { id: 'loc-dheri-katti-khel', name: 'Dheri Katti Khel', nameUr: 'ڈھیری کٹی خیل', zone: 'B', phase: 3, lat: 34.0023, lng: 72.0354 },

  // C. ASC Colony and nearby housing societies (Phase 1)
  { id: 'loc-asc-colony', name: 'ASC Colony', nameUr: 'اے ایس سی کالونی', zone: 'C', phase: 1, lat: 33.9752, lng: 71.9842 },
  { id: 'loc-asc-hs-p2', name: 'ASC Housing Society Phase II', nameUr: 'اے ایس سی ہاؤسنگ سوسائٹی فیز II', zone: 'C', phase: 1, lat: 33.9728, lng: 71.9818, approx: true },
  { id: 'loc-asc-hs-p2-lower', name: 'ASC Housing Society Phase II Lower', nameUr: 'اے ایس سی ہاؤسنگ سوسائٹی فیز II لوئر', zone: 'C', phase: 1, lat: 33.9708, lng: 71.9802, approx: true },
  { id: 'loc-asc-chs', name: 'ASC Cooperative Housing Scheme', nameUr: 'اے ایس سی کوآپریٹو ہاؤسنگ اسکیم', zone: 'C', phase: 1, lat: 33.9741, lng: 71.9794, approx: true },
  { id: 'loc-asc-block-a', name: 'ASC Colony Block A', nameUr: 'اے ایس سی کالونی بلاک اے', zone: 'C', phase: 1, lat: 33.9768, lng: 71.9835, approx: true },

  // D. Armour Colony and surrounding areas (Phase 1)
  { id: 'loc-armour-chs', name: 'Armour Cooperative Housing Society', nameUr: 'آرمر کوآپریٹو ہاؤسنگ سوسائٹی', zone: 'D', phase: 1, lat: 33.9737, lng: 71.989 },
  { id: 'loc-armour-p1', name: 'Armour Colony Phase 1', nameUr: 'آرمر کالونی فیز 1', zone: 'D', phase: 1, lat: 33.9754, lng: 71.9912, approx: true },
  { id: 'loc-armour-p2', name: 'Armour Colony Phase 2', nameUr: 'آرمر کالونی فیز 2', zone: 'D', phase: 1, lat: 33.9724, lng: 71.9924, approx: true },
  { id: 'loc-armour-p4', name: 'Armour Colony Phase 4', nameUr: 'آرمر کالونی فیز 4', zone: 'D', phase: 1, lat: 33.9706, lng: 71.9905, approx: true },
  { id: 'loc-armour-market', name: 'Armour Colony Commercial Market', nameUr: 'آرمر کالونی کمرشل مارکیٹ', zone: 'D', phase: 1, lat: 33.9746, lng: 71.9886, approx: true },

  // E. Aman Garh side (Phase 4)
  { id: 'loc-aman-garh', name: 'Aman Garh', nameUr: 'امان گڑھ', zone: 'E', phase: 4, lat: 34.0058, lng: 71.9297 },
  { id: 'loc-aman-garh-colony', name: 'Aman Garh Colony', nameUr: 'امان گڑھ کالونی', zone: 'E', phase: 4, lat: 34.0044, lng: 71.9325, approx: true },
  { id: 'loc-ashor-abad', name: 'Ashor Abad', nameUr: 'آشور آباد', zone: 'E', phase: 4, lat: 34.0042, lng: 71.9472 },
  { id: 'loc-khushhal-kot', name: 'Khushhal Kot', nameUr: 'خوشحال کوٹ', zone: 'E', phase: 4, lat: 34.0077, lng: 71.9356 },
  { id: 'loc-asgharabad', name: 'Asgharabad', nameUr: 'اصغر آباد', zone: 'E', phase: 4, lat: 34.0021, lng: 71.9394, approx: true },
  { id: 'loc-khalil-abad', name: 'Khalil Abad', nameUr: 'خلیل آباد', zone: 'E', phase: 4, lat: 34.0089, lng: 71.9441, approx: true },
  { id: 'loc-mana-khel', name: 'Mana Khel', nameUr: 'مانا خیل', zone: 'E', phase: 4, lat: 34.0031, lng: 71.9248, approx: true },
  { id: 'loc-bara-khel', name: 'Bara Khel', nameUr: 'باڑہ خیل', zone: 'E', phase: 4, lat: 34.0072, lng: 71.9225, approx: true },
  { id: 'loc-nawan-killi', name: 'Nawan Killi', nameUr: 'نواں کلی', zone: 'E', phase: 4, lat: 34.0102, lng: 71.9395, approx: true },
  { id: 'loc-shamer-garhi', name: 'Shamer Garhi', nameUr: 'شامیر گڑھی', zone: 'E', phase: 4, lat: 34.0014, lng: 71.9278, approx: true },
];
