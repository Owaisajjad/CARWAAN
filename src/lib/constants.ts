import type {
  BookingStatus,
  DriverReportCategory,
  DriverReportStatus,
  RideType,
  RouteRecord,
  SeatingGroup,
} from './types';

import heroRickshawImg from '../assets/images/hero_nowshera_rickshaw_1797927056556.jpg';
import brandAvatarImg from '../assets/images/carwaan_brand_avatar_1797927056924.jpg';
import nowsheraCorridorImg from '../assets/images/nowshera_corridor_photo_1797927059091.jpg';

// Bootstrapped admin email for initial pilot operations
export const ADMIN_EMAIL = 'owaisnokhar@gmail.com';

// Real Nowshera, Khyber Pakhtunkhwa coordinates (centred between Nowshera City, Cantt & N-5)
export const NOWSHERA_CENTER = { lat: 34.0045, lng: 71.9885 };

export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return 0;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const straightKm = R * c;
  // Apply modest urban road factor so straight-line map pins reflect realistic driving distance
  const roadKm = straightKm * 1.2;
  return Math.max(0.5, Math.round(roadKm * 10) / 10);
}

export const PILOT_LANDMARKS = [
  { id: 'asc-housing-society', name: 'ASC Housing Society', nameUr: 'اے ایس سی ہاؤسنگ سوسائٹی', lat: 33.98762, lng: 72.00109 },
  { id: 'asc-colony', name: 'ASC Colony (Manki Sharif Rd)', nameUr: 'اے ایس سی کالونی (مانکی شریف روڈ)', lat: 33.97533, lng: 71.98299 },
  { id: 'nowshera-cantt', name: 'Nowshera Cantt', nameUr: 'نوشہرہ کینٹ', lat: 34.00217, lng: 72.00248 },
  { id: 'shobra-chowk', name: 'Shobra Chowk (G.T. Road)', nameUr: 'شوبرا چوک (جی ٹی روڈ)', lat: 34.00542, lng: 71.98684 },
  { id: 'nowshera-junction', name: 'Nowshera Junction Railway Station', nameUr: 'نوشہرہ جنکشن ریلوے اسٹیشن', lat: 34.00023, lng: 72.00546 },
  { id: 'nowshera-bus', name: 'Nowshera Bus Terminal', nameUr: 'نوشہرہ بس ٹرمینل', lat: 34.00481, lng: 71.98604 },
];

export const DEFAULT_PILOT_ROUTE: Omit<RouteRecord, 'createdAt' | 'updatedAt'> = {
  id: 'asc-to-shobra-chowk',
  routeName: 'ASC Housing Society → Shobra Chowk',
  pickupArea: 'ASC Housing Society, Nowshera',
  destinationArea: 'Shobra Chowk, Nowshera',
  pickupLat: 33.98762,
  pickupLng: 72.00109,
  destLat: 34.00542,
  destLng: 71.98684,
  distanceKm: 3.1,
  isActive: true,
};

export const STATUS_LABELS: Record<BookingStatus, { en: string; ur: string; tone: 'neutral' | 'emerald' | 'amber' | 'rose' }> = {
  NEW: { en: 'New', ur: 'نئی درخواست', tone: 'neutral' },
  COLLECTING_DETAILS: { en: 'Details Needed', ur: 'معلومات درکار', tone: 'amber' },
  PENDING_ADMIN_APPROVAL: { en: 'Needs Review', ur: 'ایڈمن جائزہ زیرِ التواء', tone: 'amber' },
  LOOKING_FOR_DRIVERS: { en: 'Looking for Drivers', ur: 'ڈرائیورز کی تلاش میں', tone: 'emerald' },
  APPROVED: { en: 'Approved', ur: 'منظور شدہ', tone: 'emerald' },
  WAITING_FOR_DRIVER: { en: 'Waiting for Driver', ur: 'ڈرائیور کے انتظار میں', tone: 'amber' },
  WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE: { en: 'Review Final Fare', ur: 'کرایہ قبول کریں', tone: 'amber' },
  CONFIRMED: { en: 'Confirmed', ur: 'تصدیق شدہ', tone: 'emerald' },
  IN_PROGRESS: { en: 'Ride in Progress', ur: 'سفر جاری ہے', tone: 'emerald' },
  COMPLETED: { en: 'Completed', ur: 'مکمل', tone: 'neutral' },
  REJECTED: { en: 'Rejected', ur: 'مسترد', tone: 'rose' },
  CANCELLED: { en: 'Cancelled', ur: 'منسوخ', tone: 'rose' },
  ERROR_REQUIRES_ADMIN: { en: 'Needs Dispatch Review', ur: 'ایڈمن جائزہ درکار', tone: 'rose' },
};

export const TERMINAL_STATUSES: BookingStatus[] = ['COMPLETED', 'REJECTED', 'CANCELLED'];
export const CHAT_OPEN_STATUSES: BookingStatus[] = [
  'LOOKING_FOR_DRIVERS',
  'APPROVED',
  'WAITING_FOR_DRIVER',
  'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE',
  'CONFIRMED',
  'IN_PROGRESS',
];
export const TRACKING_ACTIVE_STATUSES: BookingStatus[] = ['CONFIRMED', 'IN_PROGRESS'];
export const CANCELLABLE_STATUSES: BookingStatus[] = [
  'NEW',
  'COLLECTING_DETAILS',
  'PENDING_ADMIN_APPROVAL',
  'LOOKING_FOR_DRIVERS',
  'APPROVED',
  'WAITING_FOR_DRIVER',
  'WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE',
  'CONFIRMED',
];

export const QUICK_CHAT_MESSAGES: { en: string; ur: string }[] = [
  { en: 'I am coming.', ur: 'میں آ رہا ہوں۔' },
  { en: 'I have arrived.', ur: 'میں پہنچ گیا ہوں۔' },
  { en: 'Where are you?', ur: 'آپ کہاں ہیں؟' },
  { en: 'Please wait.', ur: 'براہِ کرم انتظار کریں۔' },
  { en: 'I am near your pickup point.', ur: 'میں آپ کے پک اپ پوائنٹ کے قریب ہوں۔' },
];

export const SEATING_LABELS: Record<SeatingGroup, { en: string; ur: string; hintEn: string; hintUr: string }> = {
  women: {
    en: 'Women Section',
    ur: 'خواتین نشستیں',
    hintEn: 'Matched strictly with women passengers only',
    hintUr: 'صرف خواتین مسافروں کے ساتھ میچنگ',
  },
  men: {
    en: 'Men Section',
    ur: 'مردانہ نشستیں',
    hintEn: 'Matched strictly with men passengers only',
    hintUr: 'صرف مرد مسافروں کے ساتھ میچنگ',
  },
  family: {
    en: 'Family Group',
    ur: 'فیملی گروپ',
    hintEn: 'Kept together without mixing unrelated riders',
    hintUr: 'غیر متعلقہ مسافروں کے بغیر علیحدہ نشست',
  },
};

export const RIDE_TYPE_LABELS: Record<RideType, { en: string; ur: string; hintEn: string; hintUr: string }> = {
  shared: {
    en: 'Shared Seat',
    ur: 'مشترکہ سیٹ',
    hintEn: 'Seat matched by route, time & seating group',
    hintUr: 'روٹ، وقت اور سیٹنگ گروپ کے مطابق میچنگ',
  },
  private: {
    en: 'Private / Urgent',
    ur: 'پرائیویٹ / فوری',
    hintEn: 'Whole vehicle reserved for your party',
    hintUr: 'مکمل گاڑی آپ کی سواری کے لیے مخصوص',
  },
  scheduled: {
    en: 'Scheduled Ride',
    ur: 'پیشگی وقت',
    hintEn: 'Reserve ahead for a specific date and time',
    hintUr: 'مخصوص تاریخ اور وقت کے لیے پیشگی بکنگ',
  },
};

export const HERO_RICKSHAW_IMAGE = heroRickshawImg;
export const BRAND_AVATAR_IMAGE = brandAvatarImg;
export const NOWSHERA_CORRIDOR_IMAGE = nowsheraCorridorImg;

export function areSeatsCompatible(a: SeatingGroup, b: SeatingGroup): boolean {
  if (a === 'family' || b === 'family') return false;
  return a === b;
}

export function generateRequestKey(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export const REPORT_CATEGORY_LABELS: Record<DriverReportCategory, { en: string; ur: string }> = {
  seating_violation: { en: 'Seating rule issue', ur: 'سیٹنگ اصول کی خلاف ورزی' },
  fare_issue: { en: 'Fare overcharge / dispute', ur: 'کرایہ کا مسئلہ' },
  unsafe_driving: { en: 'Unsafe driving', ur: 'غیر محفوظ ڈرائیونگ' },
  late_arrival: { en: 'Late / did not arrive', ur: 'تاخیر / نہ پہنچنا' },
  misconduct: { en: 'Rude behavior / safety', ur: 'نا مناسب رویہ / تحفظ' },
  other: { en: 'Other issue', ur: 'دیگر مسئلہ' },
};

export const REPORT_STATUS_LABELS: Record<DriverReportStatus, { en: string; ur: string }> = {
  open: { en: 'Open', ur: 'کھلی ہوئی' },
  reviewing: { en: 'Under Review', ur: 'زیرِ جائزہ' },
  resolved: { en: 'Resolved', ur: 'حل ہو گیا' },
  dismissed: { en: 'Dismissed', ur: 'مسترد' },
};
