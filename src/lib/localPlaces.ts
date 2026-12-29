import { PILOT_LANDMARKS } from './constants';
import { CARWAAN_LOCALITIES, PDF_CANDIDATE_LOCALITIES } from './localities';

export type LocalPlaceCategory =
  | 'housing_society'
  | 'colony'
  | 'neighbourhood'
  | 'phase'
  | 'block'
  | 'road'
  | 'street'
  | 'chowk'
  | 'market'
  | 'mosque'
  | 'park'
  | 'school'
  | 'university'
  | 'hospital'
  | 'clinic'
  | 'landmark'
  | 'pickup_point'
  | 'dropoff_point'
  | 'village'
  | 'town'
  | 'city'
  | 'other';

export type LocalPlaceVerificationStatus =
  | 'FIELD_VERIFIED'
  | 'SOURCE_VERIFIED'
  | 'NEEDS_REVIEW'
  | 'UNVERIFIED';

export type LocalPlaceConfidenceLevel = 'HIGH' | 'MEDIUM' | 'LOW';
export type LocalPlaceGeometryType = 'point' | 'polygon_ref' | 'unknown';

export interface LocalPlaceRecord {
  id: string;
  name: string;
  aliases: string[];
  urduName: string;
  romanNames: string[];
  category: LocalPlaceCategory;
  city: string;
  locality: string;
  parentLocationId: string;
  phase: string;
  block: string;
  street: string;
  latitude: number | null;
  longitude: number | null;
  geometryType: LocalPlaceGeometryType;
  plusCode: string;
  googleMapsUrl: string;
  source: string;
  verificationStatus: LocalPlaceVerificationStatus;
  confidenceLevel: LocalPlaceConfidenceLevel;
  notes: string;
  isActive: boolean;
  verifiedByUid: string;
  verifiedByName: string;
  verifiedAt: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LocalPlaceDraft {
  id?: string;
  name: string;
  aliases: string[];
  urduName: string;
  romanNames: string[];
  category: LocalPlaceCategory;
  city: string;
  locality: string;
  parentLocationId: string;
  parentNameHint?: string;
  phase: string;
  block: string;
  street: string;
  latitude: number | null;
  longitude: number | null;
  geometryType: LocalPlaceGeometryType;
  plusCode: string;
  googleMapsUrl: string;
  source: string;
  verificationStatus: LocalPlaceVerificationStatus;
  confidenceLevel: LocalPlaceConfidenceLevel;
  notes: string;
  isActive?: boolean;
  isApprox?: boolean;
}

export type ImportIssueCode =
  | 'EXCLUDED_PARADISE_CITY'
  | 'EXCLUDED_POLICY'
  | 'MISSING_COORDS'
  | 'INVALID_COORDS'
  | 'OUTSIDE_NOWSHERA'
  | 'APPROXIMATE_COORDS'
  | 'DUPLICATE_IN_BATCH'
  | 'DUPLICATE_EXISTING'
  | 'CONFLICT_COORDS_IN_BATCH'
  | 'CONFLICT_COORDS_EXISTING'
  | 'INVALID_MAPS_URL'
  | 'EXISTING_VERIFIED_PROTECTED';

export interface ValidatedImportRow {
  rowKey: string;
  draft: LocalPlaceDraft;
  computedId: string;
  excluded: boolean;
  excludeReason: string;
  issues: ImportIssueCode[];
  warnings: string[];
  skipByDefault: boolean;
  existingMatchId?: string;
  existingMatchStatus?: LocalPlaceVerificationStatus;
  conflictWithKeys: string[];
}

export interface ImportValidationReport {
  rows: ValidatedImportRow[];
  totalExtracted: number;
  byCategory: Record<string, number>;
  readyToImport: number;
  missingCoords: number;
  invalidCoords: number;
  outsideNowshera: number;
  approximateCount: number;
  duplicatesCount: number;
  conflictsCount: number;
  excludedCount: number;
  protectedVerifiedCount: number;
}

export interface LocalPlaceConflictGroup {
  normalizedName: string;
  label: string;
  reason: 'CONFLICTING_COORDS' | 'NEAR_DUPLICATE';
  distanceMeters: number | null;
  placeIds: string[];
}

export const LOCAL_PLACE_CATEGORIES: Array<{ value: LocalPlaceCategory; label: string; labelUr: string }> = [
  { value: 'housing_society', label: 'Housing Society', labelUr: 'ہاؤسنگ سوسائٹی' },
  { value: 'colony', label: 'Colony', labelUr: 'کالونی' },
  { value: 'neighbourhood', label: 'Neighbourhood', labelUr: 'محلہ' },
  { value: 'phase', label: 'Phase', labelUr: 'فیز' },
  { value: 'block', label: 'Block', labelUr: 'بلاک' },
  { value: 'road', label: 'Road', labelUr: 'روڈ' },
  { value: 'street', label: 'Street', labelUr: 'گلی / اسٹریٹ' },
  { value: 'chowk', label: 'Chowk', labelUr: 'چوک' },
  { value: 'market', label: 'Market / Bazaar', labelUr: 'بازار / مارکیٹ' },
  { value: 'mosque', label: 'Mosque / Masjid', labelUr: 'مسجد' },
  { value: 'park', label: 'Park', labelUr: 'پارک' },
  { value: 'school', label: 'School / College', labelUr: 'اسکول / کالج' },
  { value: 'university', label: 'University', labelUr: 'یونیورسٹی' },
  { value: 'hospital', label: 'Hospital', labelUr: 'ہسپتال' },
  { value: 'clinic', label: 'Clinic', labelUr: 'کلینک' },
  { value: 'landmark', label: 'Landmark', labelUr: 'مقام' },
  { value: 'pickup_point', label: 'Pickup Point', labelUr: 'پک اپ پوائنٹ' },
  { value: 'dropoff_point', label: 'Drop-off Point', labelUr: 'ڈراپ آف پوائنٹ' },
  { value: 'village', label: 'Village', labelUr: 'گاؤں' },
  { value: 'town', label: 'Town', labelUr: 'قصبہ' },
  { value: 'city', label: 'City', labelUr: 'شہر' },
  { value: 'other', label: 'Other', labelUr: 'دیگر' },
];

export const LOCAL_PLACE_STATUSES: LocalPlaceVerificationStatus[] = [
  'FIELD_VERIFIED',
  'SOURCE_VERIFIED',
  'NEEDS_REVIEW',
  'UNVERIFIED',
];

export const NOWSHERA_BOUNDS = {
  minLat: 33.80,
  maxLat: 34.22,
  minLng: 71.72,
  maxLng: 72.30,
};

export const PARADISE_CITY_REGEX = /paradise\s*city/i;

const VALID_CATEGORY_SET = new Set<string>(LOCAL_PLACE_CATEGORIES.map((c) => c.value));
const VALID_STATUS_SET = new Set<string>(LOCAL_PLACE_STATUSES);

const DEFAULT_CITY = 'Nowshera';

export function isExcludedPlaceName(name: string): { excluded: boolean; reason: string; code?: ImportIssueCode } {
  const clean = name.trim();
  if (PARADISE_CITY_REGEX.test(clean)) {
    return {
      excluded: true,
      code: 'EXCLUDED_PARADISE_CITY',
      reason: 'Paradise City Nowshera is permanently excluded from CARwaan coverage.',
    };
  }
  return { excluded: false, reason: '' };
}

export function normalizePlaceName(value: string): string {
  return value
    .toLowerCase()
    .replace(/\bphase\s+ii\b/g, 'phase 2')
    .replace(/\bphase\s+i\b/g, 'phase 1')
    .replace(/\bphase\s+iii\b/g, 'phase 3')
    .replace(/\bphase\s+iv\b/g, 'phase 4')
    .replace(/\bstr\.?\b/g, 'street')
    .replace(/\brd\.?\b/g, 'road')
    .replace(/\bhs\b/g, 'housing society')
    .replace(/\bchs\b/g, 'cooperative housing society')
    .replace(/\bno\.?\s*/g, 'no ')
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .trim();
}

export function slugifyPlaceId(raw: string, fallback = 'place'): string {
  const slug = raw
    .toLowerCase()
    .replace(/\bphase\s+ii\b/g, 'phase_2')
    .replace(/\bphase\s+i\b/g, 'phase_1')
    .replace(/\bphase\s+iii\b/g, 'phase_3')
    .replace(/\bphase\s+iv\b/g, 'phase_4')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return slug || fallback;
}

export function makeLocalPlaceId(name: string, extra?: string): string {
  const base = slugifyPlaceId(name);
  const suffix = extra ? `_${slugifyPlaceId(extra, '').slice(0, 24)}` : '';
  return `lp_${base}${suffix}`.replace(/_+$/g, '').slice(0, 120);
}

export function isValidCoordPair(lat: number | null | undefined, lng: number | null | undefined): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}

export function isWithinNowsheraBounds(lat: number, lng: number): boolean {
  return (
    lat >= NOWSHERA_BOUNDS.minLat &&
    lat <= NOWSHERA_BOUNDS.maxLat &&
    lng >= NOWSHERA_BOUNDS.minLng &&
    lng <= NOWSHERA_BOUNDS.maxLng
  );
}

export function computeDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Only permit https:// Google Maps / web reference URLs.
 * Strictly blocks javascript:, data:, http:, and malformed URLs.
 */
export function sanitizeHttpsMapsUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.length > 400) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    return parsed.toString().slice(0, 400);
  } catch {
    return '';
  }
}

/**
 * Builds an external https:// Google Maps inspection link for a real coordinate pair.
 * Never invents coordinates — returns '' when latitude/longitude are missing or invalid.
 */
export function buildGoogleMapsReferenceUrl(
  lat: number | null | undefined,
  lng: number | null | undefined,
  existingUrl?: string | null,
): string {
  const safeExisting = sanitizeHttpsMapsUrl(existingUrl);
  if (safeExisting) return safeExisting;
  if (!isValidCoordPair(lat, lng)) return '';
  return `https://www.google.com/maps/search/?api=1&query=${(lat as number).toFixed(6)},${(lng as number).toFixed(6)}`;
}

export function normalizeCategory(raw?: string | null, nameHint?: string): LocalPlaceCategory {
  const s = (raw || '').trim().toLowerCase().replace(/[\s\-/]+/g, '_');
  if (VALID_CATEGORY_SET.has(s)) return s as LocalPlaceCategory;

  const map: Record<string, LocalPlaceCategory> = {
    society: 'housing_society',
    housing: 'housing_society',
    cooperative_housing_society: 'housing_society',
    chs: 'housing_society',
    colony_neighbourhood: 'colony',
    neighborhood: 'neighbourhood',
    mohalla: 'neighbourhood',
    suburb: 'neighbourhood',
    area: 'neighbourhood',
    rd: 'road',
    avenue: 'road',
    st: 'street',
    gali: 'street',
    intersection: 'chowk',
    junction: 'chowk',
    bazaar: 'market',
    bazar: 'market',
    mall: 'market',
    shop: 'market',
    masjid: 'mosque',
    jamia_masjid: 'mosque',
    college: 'school',
    academy: 'school',
    education: 'school',
    medical: 'clinic',
    health: 'hospital',
    road_landmark: 'landmark',
    station: 'pickup_point',
    bus_stop: 'pickup_point',
    pickup: 'pickup_point',
    dropoff: 'dropoff_point',
    drop_off: 'dropoff_point',
  };
  if (map[s]) return map[s];

  const hint = (nameHint || '').toLowerCase();
  if (/\b(masjid|mosque)\b/.test(hint)) return 'mosque';
  if (/\b(park|garden)\b/.test(hint)) return 'park';
  if (/\b(bazaar|bazar|market|mall|plaza|mandi)\b/.test(hint)) return 'market';
  if (/\b(chowk|chok|roundabout)\b/.test(hint)) return 'chowk';
  if (/\b(university|univ)\b/.test(hint)) return 'university';
  if (/\b(school|college|academy)\b/.test(hint)) return 'school';
  if (/\b(hospital|cmh|dhq)\b/.test(hint)) return 'hospital';
  if (/\b(clinic|medical)\b/.test(hint)) return 'clinic';
  if (/\b(street|gali)\b/.test(hint)) return 'street';
  if (/\b(road|rd)\b/.test(hint)) return 'road';
  if (/\b(block\s+[a-z0-9]+|[a-z0-9]+\s+block)\b/.test(hint)) return 'block';
  if (/\bphase\s*(\d+|i+|iv|v)\b/.test(hint)) return 'phase';
  if (/\b(housing society|cooperative housing|housing scheme)\b/.test(hint)) return 'housing_society';
  if (/\bcolony\b/.test(hint)) return 'colony';
  return 'neighbourhood';
}

export function normalizeVerificationStatus(raw?: string | null): LocalPlaceVerificationStatus {
  const s = (raw || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (VALID_STATUS_SET.has(s)) return s as LocalPlaceVerificationStatus;
  if (s === 'APPROVED' || s === 'GROUND_VERIFIED') return 'FIELD_VERIFIED';
  // OSM or legacy "VERIFIED" source records must NEVER auto-promote to FIELD_VERIFIED.
  if (
    s === 'VERIFIED' ||
    s === 'VERIFIED_OSM' ||
    s === 'VERIFIED_GOOGLE_REF' ||
    s === 'RESEARCHED' ||
    s === 'HIGH' ||
    s === 'RESEARCH' ||
    s === 'GOOGLE_REF'
  ) {
    return 'SOURCE_VERIFIED';
  }
  if (s === 'NEEDS_ADMIN_VERIFICATION' || s === 'CONFLICT' || s === 'REVIEW' || s === 'PENDING') {
    return 'NEEDS_REVIEW';
  }
  return 'UNVERIFIED';
}

export function normalizeConfidenceLevel(raw?: string | null): LocalPlaceConfidenceLevel {
  const s = (raw || '').trim().toUpperCase();
  if (s === 'HIGH' || s === 'MEDIUM' || s === 'LOW') return s;
  return 'LOW';
}

export function splitListField(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((item) => String(item ?? '').trim().slice(0, 100))
          .filter(Boolean),
      ),
    ).slice(0, 24);
  }
  if (typeof raw !== 'string') return [];
  return Array.from(
    new Set(
      raw
        .split(/[;|,\n]+/)
        .map((s) => s.trim().slice(0, 100))
        .filter(Boolean),
    ),
  ).slice(0, 24);
}

export function parseNullableNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = String(raw).trim();
  if (!s || /^(null|none|n\/a|na|-|—|tbd|unknown|missing)$/i.test(s)) return null;
  const cleaned = s.replace(/°/g, '').trim();
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function formatCategoryLabel(category: LocalPlaceCategory | string, isUrdu = false): string {
  const hit = LOCAL_PLACE_CATEGORIES.find((c) => c.value === category);
  if (!hit) return category.replace(/_/g, ' ');
  return isUrdu ? hit.labelUr : hit.label;
}

export function formatStatusBadgeLabel(status: LocalPlaceVerificationStatus, isUrdu = false): string {
  if (status === 'FIELD_VERIFIED') return isUrdu ? 'فیلڈ تصدیق شدہ' : 'Field Verified';
  if (status === 'SOURCE_VERIFIED') return isUrdu ? 'سورس تصدیق شدہ' : 'Source Verified';
  if (status === 'NEEDS_REVIEW') return isUrdu ? 'جائزہ درکار' : 'Needs Review';
  return isUrdu ? 'غیر تصدیق شدہ' : 'Unverified';
}

export function isLocalPlaceSearchable(place: LocalPlaceRecord): boolean {
  if (!place.isActive) return false;
  // Strictly publish ONLY explicitly approved FIELD_VERIFIED records to passenger search & public map.
  if (place.verificationStatus !== 'FIELD_VERIFIED') return false;
  if (!isValidCoordPair(place.latitude, place.longitude)) return false;
  if (PARADISE_CITY_REGEX.test(place.name)) return false;
  return true;
}

export function formatPlaceBreadcrumb(
  place: Pick<LocalPlaceRecord, 'parentLocationId' | 'locality' | 'phase' | 'block' | 'city'>,
  byId: Map<string, LocalPlaceRecord>,
): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  let currId = place.parentLocationId;
  let hops = 0;
  while (currId && !seen.has(currId) && hops < 4) {
    seen.add(currId);
    const parent = byId.get(currId);
    if (!parent) break;
    parts.unshift(parent.name);
    currId = parent.parentLocationId;
    hops += 1;
  }
  if (parts.length === 0) {
    if (place.locality) parts.push(place.locality);
    if (place.phase && !parts.some((p) => p.toLowerCase().includes(place.phase.toLowerCase()))) {
      parts.push(place.phase);
    }
    if (place.block && !parts.some((p) => p.toLowerCase().includes(place.block.toLowerCase()))) {
      parts.push(place.block);
    }
  }
  if (place.city && !parts.some((p) => p.toLowerCase() === place.city.toLowerCase())) {
    parts.push(place.city);
  }
  return parts.join(' › ');
}

export function mapLocalPlaceCategoryToLocationType(category: LocalPlaceCategory): string {
  switch (category) {
    case 'housing_society':
    case 'phase':
      return 'housing_society';
    case 'colony':
      return 'colony';
    case 'neighbourhood':
    case 'block':
      return 'neighbourhood';
    case 'road':
    case 'street':
      return 'road';
    case 'chowk':
      return 'chowk';
    case 'market':
      return 'market';
    case 'mosque':
      return 'mosque';
    case 'school':
    case 'university':
      return 'education';
    case 'hospital':
    case 'clinic':
      return 'hospital';
    case 'park':
    case 'landmark':
    case 'pickup_point':
    case 'dropoff_point':
      return 'landmark';
    case 'village':
      return 'village';
    case 'town':
      return 'town';
    case 'city':
      return 'city';
    default:
      return 'other';
  }
}

function getHeaderValue(row: Record<string, unknown>, keys: string[]): unknown {
  const lowered = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    lowered.set(k.trim().toLowerCase().replace(/[\s\-]+/g, '_'), v);
  }
  for (const key of keys) {
    const val = lowered.get(key.toLowerCase());
    if (val !== undefined && val !== '') return val;
  }
  return undefined;
}

function mapRawObjectToDraft(raw: Record<string, unknown>, sourceFallback: string): LocalPlaceDraft | null {
  const rawName = String(
    getHeaderValue(raw, ['name', 'primary_name', 'place_name', 'locality_name', 'title']) ?? '',
  ).trim();
  if (rawName.length < 2) return null;

  const lat = parseNullableNumber(getHeaderValue(raw, ['latitude', 'lat', 'y']));
  const lng = parseNullableNumber(getHeaderValue(raw, ['longitude', 'lng', 'lon', 'long', 'x']));
  const rawUrl = String(
    getHeaderValue(raw, ['google_maps_url', 'googlemapsurl', 'maps_url', 'map_url', 'google_map_link', 'url', 'link']) ?? '',
  ).trim();
  const safeUrl = sanitizeHttpsMapsUrl(rawUrl);

  const rawId = String(getHeaderValue(raw, ['id']) ?? '').trim();
  const rawCategory = String(getHeaderValue(raw, ['category', 'type', 'location_type', 'locationtype']) ?? '');
  const rawStatus = String(getHeaderValue(raw, ['verification_status', 'verificationstatus', 'status']) ?? '');
  const rawConfidence = String(getHeaderValue(raw, ['confidence_level', 'confidencelevel', 'confidence']) ?? '');
  const rawGeom = String(getHeaderValue(raw, ['geometry_type', 'geometrytype', 'geometry']) ?? '').toLowerCase();
  const notesRaw = String(getHeaderValue(raw, ['notes', 'note', 'verification_notes', 'audit_note', 'auditnote']) ?? '');
  const approxHint =
    String(getHeaderValue(raw, ['approx', 'is_approx', 'approximate']) ?? '').toLowerCase() === 'true' ||
    /\b(approx|approximate|estimated|rough)\b/i.test(notesRaw);

  const category = normalizeCategory(rawCategory, rawName);
  const parsedStatus = rawStatus
    ? normalizeVerificationStatus(rawStatus)
    : isValidCoordPair(lat, lng)
      ? 'SOURCE_VERIFIED'
      : 'UNVERIFIED';

  const safeStatus: LocalPlaceVerificationStatus =
    safeUrl !== rawUrl && rawUrl.length > 0 && (parsedStatus === 'FIELD_VERIFIED' || parsedStatus === 'SOURCE_VERIFIED')
      ? 'NEEDS_REVIEW'
      : parsedStatus;

  const noteWithUrlWarn =
    rawUrl && !safeUrl
      ? `${notesRaw ? `${notesRaw} | ` : ''}Rejected non-HTTPS Maps URL.`
      : notesRaw;

  return {
    id: rawId ? slugifyPlaceId(rawId) : undefined,
    name: rawName.slice(0, 160),
    aliases: splitListField(getHeaderValue(raw, ['aliases', 'alt_names', 'altnames', 'alternative_names', 'aka'])),
    urduName: String(getHeaderValue(raw, ['urdu_name', 'urduname', 'name_ur', 'nameur', 'urdu']) ?? '')
      .trim()
      .slice(0, 160),
    romanNames: splitListField(
      getHeaderValue(raw, ['roman_names', 'romannames', 'roman_urdu', 'roman_urdu_names', 'roman']),
    ),
    category,
    city: String(getHeaderValue(raw, ['city', 'district']) ?? DEFAULT_CITY).trim().slice(0, 100) || DEFAULT_CITY,
    locality: String(getHeaderValue(raw, ['locality', 'parent_locality', 'area', 'neighbourhood', 'neighborhood']) ?? '')
      .trim()
      .slice(0, 140),
    parentLocationId: String(getHeaderValue(raw, ['parent_location_id', 'parentlocationid', 'parent_id']) ?? '')
      .trim()
      .slice(0, 128),
    parentNameHint: String(getHeaderValue(raw, ['parent', 'parent_name', 'parentname', 'society']) ?? '')
      .trim()
      .slice(0, 140),
    phase: String(getHeaderValue(raw, ['phase']) ?? '').trim().slice(0, 64),
    block: String(getHeaderValue(raw, ['block']) ?? '').trim().slice(0, 64),
    street: String(getHeaderValue(raw, ['street', 'road']) ?? '').trim().slice(0, 120),
    latitude: lat,
    longitude: lng,
    geometryType:
      rawGeom === 'polygon_ref' || rawGeom === 'polygon'
        ? 'polygon_ref'
        : isValidCoordPair(lat, lng)
          ? 'point'
          : 'unknown',
    plusCode: String(getHeaderValue(raw, ['plus_code', 'pluscode', 'olc']) ?? '').trim().slice(0, 32),
    googleMapsUrl: safeUrl,
    source: String(getHeaderValue(raw, ['source', 'source_ref', 'reference']) ?? sourceFallback).trim().slice(0, 300),
    verificationStatus: safeStatus,
    confidenceLevel: rawConfidence
      ? normalizeConfidenceLevel(rawConfidence)
      : isValidCoordPair(lat, lng) && safeStatus === 'FIELD_VERIFIED'
        ? 'HIGH'
        : isValidCoordPair(lat, lng)
          ? 'MEDIUM'
          : 'LOW',
    notes: noteWithUrlWarn.trim().slice(0, 600),
    isApprox: approxHint,
  };
}

function parseCsvRows(text: string): string[][] {
  const delimiter = text.indexOf('\t') !== -1 && text.split('\n')[0].split('\t').length > text.split('\n')[0].split(',').length
    ? '\t'
    : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

const COORD_PAIR_RE = /(-?\d{1,2}\.\d{3,})\s*°?\s*[NnSs]?\s*[,/\s]\s*(-?\d{1,3}\.\d{3,})\s*°?\s*[EeWw]?/;
const PLUS_CODE_RE = /\b([23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,5})\b/i;
const HTTPS_MAPS_RE = /(https:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.com\/maps|maps\.google\.com)[^\s)|>]+)/i;
const URDU_CHUNK_RE = /[\u0600-\u06FF][\u0600-\u06FF\s،۔\-]{1,60}/;

/**
 * Parses JSON, CSV/TSV, Markdown tables, or structured plain-text research notes
 * into LocalPlaceDraft[] without ever fabricating coordinates.
 */
export function parseResearchDocument(rawText: string, sourceName = 'Imported research document'): LocalPlaceDraft[] {
  const text = rawText.trim();
  if (!text) return [];

  // 1) JSON array or wrapper object
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object'
          ? (['places', 'localPlaces', 'records', 'localities', 'items', 'data']
              .map((k) => (parsed as Record<string, unknown>)[k])
              .find((v) => Array.isArray(v)) as unknown[] | undefined) || [parsed]
          : [];
      return list
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => mapRawObjectToDraft(item, sourceName))
        .filter((d): d is LocalPlaceDraft => d !== null);
    } catch {
      // Fall through to text/CSV parsing
    }
  }

  // 2) Markdown tables (lines starting & containing |)
  const lines = text.split(/\r?\n/);
  const tableLines = lines.filter((l) => l.trim().startsWith('|') && l.trim().endsWith('|'));
  if (tableLines.length >= 3 && /^\|[\s:|\-]+\|$/.test(tableLines[1].trim())) {
    const parseMdRow = (line: string) =>
      line
        .trim()
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
    const headers = parseMdRow(tableLines[0]);
    const drafts: LocalPlaceDraft[] = [];
    for (let i = 2; i < tableLines.length; i += 1) {
      if (/^\|[\s:|\-]+\|$/.test(tableLines[i].trim())) continue;
      const cells = parseMdRow(tableLines[i]);
      const obj: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        obj[h] = cells[idx] ?? '';
      });
      const d = mapRawObjectToDraft(obj, sourceName);
      if (d) drafts.push(d);
    }
    if (drafts.length > 0) return drafts;
  }

  // 3) CSV / TSV (first line contains known header keywords)
  const firstLineLower = lines[0]?.toLowerCase() || '';
  if (
    (firstLineLower.includes(',') || firstLineLower.includes('\t')) &&
    /\b(name|latitude|lat|longitude|lng|lon|category|urdu|plus\s*code|maps)\b/.test(firstLineLower)
  ) {
    const matrix = parseCsvRows(text);
    if (matrix.length >= 2) {
      const headers = matrix[0];
      const drafts: LocalPlaceDraft[] = [];
      for (let i = 1; i < matrix.length; i += 1) {
        const obj: Record<string, unknown> = {};
        headers.forEach((h, idx) => {
          obj[h] = matrix[i][idx] ?? '';
        });
        const d = mapRawObjectToDraft(obj, sourceName);
        if (d) drafts.push(d);
      }
      if (drafts.length > 0) return drafts;
    }
  }

  // 4) Unstructured/bulleted Markdown or plain text research notes
  const drafts: LocalPlaceDraft[] = [];
  let currentHeading = '';
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^#{1,4}\s+/.test(line)) {
      currentHeading = line.replace(/^#{1,4}\s+/, '').trim();
      continue;
    }
    const cleanBullet = line.replace(/^[-*•]\s+|\d+[.)]\s+/, '').trim();
    if (cleanBullet.length < 2) continue;

    // Extract optional structured tokens without inventing anything
    const coordMatch = cleanBullet.match(COORD_PAIR_RE);
    const plusMatch = cleanBullet.match(PLUS_CODE_RE);
    const urlMatch = cleanBullet.match(HTTPS_MAPS_RE);
    const urduMatch = cleanBullet.match(URDU_CHUNK_RE);

    let namePart = cleanBullet;
    if (urlMatch) namePart = namePart.replace(urlMatch[0], '');
    if (coordMatch) namePart = namePart.replace(coordMatch[0], '');
    if (plusMatch) namePart = namePart.replace(plusMatch[0], '');
    if (urduMatch) namePart = namePart.replace(urduMatch[0], '');
    namePart = namePart
      .split(/[—–|]/)[0]
      .replace(/[()[\]]/g, ' ')
      .replace(/\b(lat|lng|lon|coords?|plus\s*code|maps?)\s*:?/gi, '')
      .replace(/[,:;]+$/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    if (namePart.length < 2) continue;
    const lat = coordMatch ? parseNullableNumber(coordMatch[1]) : null;
    const lng = coordMatch ? parseNullableNumber(coordMatch[2]) : null;
    const safeUrl = urlMatch ? sanitizeHttpsMapsUrl(urlMatch[1]) : '';
    const hasCoords = isValidCoordPair(lat, lng);

    drafts.push({
      name: namePart.slice(0, 160),
      aliases: [],
      urduName: urduMatch ? urduMatch[0].trim().slice(0, 160) : '',
      romanNames: [],
      category: normalizeCategory('', namePart),
      city: DEFAULT_CITY,
      locality: currentHeading.slice(0, 140),
      parentLocationId: '',
      parentNameHint: currentHeading.slice(0, 140),
      phase: '',
      block: '',
      street: '',
      latitude: lat,
      longitude: lng,
      geometryType: hasCoords ? 'point' : 'unknown',
      plusCode: plusMatch ? plusMatch[1].toUpperCase() : '',
      googleMapsUrl: safeUrl,
      source: sourceName.slice(0, 300),
      verificationStatus: hasCoords ? 'SOURCE_VERIFIED' : 'UNVERIFIED',
      confidenceLevel: hasCoords ? 'MEDIUM' : 'LOW',
      notes: cleanBullet.slice(0, 500),
      isApprox: /\b(approx|approximate|est\.?|estimated)\b/i.test(cleanBullet),
    });
  }
  return drafts;
}

/**
 * Validates a batch of parsed research drafts against policy rules, coordinate sanity,
 * internal duplicates/conflicts, and existing Firestore localPlaces records.
 * Conflicting coordinates for the same name (e.g. two ASC Phase II listings) are kept STRICTLY separate.
 */
export function validateImportBatch(
  drafts: LocalPlaceDraft[],
  existingPlaces: LocalPlaceRecord[],
): ImportValidationReport {
  const byCategory: Record<string, number> = {};
  const existingById = new Map(existingPlaces.map((p) => [p.id, p]));
  const existingByNorm = new Map<string, LocalPlaceRecord[]>();
  for (const p of existingPlaces) {
    const norm = normalizePlaceName(p.name);
    if (!norm) continue;
    const arr = existingByNorm.get(norm) || [];
    arr.push(p);
    existingByNorm.set(norm, arr);
  }

  // First pass: detect conflicting coords inside the incoming batch by normalized name
  const batchByNorm = new Map<string, number[]>();
  drafts.forEach((d, idx) => {
    const norm = normalizePlaceName(d.name);
    if (!norm) return;
    const arr = batchByNorm.get(norm) || [];
    arr.push(idx);
    batchByNorm.set(norm, arr);
  });

  // Track used IDs inside this batch so conflicting records always get distinct IDs
  const usedIds = new Set<string>();
  const rows: ValidatedImportRow[] = [];

  for (let idx = 0; idx < drafts.length; idx += 1) {
    const rawDraft = drafts[idx];
    const draft: LocalPlaceDraft = {
      ...rawDraft,
      googleMapsUrl: sanitizeHttpsMapsUrl(rawDraft.googleMapsUrl),
    };
    const rowKey = `row_${idx}`;
    const issues: ImportIssueCode[] = [];
    const warnings: string[] = [];
    const conflictWithKeys: string[] = [];

    const excl = isExcludedPlaceName(draft.name);
    if (excl.excluded) {
      rows.push({
        rowKey,
        draft,
        computedId: makeLocalPlaceId(draft.name),
        excluded: true,
        excludeReason: excl.reason,
        issues: excl.code ? [excl.code] : ['EXCLUDED_POLICY'],
        warnings: [excl.reason],
        skipByDefault: true,
        conflictWithKeys: [],
      });
      continue;
    }

    byCategory[draft.category] = (byCategory[draft.category] || 0) + 1;

    if (rawDraft.googleMapsUrl && !draft.googleMapsUrl) {
      issues.push('INVALID_MAPS_URL');
      warnings.push('Dropped unsafe or non-HTTPS Maps URL.');
    }

    const hasAnyCoord = draft.latitude !== null || draft.longitude !== null;
    const coordsValid = isValidCoordPair(draft.latitude, draft.longitude);
    if (!hasAnyCoord) {
      issues.push('MISSING_COORDS');
      warnings.push('No coordinates supplied — will remain UNVERIFIED and hidden from search.');
      draft.verificationStatus = draft.verificationStatus === 'NEEDS_REVIEW' ? 'NEEDS_REVIEW' : 'UNVERIFIED';
      draft.confidenceLevel = 'LOW';
      draft.geometryType = 'unknown';
    } else if (!coordsValid) {
      issues.push('INVALID_COORDS');
      warnings.push('Invalid latitude/longitude range — cleared to null and marked NEEDS_REVIEW.');
      draft.latitude = null;
      draft.longitude = null;
      draft.verificationStatus = 'NEEDS_REVIEW';
      draft.confidenceLevel = 'LOW';
      draft.geometryType = 'unknown';
    } else if (!isWithinNowsheraBounds(draft.latitude as number, draft.longitude as number)) {
      issues.push('OUTSIDE_NOWSHERA');
      warnings.push('Coordinates fall outside typical Nowshera bounds — flagged NEEDS_REVIEW.');
      draft.verificationStatus = 'NEEDS_REVIEW';
    }

    if (draft.isApprox && coordsValid) {
      issues.push('APPROXIMATE_COORDS');
      warnings.push('Marked as approximate coordinates.');
      if (draft.confidenceLevel === 'HIGH') draft.confidenceLevel = 'MEDIUM';
    }

    // Check internal batch duplicates / conflicts
    const norm = normalizePlaceName(draft.name);
    const sameNormIndices = batchByNorm.get(norm) || [];
    let isConflictInBatch = false;
    let isDupInBatch = false;
    let conflictSeq = 0;

    if (sameNormIndices.length > 1) {
      conflictSeq = sameNormIndices.indexOf(idx) + 1;
      for (const otherIdx of sameNormIndices) {
        if (otherIdx === idx) continue;
        const other = drafts[otherIdx];
        if (coordsValid && isValidCoordPair(other.latitude, other.longitude)) {
          const dist = computeDistanceMeters(
            draft.latitude as number,
            draft.longitude as number,
            other.latitude as number,
            other.longitude as number,
          );
          if (dist >= 250) {
            isConflictInBatch = true;
            conflictWithKeys.push(`row_${otherIdx}`);
            warnings.push(
              `Conflicting coordinates with row #${otherIdx + 1} (${Math.round(dist)}m apart) — kept separate as NEEDS_REVIEW.`,
            );
          } else if (dist < 120 && otherIdx < idx) {
            isDupInBatch = true;
            warnings.push(`Near-duplicate of row #${otherIdx + 1} (${Math.round(dist)}m apart).`);
          }
        } else if (otherIdx < idx && !coordsValid && !isValidCoordPair(other.latitude, other.longitude)) {
          isDupInBatch = true;
          warnings.push(`Duplicate name of row #${otherIdx + 1} (both missing coordinates).`);
        } else if (otherIdx !== idx) {
          isConflictInBatch = true;
          conflictWithKeys.push(`row_${otherIdx}`);
          warnings.push(`Same name as row #${otherIdx + 1} with different coordinate presence — kept separate.`);
        }
      }
    }

    if (isConflictInBatch) {
      issues.push('CONFLICT_COORDS_IN_BATCH');
      draft.verificationStatus = 'NEEDS_REVIEW';
      draft.confidenceLevel = 'LOW';
    } else if (isDupInBatch) {
      issues.push('DUPLICATE_IN_BATCH');
    }

    // Generate deterministic, conflict-safe ID
    let computedId = draft.id
      ? slugifyPlaceId(draft.id)
      : isConflictInBatch && conflictSeq > 0
        ? makeLocalPlaceId(draft.name, `entry_${conflictSeq}`)
        : makeLocalPlaceId(draft.name);
    if (!computedId.startsWith('lp_') && !draft.id) {
      computedId = `lp_${computedId}`;
    }
    let attempt = 2;
    while (usedIds.has(computedId)) {
      computedId = makeLocalPlaceId(draft.name, `v${attempt}`);
      attempt += 1;
    }
    usedIds.add(computedId);

    // Check against existing Firestore records
    const existingByIdHit = existingById.get(computedId);
    const existingNormHits = existingByNorm.get(norm) || [];
    let existingMatchId: string | undefined;
    let existingMatchStatus: LocalPlaceVerificationStatus | undefined;

    if (existingByIdHit) {
      existingMatchId = existingByIdHit.id;
      existingMatchStatus = existingByIdHit.verificationStatus;
      if (existingByIdHit.verificationStatus === 'FIELD_VERIFIED') {
        issues.push('EXISTING_VERIFIED_PROTECTED');
        warnings.push('Matches an existing FIELD_VERIFIED record — protected from overwrite during batch import.');
      } else {
        issues.push('DUPLICATE_EXISTING');
        warnings.push(`Matches existing record "${existingByIdHit.name}" (${existingByIdHit.verificationStatus}).`);
      }
      if (
        coordsValid &&
        isValidCoordPair(existingByIdHit.latitude, existingByIdHit.longitude)
      ) {
        const dist = computeDistanceMeters(
          draft.latitude as number,
          draft.longitude as number,
          existingByIdHit.latitude as number,
          existingByIdHit.longitude as number,
        );
        if (dist >= 250) {
          issues.push('CONFLICT_COORDS_EXISTING');
          warnings.push(
            `Coordinates differ by ${Math.round(dist)}m from existing record — flagged NEEDS_REVIEW.`,
          );
          if (existingByIdHit.verificationStatus !== 'FIELD_VERIFIED') {
            draft.verificationStatus = 'NEEDS_REVIEW';
          }
        }
      }
    } else if (existingNormHits.length > 0 && !isConflictInBatch) {
      const hit = existingNormHits[0];
      existingMatchId = hit.id;
      existingMatchStatus = hit.verificationStatus;
      if (coordsValid && isValidCoordPair(hit.latitude, hit.longitude)) {
        const dist = computeDistanceMeters(
          draft.latitude as number,
          draft.longitude as number,
          hit.latitude as number,
          hit.longitude as number,
        );
        if (dist >= 250) {
          issues.push('CONFLICT_COORDS_EXISTING');
          draft.verificationStatus = 'NEEDS_REVIEW';
          warnings.push(
            `Conflicts with existing "${hit.name}" (${Math.round(dist)}m apart) — kept separate as NEEDS_REVIEW.`,
          );
        } else {
          issues.push(hit.verificationStatus === 'FIELD_VERIFIED' ? 'EXISTING_VERIFIED_PROTECTED' : 'DUPLICATE_EXISTING');
          warnings.push(
            hit.verificationStatus === 'FIELD_VERIFIED'
              ? `Close to existing FIELD_VERIFIED "${hit.name}" (${Math.round(dist)}m) — skipped by default.`
              : `Close to existing "${hit.name}" (${Math.round(dist)}m).`,
          );
        }
      } else {
        issues.push('DUPLICATE_EXISTING');
        warnings.push(`Name already exists as "${hit.name}" (${hit.verificationStatus}).`);
      }
    }

    // Active/searchable flag is ONLY enabled when explicitly approved as FIELD_VERIFIED AND valid coords AND no conflict
    const hasConflict =
      issues.includes('CONFLICT_COORDS_IN_BATCH') || issues.includes('CONFLICT_COORDS_EXISTING');
    draft.isActive =
      !hasConflict &&
      coordsValid &&
      !issues.includes('OUTSIDE_NOWSHERA') &&
      draft.verificationStatus === 'FIELD_VERIFIED' &&
      Boolean(draft.isActive);

    const skipByDefault =
      issues.includes('EXISTING_VERIFIED_PROTECTED') || issues.includes('DUPLICATE_IN_BATCH');

    rows.push({
      rowKey,
      draft,
      computedId,
      excluded: false,
      excludeReason: '',
      issues,
      warnings,
      skipByDefault,
      existingMatchId,
      existingMatchStatus,
      conflictWithKeys,
    });
  }

  return {
    rows,
    totalExtracted: rows.length,
    byCategory,
    readyToImport: rows.filter((r) => !r.excluded && !r.skipByDefault).length,
    missingCoords: rows.filter((r) => r.issues.includes('MISSING_COORDS')).length,
    invalidCoords: rows.filter((r) => r.issues.includes('INVALID_COORDS')).length,
    outsideNowshera: rows.filter((r) => r.issues.includes('OUTSIDE_NOWSHERA')).length,
    approximateCount: rows.filter((r) => r.issues.includes('APPROXIMATE_COORDS')).length,
    duplicatesCount: rows.filter(
      (r) => r.issues.includes('DUPLICATE_IN_BATCH') || r.issues.includes('DUPLICATE_EXISTING'),
    ).length,
    conflictsCount: rows.filter(
      (r) => r.issues.includes('CONFLICT_COORDS_IN_BATCH') || r.issues.includes('CONFLICT_COORDS_EXISTING'),
    ).length,
    excludedCount: rows.filter((r) => r.excluded).length,
    protectedVerifiedCount: rows.filter((r) => r.issues.includes('EXISTING_VERIFIED_PROTECTED')).length,
  };
}

/**
 * Finds duplicate names and conflicting coordinates inside the stored localPlaces database.
 */
export function findDuplicatesAndConflicts(places: LocalPlaceRecord[]): LocalPlaceConflictGroup[] {
  const byNorm = new Map<string, LocalPlaceRecord[]>();
  for (const p of places) {
    const norm = normalizePlaceName(p.name);
    if (!norm) continue;
    const arr = byNorm.get(norm) || [];
    arr.push(p);
    byNorm.set(norm, arr);
  }
  const groups: LocalPlaceConflictGroup[] = [];
  for (const [norm, list] of byNorm.entries()) {
    if (list.length < 2) continue;
    let maxDist: number | null = null;
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        if (
          isValidCoordPair(list[i].latitude, list[i].longitude) &&
          isValidCoordPair(list[j].latitude, list[j].longitude)
        ) {
          const d = computeDistanceMeters(
            list[i].latitude as number,
            list[i].longitude as number,
            list[j].latitude as number,
            list[j].longitude as number,
          );
          maxDist = maxDist === null ? d : Math.max(maxDist, d);
        }
      }
    }
    groups.push({
      normalizedName: norm,
      label: list[0].name,
      reason: maxDist !== null && maxDist >= 250 ? 'CONFLICTING_COORDS' : 'NEAR_DUPLICATE',
      distanceMeters: maxDist !== null ? Math.round(maxDist) : null,
      placeIds: list.map((p) => p.id),
    });
  }
  return groups;
}

// Names extracted strictly from CARwaan_Locality_Coverage_List_Revised_16ef8c8f.pdf (in workspace).
// NO coordinates exist in that PDF — kept strictly null & UNVERIFIED until verified research data is uploaded.
const PDF_COVERAGE_LIST_NAMES: Array<{ name: string; locality: string; category: LocalPlaceCategory; notes?: string }> = [
  // Zone A — Hakim Abad side
  { name: 'Riaz Colony, Hakim Abad', locality: 'Hakim Abad', category: 'colony' },
  { name: 'Labour Colony – 352 Family Flats', locality: 'Hakim Abad', category: 'colony' },
  { name: 'Armour Cooperative Housing Society Phase 2, Hakim Abad', locality: 'Hakim Abad', category: 'housing_society' },
  { name: 'A.C. Colony', locality: 'Hakim Abad', category: 'colony', notes: 'Distinct from ASC Colony and ASC Housing Society. Never merge.' },
  { name: 'Mohalla Meetha Khel', locality: 'Nowshera', category: 'neighbourhood' },
  { name: 'Khattak Colony', locality: 'Hakim Abad', category: 'colony' },
  // Zone B — Nowshera city & surrounding
  { name: 'Nowshera City', locality: 'Nowshera', category: 'city' },
  { name: 'Nowshera Cantonment residential area', locality: 'Nowshera Cantt', category: 'neighbourhood' },
  { name: 'Badrashi', locality: 'Nowshera', category: 'neighbourhood' },
  { name: 'Dheri Katti Khel', locality: 'Nowshera', category: 'neighbourhood' },
  // Zone C — ASC side (ASC Colony itself excluded per user instruction; Phase II kept as separate candidates below)
  { name: 'ASC Cooperative Housing Scheme', locality: 'ASC Housing Society', category: 'housing_society' },
  { name: 'ASC Colony Block A', locality: 'ASC Colony', category: 'block' },
  // Zone D — Armour Colony & surrounding
  { name: 'Armour Cooperative Housing Society', locality: 'Armour Colony', category: 'housing_society' },
  { name: 'Armour Colony Phase 1', locality: 'Armour Colony', category: 'phase' },
  { name: 'Armour Colony Phase 2', locality: 'Armour Colony', category: 'phase' },
  { name: 'Armour Colony Phase 4', locality: 'Armour Colony', category: 'phase' },
  { name: 'Armour Colony Commercial Market', locality: 'Armour Colony', category: 'market' },
  // Zone E — Aman Garh side
  { name: 'Aman Garh Colony', locality: 'Aman Garh', category: 'colony' },
  { name: 'Khushhal Kot', locality: 'Aman Garh', category: 'neighbourhood' },
  { name: 'Asgharabad', locality: 'Aman Garh', category: 'neighbourhood' },
  { name: 'Khalil Abad', locality: 'Aman Garh', category: 'neighbourhood' },
  { name: 'Mana Khel', locality: 'Aman Garh', category: 'neighbourhood' },
  { name: 'Bara Khel', locality: 'Aman Garh', category: 'neighbourhood' },
  { name: 'Nawan Killi', locality: 'Aman Garh', category: 'village' },
  { name: 'Shamer Garhi', locality: 'Aman Garh', category: 'neighbourhood' },
];

/**
 * Builds the factual workspace-only seed batch strictly from records present on disk:
 * - 11 OSM-verified localities from src/lib/localities.ts
 * - 3 distinct OSM-verified pilot stops from src/lib/constants.ts (excluding ASC Colony)
 * - Unverified name-only entries from CARwaan_Locality_Coverage_List_Revised_16ef8c8f.pdf (null coords)
 * - Two separate ASC Phase II candidate placeholders from PDF_CANDIDATE_LOCALITIES (null coords, NEEDS_REVIEW)
 * Never fabricates coordinates, Plus Codes, or Google Maps URLs.
 */
export function buildWorkspaceSeedPlaces(): LocalPlaceDraft[] {
  const drafts: LocalPlaceDraft[] = [];

  // 1) OSM-sourced localities from workspace — marked SOURCE_VERIFIED (NOT FIELD_VERIFIED) and kept unpublished until explicitly approved.
  for (const loc of CARWAAN_LOCALITIES) {
    if (PARADISE_CITY_REGEX.test(loc.name)) continue;
    const isRoughOutline = /rough outline/i.test(loc.auditNote || loc.verificationSource || '');
    drafts.push({
      id: `lp_${slugifyPlaceId(loc.id.replace(/^loc-/, ''))}`,
      name: loc.name,
      aliases: loc.altNames || [],
      urduName: loc.nameUr || '',
      romanNames: loc.romanUrduVariants || [],
      category: normalizeCategory(loc.locationType, loc.name),
      city: loc.city || DEFAULT_CITY,
      locality: loc.adminArea || loc.city || DEFAULT_CITY,
      parentLocationId: '',
      phase: '',
      block: '',
      street: '',
      latitude: loc.lat,
      longitude: loc.lng,
      // Do NOT treat rough OSM outlines as verified locality boundaries.
      geometryType:
        !isRoughOutline && loc.boundary?.coordinates?.[0] && loc.boundary.coordinates[0].length >= 3
          ? 'polygon_ref'
          : 'point',
      plusCode: '',
      googleMapsUrl: '',
      source: loc.verificationSource,
      verificationStatus: 'SOURCE_VERIFIED',
      confidenceLevel: loc.approx || isRoughOutline ? 'LOW' : 'MEDIUM',
      notes: loc.auditNote || 'OSM source record — awaiting field/Google Maps verification before publishing.',
      isActive: false,
      isApprox: Boolean(loc.approx || isRoughOutline),
    });
  }

  // 2) Distinct OSM pilot stops (Shobra Chowk, Railway Station, Bus Terminal — skip ASC Colony & duplicates)
  const skipPilotIds = new Set(['asc-colony', 'asc-housing-society', 'nowshera-cantt']);
  for (const lm of PILOT_LANDMARKS) {
    if (skipPilotIds.has(lm.id) || PARADISE_CITY_REGEX.test(lm.name)) continue;
    const isChowk = /chowk/i.test(lm.name);
    drafts.push({
      id: `lp_${slugifyPlaceId(lm.id)}`,
      name: lm.name,
      aliases: isChowk ? ['Shobra Chowk', 'GT Road Chowk'] : [],
      urduName: lm.nameUr,
      romanNames: isChowk
        ? ['shobra chok', 'shobra showk', 'shobra chawk']
        : lm.id === 'nowshera-bus'
          ? ['nowshera bus adda', 'bus stand nowshera']
          : ['nowshera railway station', 'train station nowshera'],
      category: isChowk ? 'chowk' : 'pickup_point',
      city: DEFAULT_CITY,
      locality: 'Nowshera',
      parentLocationId: '',
      phase: '',
      block: '',
      street: '',
      latitude: lm.lat,
      longitude: lm.lng,
      geometryType: 'point',
      plusCode: '',
      googleMapsUrl: '',
      source: 'OpenStreetMap verified pilot stop (src/lib/constants.ts)',
      verificationStatus: 'SOURCE_VERIFIED',
      confidenceLevel: 'MEDIUM',
      notes: 'OSM source pilot landmark/pickup point — awaiting explicit field verification before publishing.',
      isActive: false,
    });
  }

  // 3) Name-only entries from CARwaan_Locality_Coverage_List_Revised_16ef8c8f.pdf (null coords, UNVERIFIED)
  const seenNorm = new Set(drafts.map((d) => normalizePlaceName(d.name)));
  for (const item of PDF_COVERAGE_LIST_NAMES) {
    if (PARADISE_CITY_REGEX.test(item.name)) continue;
    const norm = normalizePlaceName(item.name);
    if (seenNorm.has(norm)) continue;
    seenNorm.add(norm);
    drafts.push({
      id: makeLocalPlaceId(item.name),
      name: item.name,
      aliases: [],
      urduName: '',
      romanNames: [],
      category: item.category,
      city: DEFAULT_CITY,
      locality: item.locality,
      parentLocationId: '',
      phase: '',
      block: '',
      street: '',
      latitude: null,
      longitude: null,
      geometryType: 'unknown',
      plusCode: '',
      googleMapsUrl: '',
      source: 'CARwaan_Locality_Coverage_List_Revised_16ef8c8f.pdf (names only)',
      verificationStatus: item.name === 'A.C. Colony' ? 'NEEDS_REVIEW' : 'UNVERIFIED',
      confidenceLevel: 'LOW',
      notes:
        item.notes ||
        'Imported name only from coverage PDF. Coordinates not supplied — hidden until verified.',
      isActive: false,
    });
  }

  // 4) Keep the two ASC Phase II listings strictly separate as NEEDS_REVIEW placeholders (null coords)
  const phase2Entries = PDF_CANDIDATE_LOCALITIES.filter(
    (c) => c.id === 'pdf-asc-hs-phase-ii-1' || c.id === 'pdf-asc-hs-phase-2-2',
  );
  phase2Entries.forEach((c, idx) => {
    drafts.push({
      id: `lp_asc_housing_society_phase_2_listing_${idx + 1}`,
      name: idx === 0 ? 'ASC Housing Society Phase II (Listing 1)' : 'ASC Housing Society Phase II (Listing 2)',
      aliases: ['ASC Phase II', 'ASC Phase 2'],
      urduName: c.nameUr || '',
      romanNames: ['asc phase 2', 'asc hs phase 2'],
      category: 'phase',
      city: DEFAULT_CITY,
      locality: 'ASC Housing Society',
      parentLocationId: 'lp_asc_housing_society',
      phase: 'Phase II',
      block: '',
      street: '',
      latitude: null,
      longitude: null,
      geometryType: 'unknown',
      plusCode: '',
      googleMapsUrl: '',
      source: c.source,
      verificationStatus: 'NEEDS_REVIEW',
      confidenceLevel: 'LOW',
      notes:
        'Kept strictly separate from the other ASC Phase II listing until conflicting coordinates from the research document are verified.',
      isActive: false,
    });
  });

  return drafts;
}
