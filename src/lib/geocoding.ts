import { PILOT_LANDMARKS } from './constants';
import {
  CARWAAN_LOCALITIES,
  LOCALITY_ZONES,
  isVerifiedLocality,
  type CoverageLocality,
  type RolloutPhase,
} from './localities';
import {
  formatCategoryLabel,
  formatPlaceBreadcrumb,
  formatStatusBadgeLabel,
  isLocalPlaceSearchable,
  mapLocalPlaceCategoryToLocationType,
  sanitizeHttpsMapsUrl,
  type LocalPlaceConfidenceLevel,
  type LocalPlaceRecord,
} from './localPlaces';

export type PlaceSource = 'landmark' | 'locality' | 'photon' | 'nominatim' | 'osm';

export interface AiQueryUnderstanding {
  used: boolean;
  provider: 'groq' | 'local-rules' | 'none';
  status: 'ok' | 'unavailable' | 'rate_limited' | 'disabled';
  originalQuery: string;
  correctedQuery: string;
  locationType: string;
  localityContext: string;
  script: 'en' | 'ur' | 'roman_ur' | 'ps';
  searchTerms: string[];
  ambiguousHint: boolean;
  notes: string;
}

export interface PlaceSuggestion {
  id: string;
  label: string;
  subtitle?: string;
  fullAddress?: string;
  city?: string;
  tehsil?: string;
  district?: string;
  state?: string;
  category?: string;
  locationType?: string;
  lat: number;
  lng: number;
  source: PlaceSource;
  phase?: RolloutPhase;
  verificationStatus?: string;
  verificationSource?: string;
  lastVerifiedDate?: string;
  isVerified?: boolean;
  localPlaceStatus?: 'FIELD_VERIFIED';
  confidenceLevel?: LocalPlaceConfidenceLevel;
  parentPath?: string;
  plusCode?: string;
  googleMapsUrl?: string;
  distanceFromNowsheraKm?: number;
  uncertain?: boolean;
  fallbackStage?: string;
}

export interface SearchPlacesResponse {
  results: PlaceSuggestion[];
  providersUsed: string[];
  providerFailed: boolean;
  ai?: AiQueryUnderstanding;
  ambiguous?: boolean;
  searchStagesUsed?: string[];
  fallbackStage?: string;
}

export interface ReverseGeocodeResult {
  label: string;
  subtitle: string;
  source: 'local' | 'nominatim' | 'photon' | 'coordinates';
}

interface SearchablePlace {
  id: string;
  name: string;
  nameUr: string;
  altNames: string[];
  romanUrduVariants: string[];
  searchText: string;
  subtitleEn: string;
  subtitleUr: string;
  fullAddress: string;
  city?: string;
  tehsil?: string;
  district?: string;
  locationType: string;
  verificationStatus: string;
  verificationSource: string;
  lastVerifiedDate: string;
  lat: number;
  lng: number;
  source: 'landmark' | 'locality';
  phase: RolloutPhase;
  localPlaceStatus?: 'FIELD_VERIFIED';
  confidenceLevel?: LocalPlaceConfidenceLevel;
  parentPath?: string;
  plusCode?: string;
  googleMapsUrl?: string;
  priorityBoost?: number;
}

export function formatLocationTypeLabel(locationType: string | undefined, isUrdu = false): string {
  const t = (locationType || '').toLowerCase();
  const labels: Record<string, [string, string]> = {
    housing_society: ['Society', 'سوسائٹی'],
    colony: ['Colony', 'کالونی'],
    chowk: ['Chowk', 'چوک'],
    road: ['Road', 'روڈ'],
    station: ['Station', 'اسٹیشن'],
    suburb: ['Area', 'علاقہ'],
    neighbourhood: ['Locality', 'محلہ'],
    village: ['Town', 'قصبہ'],
    city: ['City', 'شہر'],
    town: ['Town', 'قصبہ'],
    landmark: ['Landmark', 'مقام'],
    market: ['Market', 'بازار'],
    education: ['Education', 'تعلیم'],
    hospital: ['Hospital', 'ہسپتال'],
    mosque: ['Mosque', 'مسجد'],
    shop: ['Shop', 'دکان'],
    other: ['Place', 'جگہ'],
  };
  const pair = labels[t];
  if (!pair) return '';
  return isUrdu ? pair[1] : pair[0];
}

const NOWSHERA_REF = { lat: 34.001, lng: 71.984 };
const CLIENT_CACHE_TTL_MS = 10 * 60_000;
const clientSearchCache = new Map<string, { data: SearchPlacesResponse; expiresAt: number }>();
const clientReverseCache = new Map<string, { data: ReverseGeocodeResult; expiresAt: number }>();

function buildPlaceEntry(loc: CoverageLocality): SearchablePlace {
  const zoneMeta = LOCALITY_ZONES[loc.zone] || LOCALITY_ZONES.custom;
  const altList = Array.isArray(loc.altNames) ? loc.altNames.filter(Boolean) : [];
  const romanList = Array.isArray(loc.romanUrduVariants) ? loc.romanUrduVariants.filter(Boolean) : [];
  const adminParts = [loc.city, loc.tehsil, loc.district].filter(Boolean);
  const verifiedLabelEn =
    loc.verificationStatus === 'needs_admin_verification'
      ? 'Needs pin check'
      : loc.verificationStatus === 'verified_osm'
        ? 'Verified (OSM)'
        : loc.verificationStatus === 'verified_google_ref'
          ? 'Verified (Google ref)'
          : 'CARwaan verified';
  const verifiedLabelUr =
    loc.verificationStatus === 'needs_admin_verification'
      ? 'پن تصدیق درکار'
      : loc.verificationStatus === 'verified_osm'
        ? 'تصدیق شدہ (OSM)'
        : loc.verificationStatus === 'verified_google_ref'
          ? 'تصدیق شدہ (حوالہ)'
          : 'کاروان تصدیق شدہ';
  const cityLabel = loc.city || 'Nowshera';
  const subtitleEn =
    adminParts.length > 0
      ? `${loc.adminArea ? `${loc.adminArea}, ` : ''}${cityLabel} · ${verifiedLabelEn}`
      : `${zoneMeta.en} · ${verifiedLabelEn}`;
  const subtitleUr =
    adminParts.length > 0
      ? `${cityLabel === 'Nowshera' ? 'نوشہرہ' : cityLabel} · ${verifiedLabelUr}`
      : `${zoneMeta.ur} · ${verifiedLabelUr}`;
  const locType = loc.locationType || 'neighbourhood';
  return {
    id: loc.id,
    name: loc.name,
    nameUr: loc.nameUr || loc.name,
    altNames: altList,
    romanUrduVariants: romanList,
    searchText: [
      loc.name,
      loc.nameUr || '',
      ...altList,
      ...romanList,
      locType.replace('_', ' '),
      zoneMeta.en,
      zoneMeta.ur,
      loc.adminArea || '',
      cityLabel,
      loc.tehsil || 'Nowshera',
      loc.district || 'Nowshera',
      `phase ${loc.phase}`,
    ]
      .join(' ')
      .toLowerCase(),
    subtitleEn,
    subtitleUr,
    fullAddress: `${loc.name}${loc.adminArea ? `, ${loc.adminArea}` : ''}, ${cityLabel}, Khyber Pakhtunkhwa, Pakistan`,
    city: cityLabel,
    tehsil: loc.tehsil || 'Nowshera',
    district: loc.district || 'Nowshera',
    locationType: locType,
    verificationStatus: loc.verificationStatus,
    verificationSource: loc.verificationSource,
    lastVerifiedDate: loc.lastVerifiedDate,
    lat: loc.lat,
    lng: loc.lng,
    source: 'locality',
    phase: loc.phase,
  };
}

const LANDMARK_META: Record<
  string,
  { romanUrdu: string[]; locationType: string; verificationSource: string }
> = {
  'asc-housing-society': {
    romanUrdu: ['a s c housing society', 'asc society', 'asc hs', 'asc housng'],
    locationType: 'housing_society',
    verificationSource: 'OpenStreetMap nodes 3248777067, 2781572271, 8987768317',
  },
  'nowshera-cantt': {
    romanUrdu: ['naushera kant', 'nowshera kant', 'cantt', 'chawni'],
    locationType: 'suburb',
    verificationSource: 'OpenStreetMap way 319122478',
  },
  'shobra-chowk': {
    romanUrdu: ['shobra chok', 'shobra showk', 'shobra chawk', 'gt road chowk'],
    locationType: 'chowk',
    verificationSource: 'OpenStreetMap verified junction (G.T. Road, Nowshera)',
  },
  'nowshera-junction': {
    romanUrdu: ['railway station', 'train station', 'nowshera station', 'junction'],
    locationType: 'station',
    verificationSource: 'OpenStreetMap Nowshera Junction Railway Station',
  },
  'nowshera-bus': {
    romanUrdu: ['bus adda', 'bus stand', 'nowshera adda', 'terminal'],
    locationType: 'station',
    verificationSource: 'OpenStreetMap Nowshera Bus Terminal',
  },
};

const BUILTIN_PLACES: SearchablePlace[] = [
  ...PILOT_LANDMARKS.filter((lm) => lm.id !== 'asc-colony').map((lm) => {
    const meta = LANDMARK_META[lm.id] || {
      romanUrdu: [],
      locationType: 'landmark',
      verificationSource: 'CARwaan verified pilot stop',
    };
    return {
      id: `lm-${lm.id}`,
      name: lm.name,
      nameUr: lm.nameUr,
      altNames: [],
      romanUrduVariants: meta.romanUrdu,
      searchText: `${lm.name} ${lm.nameUr} ${meta.romanUrdu.join(' ')} ${meta.locationType} pilot stop nowshera`.toLowerCase(),
      subtitleEn: `Nowshera · Verified stop`,
      subtitleUr: `نوشہرہ · تصدیق شدہ اسٹاپ`,
      fullAddress: `${lm.name}, Nowshera, Khyber Pakhtunkhwa, Pakistan`,
      city: 'Nowshera',
      tehsil: 'Nowshera',
      district: 'Nowshera',
      locationType: meta.locationType,
      verificationStatus: 'verified_osm',
      verificationSource: meta.verificationSource,
      lastVerifiedDate: '2026-12-27',
      lat: lm.lat,
      lng: lm.lng,
      source: 'landmark' as const,
      phase: 1 as RolloutPhase,
    };
  }),
  ...CARWAAN_LOCALITIES.map(buildPlaceEntry),
];

// Dynamically updated whenever verified admin-managed localities or localPlaces load from Firestore
let customPlaces: SearchablePlace[] = [];
let localDatabasePlaces: SearchablePlace[] = [];

function buildLocalPlaceEntry(
  p: LocalPlaceRecord,
  byId: Map<string, LocalPlaceRecord>,
): SearchablePlace {
  const lat = p.latitude as number;
  const lng = p.longitude as number;
  const parentPath = formatPlaceBreadcrumb(p, byId);
  const statusLabelEn = formatStatusBadgeLabel(p.verificationStatus, false);
  const statusLabelUr = formatStatusBadgeLabel(p.verificationStatus, true);
  const categoryEn = formatCategoryLabel(p.category, false);
  const categoryUr = formatCategoryLabel(p.category, true);
  const cityLabel = p.city || 'Nowshera';
  const subtitleEn = [parentPath || cityLabel, categoryEn, statusLabelEn].filter(Boolean).join(' · ');
  const subtitleUr = [categoryUr, statusLabelUr].filter(Boolean).join(' · ');
  const safeStatus: 'FIELD_VERIFIED' = 'FIELD_VERIFIED';

  return {
    id: p.id,
    name: p.name,
    nameUr: p.urduName || p.name,
    altNames: p.aliases || [],
    romanUrduVariants: p.romanNames || [],
    searchText: [
      p.name,
      p.urduName || '',
      ...(p.aliases || []),
      ...(p.romanNames || []),
      p.category.replace(/_/g, ' '),
      categoryEn,
      p.locality || '',
      p.phase || '',
      p.block || '',
      p.street || '',
      parentPath,
      p.city || 'Nowshera',
      p.plusCode || '',
    ]
      .join(' ')
      .toLowerCase(),
    subtitleEn,
    subtitleUr,
    fullAddress: [p.name, parentPath || `${p.locality || ''}${p.locality ? ', ' : ''}${cityLabel}`, 'Khyber Pakhtunkhwa, Pakistan']
      .filter(Boolean)
      .join(', '),
    city: cityLabel,
    tehsil: 'Nowshera',
    district: 'Nowshera',
    locationType: mapLocalPlaceCategoryToLocationType(p.category),
    verificationStatus: safeStatus,
    verificationSource: p.source || 'CARwaan localPlaces database',
    lastVerifiedDate: (p.verifiedAt || '').slice(0, 10),
    lat,
    lng,
    source: 'locality',
    phase: 1 as RolloutPhase,
    localPlaceStatus: safeStatus,
    confidenceLevel: p.confidenceLevel,
    parentPath,
    plusCode: p.plusCode || undefined,
    googleMapsUrl: sanitizeHttpsMapsUrl(p.googleMapsUrl) || undefined,
    priorityBoost: 24,
  };
}

export function setLocalPlacesForSearch(places: LocalPlaceRecord[]): void {
  const byId = new Map(places.map((p) => [p.id, p]));
  localDatabasePlaces = places
    .filter(isLocalPlaceSearchable)
    .map((p) => buildLocalPlaceEntry(p, byId));
  clientSearchCache.clear();
  clientReverseCache.clear();
}

export function setCustomLocalitiesForSearch(localities: CoverageLocality[]): void {
  customPlaces = localities
    .filter(
      (l) =>
        l.isActive !== false &&
        isVerifiedLocality(l) &&
        !/paradise\s*city/i.test(l.name),
    )
    .map(buildPlaceEntry);
  // Invalidate search cache so newly verified localities immediately sync
  clientSearchCache.clear();
  clientReverseCache.clear();
}

function getAllLocalPlaces(extra?: CoverageLocality[]): SearchablePlace[] {
  const activeCustom = extra
    ? extra
        .filter(
          (l) =>
            l.isActive !== false &&
            isVerifiedLocality(l) &&
            !/paradise\s*city/i.test(l.name),
        )
        .map(buildPlaceEntry)
    : customPlaces;

  const combined: SearchablePlace[] = [...localDatabasePlaces];
  const seenIds = new Set(combined.map((p) => p.id));

  const appendIfDistinct = (candidate: SearchablePlace) => {
    if (seenIds.has(candidate.id)) return;
    const candName = candidate.name.trim().toLowerCase();
    const isNearDup = combined.some(
      (existing) =>
        existing.name.trim().toLowerCase() === candName &&
        roughDistKm(existing.lat, existing.lng, candidate.lat, candidate.lng) < 0.08,
    );
    if (isNearDup) return;
    seenIds.add(candidate.id);
    combined.push(candidate);
  };

  activeCustom.forEach(appendIfDistinct);
  BUILTIN_PLACES.forEach(appendIfDistinct);
  return combined;
}

function roughDistKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeQueryToken(tok: string): string[] {
  const clean = tok.toLowerCase().trim();
  const variants = new Set<string>([clean]);
  // Common Roman Urdu / Pakistani locality spelling variations
  const swaps: Array<[string, string]> = [
    ['ph', 'f'],
    ['kh', 'k'],
    ['gh', 'g'],
    ['ee', 'i'],
    ['oo', 'u'],
    ['aa', 'a'],
    ['colony', 'calony'],
    ['calony', 'colony'],
    ['madina', 'madeena'],
    ['madeena', 'madina'],
    ['nowshera', 'naushera'],
    ['naushera', 'nowshera'],
    ['garh', 'gar'],
    ['abad', 'abd'],
    ['chowk', 'chok'],
    ['chok', 'chowk'],
    ['showk', 'chowk'],
    ['chawk', 'chowk'],
    ['saib', 'sahib'],
    ['sahib', 'saib'],
    ['cantt', 'kant'],
    ['kant', 'cantt'],
    ['road', 'rd'],
    ['rd', 'road'],
    ['street', 'str'],
    ['str', 'street'],
    ['bazaar', 'bazar'],
    ['bazar', 'bazaar'],
    ['masjid', 'mosque'],
    ['mosque', 'masjid'],
    ['hakimabad', 'hakim abad'],
    ['amangarh', 'aman garh'],
    ['society', 'chs'],
  ];
  for (const [a, b] of swaps) {
    if (clean.includes(a)) variants.add(clean.replace(a, b.toLowerCase()));
  }
  if (/^p\d$/.test(clean)) variants.add(`phase ${clean[1]}`);
  if (clean === 'ii') variants.add('2');
  if (clean === '2') variants.add('ii');
  if (clean === 'i') variants.add('1');
  if (clean === '1') variants.add('i');
  return Array.from(variants);
}

/**
 * Exact lookup against pilot stops, authoritative built-in localities, and active admin-added localities.
 */
export function findLocalPlaceByLabel(
  label: string,
): { lat: number; lng: number; name: string; nameUr: string } | null {
  const clean = label.trim().toLowerCase();
  if (!clean) return null;
  const hit = getAllLocalPlaces().find(
    (p) =>
      p.name.toLowerCase() === clean ||
      p.nameUr === label.trim() ||
      p.altNames.some((alt) => alt.toLowerCase() === clean),
  );
  return hit ? { lat: hit.lat, lng: hit.lng, name: hit.name, nameUr: hit.nameUr } : null;
}

/**
 * Fuzzy lookup used when pre-filling from the assistant draft.
 */
export function findLocalPlaceFuzzy(
  label: string,
): { lat: number; lng: number; name: string; nameUr: string } | null {
  const exact = findLocalPlaceByLabel(label);
  if (exact) return exact;
  const clean = label.trim().toLowerCase();
  if (clean.length < 3) return null;
  const hit = getAllLocalPlaces().find(
    (p) =>
      p.name.toLowerCase().includes(clean) ||
      clean.includes(p.name.toLowerCase()) ||
      p.nameUr.includes(label.trim()) ||
      p.altNames.some((alt) => alt.toLowerCase().includes(clean)),
  );
  return hit ? { lat: hit.lat, lng: hit.lng, name: hit.name, nameUr: hit.nameUr } : null;
}

/**
 * Synchronous instant suggestions from CARwaan's verified localities + admin-added localities.
 */
export function getLocalPlaceSuggestions(
  query: string,
  isUrdu = false,
  extraLocalities?: CoverageLocality[],
): PlaceSuggestion[] {
  const all = getAllLocalPlaces(extraLocalities);
  const raw = query.trim();
  const q = raw.toLowerCase();

  if (!q) {
    const ordered = [...all].sort((a, b) => {
      if (a.source !== b.source && a.phase === 1 && b.phase === 1) {
        return a.source === 'landmark' ? -1 : 1;
      }
      return a.phase - b.phase;
    });
    return ordered.slice(0, 40).map((p) => ({
      id: p.id,
      label: isUrdu ? p.nameUr : p.name,
      subtitle: isUrdu ? p.subtitleUr : p.subtitleEn,
      fullAddress: p.fullAddress,
      city: p.city,
      tehsil: p.tehsil,
      district: p.district,
      locationType: p.locationType,
      verificationStatus: p.verificationStatus,
      verificationSource: p.verificationSource,
      lastVerifiedDate: p.lastVerifiedDate,
      isVerified:
        p.localPlaceStatus === 'FIELD_VERIFIED' ||
        isVerifiedLocality({ verificationStatus: p.verificationStatus }),
      localPlaceStatus: p.localPlaceStatus,
      confidenceLevel: p.confidenceLevel,
      parentPath: p.parentPath,
      plusCode: p.plusCode,
      googleMapsUrl: p.googleMapsUrl,
      lat: p.lat,
      lng: p.lng,
      source: p.source,
      phase: p.phase,
    }));
  }

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ place: SearchablePlace; score: number }> = [];

  for (const p of all) {
    const nameLow = p.name.toLowerCase();
    const matchesAll = tokens.every((tok) => {
      const variants = normalizeQueryToken(tok);
      return variants.some((v) => p.searchText.includes(v));
    });
    if (!matchesAll) continue;

    let score = 0;
    if (nameLow === q || p.nameUr === raw || p.altNames.some((a) => a.toLowerCase() === q)) {
      score += 120;
    } else if (nameLow.startsWith(q) || p.nameUr.startsWith(raw)) {
      score += 75;
    } else if (nameLow.includes(q) || p.nameUr.includes(raw)) {
      score += 50;
    } else if (nameLow.split(/[\s,–()-]+/).some((w) => w.startsWith(tokens[0]))) {
      score += 30;
    } else {
      score += 15;
    }

    score += p.priorityBoost || 0;
    score += (5 - p.phase) * 2;
    if (p.source === 'landmark') score += 1;
    scored.push({ place: p, score });
  }

  scored.sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name));

  return scored.slice(0, 12).map(({ place: p }) => ({
    id: p.id,
    label: isUrdu ? p.nameUr : p.name,
    subtitle: isUrdu ? p.subtitleUr : p.subtitleEn,
    fullAddress: p.fullAddress,
    city: p.city,
    tehsil: p.tehsil,
    district: p.district,
    locationType: p.locationType,
    verificationStatus: p.verificationStatus,
    verificationSource: p.verificationSource,
    lastVerifiedDate: p.lastVerifiedDate,
    isVerified:
      p.localPlaceStatus === 'FIELD_VERIFIED' ||
      isVerifiedLocality({ verificationStatus: p.verificationStatus }),
    localPlaceStatus: p.localPlaceStatus,
    confidenceLevel: p.confidenceLevel,
    parentPath: p.parentPath,
    plusCode: p.plusCode,
    googleMapsUrl: p.googleMapsUrl,
    lat: p.lat,
    lng: p.lng,
    source: p.source,
    phase: p.phase,
  }));
}

/**
 * Multi-source geographic search:
 * 1. CARwaan verified locality database (built-in + admin-added active records)
 * 2. Server-side /api/geocode proxy -> Photon autocomplete (primary) + Nominatim fallback
 * 3. Merge, deduplicate (keeping identical names in different cities distinct), prioritize Nowshera
 */
export async function searchPlacesDetailed(
  query: string,
  isUrdu = false,
  options?: {
    signal?: AbortSignal;
    extraLocalities?: CoverageLocality[];
    biasLat?: number;
    biasLng?: number;
  },
): Promise<SearchPlacesResponse> {
  const localMatches = getLocalPlaceSuggestions(query, isUrdu, options?.extraLocalities);
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return { results: localMatches, providersUsed: ['carwaan'], providerFailed: false };
  }

  const lang = isUrdu ? 'ur' : 'en';
  const biasLat = options?.biasLat ?? NOWSHERA_REF.lat;
  const biasLng = options?.biasLng ?? NOWSHERA_REF.lng;
  const cacheKey = `${lang}|${trimmed.toLowerCase()}|${biasLat.toFixed(2)},${biasLng.toFixed(2)}`;
  const cached = clientSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    const correctedLocal =
      cached.data.ai?.correctedQuery && cached.data.ai.correctedQuery.toLowerCase() !== trimmed.toLowerCase()
        ? getLocalPlaceSuggestions(cached.data.ai.correctedQuery, isUrdu, options?.extraLocalities)
        : [];
    const mergedLocal = mergePlaceSuggestions(localMatches, correctedLocal);
    const remoteToMerge =
      mergedLocal.length > 0 && cached.data.results.every((r) => r.uncertain)
        ? []
        : cached.data.results;
    const merged = mergePlaceSuggestions(mergedLocal, remoteToMerge);
    return {
      results: merged,
      providersUsed: cached.data.providersUsed,
      providerFailed: false,
      ai: cached.data.ai,
      ambiguous: cached.data.ambiguous,
      searchStagesUsed: cached.data.searchStagesUsed,
      fallbackStage: remoteToMerge.length === 0 && mergedLocal.length > 0 ? 'exact' : cached.data.fallbackStage,
    };
  }

  let remoteMatches: PlaceSuggestion[] = [];
  let providersUsed: string[] = ['carwaan'];
  let providerFailed = false;
  let aiInfo: AiQueryUnderstanding | undefined;
  let ambiguous = false;
  let searchStagesUsed: string[] = [];
  let fallbackStage = 'none';

  try {
    const url = new URL('/api/geocode', window.location.origin);
    url.searchParams.set('q', trimmed);
    url.searchParams.set('lang', lang);
    url.searchParams.set('lat', String(biasLat));
    url.searchParams.set('lng', String(biasLng));
    url.searchParams.set('ai', '1');

    const res = await fetch(url.toString(), {
      signal: options?.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      providerFailed = true;
    } else {
      const payload = (await res.json()) as {
        results?: PlaceSuggestion[];
        providersUsed?: string[];
        partialFailure?: boolean;
        ai?: AiQueryUnderstanding;
        ambiguous?: boolean;
        searchStagesUsed?: string[];
        fallbackStage?: string;
      };
      remoteMatches = Array.isArray(payload.results)
        ? payload.results.map((r) => ({ ...r, isVerified: false }))
        : [];
      aiInfo = payload.ai;
      ambiguous = Boolean(payload.ambiguous);
      searchStagesUsed = Array.isArray(payload.searchStagesUsed) ? payload.searchStagesUsed : [];
      fallbackStage = typeof payload.fallbackStage === 'string' ? payload.fallbackStage : 'none';
      if (Array.isArray(payload.providersUsed)) {
        providersUsed = ['carwaan', ...payload.providersUsed];
      }
      if (payload.partialFailure && remoteMatches.length === 0) {
        providerFailed = true;
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    providerFailed = true;
  }

  // Re-match CARwaan verified local DB against Groq-corrected/expanded terms (e.g. Urdu -> English)
  const extraLocalMatches: PlaceSuggestion[] = [];
  if (aiInfo) {
    const candidateTerms = Array.from(
      new Set([aiInfo.correctedQuery, ...(aiInfo.searchTerms || [])].filter((t) => t && t.trim().length >= 2)),
    );
    for (const term of candidateTerms) {
      const cleanedTerm = term.replace(/\bnowshera\b/gi, '').replace(/\s{2,}/g, ' ').trim();
      const hits = [
        ...getLocalPlaceSuggestions(term, isUrdu, options?.extraLocalities),
        ...(cleanedTerm.length >= 2 ? getLocalPlaceSuggestions(cleanedTerm, isUrdu, options?.extraLocalities) : []),
      ];
      extraLocalMatches.push(...hits);
    }
  }

  const allLocal = mergePlaceSuggestions(localMatches, extraLocalMatches);
  // Do not clutter verified local matches with unrelated uncertain category/parent-locality fallbacks
  const filteredRemote =
    allLocal.length > 0 && remoteMatches.length > 0 && remoteMatches.every((r) => r.uncertain)
      ? []
      : remoteMatches;
  const merged = mergePlaceSuggestions(allLocal, filteredRemote);
  const response: SearchPlacesResponse = {
    results: merged,
    providersUsed,
    providerFailed,
    ai: aiInfo,
    searchStagesUsed,
    fallbackStage: filteredRemote.length === 0 && allLocal.length > 0 ? 'exact' : fallbackStage,
    ambiguous:
      ambiguous ||
      (merged.length >= 2 &&
        merged[0].source !== merged[1].source &&
        roughDistKm(merged[0].lat, merged[0].lng, merged[1].lat, merged[1].lng) >= 0.4 &&
        merged[0].label.toLowerCase() === merged[1].label.toLowerCase()),
  };

  if (!providerFailed) {
    if (clientSearchCache.size > 150) {
      const oldest = clientSearchCache.keys().next().value;
      if (oldest) clientSearchCache.delete(oldest);
    }
    clientSearchCache.set(cacheKey, { data: response, expiresAt: Date.now() + CLIENT_CACHE_TTL_MS });
  }

  return response;
}

// OSM erroneously tags node 3248777068 (at ASC Colony, 33.97533, 71.98299) as "A C colony".
// Block remote geocoder results matching "A C colony" within 650m of ASC Colony so verified
// A.C. Colony (far east, south of Hakim Abad) and ASC Colony are never conflated.
const MISTAGGED_AC_COLONY_ANCHOR = { lat: 33.97533, lng: 71.98299 };

function isBlockedRemoteResult(r: PlaceSuggestion): boolean {
  const lbl = r.label.trim().toLowerCase();
  if (/paradise\s*city/i.test(lbl)) return true;
  if (/^a\.?\s*c\.?\s*colony\b/i.test(lbl)) {
    const distKm = roughDistKm(r.lat, r.lng, MISTAGGED_AC_COLONY_ANCHOR.lat, MISTAGGED_AC_COLONY_ANCHOR.lng);
    if (distKm < 0.65) return true;
  }
  return false;
}

function mergePlaceSuggestions(
  localMatches: PlaceSuggestion[],
  remoteMatches: PlaceSuggestion[],
): PlaceSuggestion[] {
  const combined: PlaceSuggestion[] = [...localMatches];
  for (const r of remoteMatches) {
    if (!Number.isFinite(r.lat) || !Number.isFinite(r.lng)) continue;
    if (isBlockedRemoteResult(r)) continue;
    const dup = combined.some((c) => {
      const distKm = roughDistKm(c.lat, c.lng, r.lat, r.lng);
      const sameLabel = c.label.trim().toLowerCase() === r.label.trim().toLowerCase();
      // Only deduplicate identical names when they are physically close; preserve same-name places in different cities
      return (sameLabel && distKm < 0.8) || distKm < 0.08;
    });
    if (!dup) combined.push(r);
  }
  return combined.slice(0, 18);
}

/**
 * Backward-compatible helper returning merged PlaceSuggestion[].
 */
export async function searchPlacesNowshera(query: string, isUrdu = false): Promise<PlaceSuggestion[]> {
  try {
    const res = await searchPlacesDetailed(query, isUrdu);
    return res.results;
  } catch {
    return getLocalPlaceSuggestions(query, isUrdu);
  }
}

/**
 * Honest reverse geocoding:
 * 1. Verified CARwaan locality within 180m
 * 2. Server-side /api/reverse-geocode (Nominatim primary -> Photon fallback)
 * 3. Honest raw coordinates if no name exists
 */
export async function reverseGeocodePointDetailed(
  lat: number,
  lng: number,
  isUrdu = false,
  signal?: AbortSignal,
): Promise<ReverseGeocodeResult> {
  // Check verified CARwaan database within 180m
  let best: { place: SearchablePlace; dist: number } | null = null;
  for (const lm of getAllLocalPlaces()) {
    const dist = Math.hypot((lm.lat - lat) * 111_000, (lm.lng - lng) * 92_000);
    if (!best || dist < best.dist) {
      best = { place: lm, dist };
    }
  }
  if (best && best.dist <= 180) {
    return {
      label: isUrdu ? best.place.nameUr : best.place.name,
      subtitle: isUrdu ? best.place.subtitleUr : best.place.subtitleEn,
      source: 'local',
    };
  }

  const lang = isUrdu ? 'ur' : 'en';
  const cacheKey = `${lang}|${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = clientReverseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const url = new URL('/api/reverse-geocode', window.location.origin);
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lng', String(lng));
    url.searchParams.set('lang', lang);
    const res = await fetch(url.toString(), { signal, headers: { Accept: 'application/json' } });
    if (res.ok) {
      const data = (await res.json()) as {
        label?: string;
        subtitle?: string;
        source?: 'nominatim' | 'photon' | 'coordinates';
      };
      if (data.label) {
        const result: ReverseGeocodeResult = {
          label: data.label.slice(0, 120),
          subtitle: (data.subtitle || '').slice(0, 140),
          source: data.source || 'nominatim',
        };
        if (clientReverseCache.size > 150) {
          const oldest = clientReverseCache.keys().next().value;
          if (oldest) clientReverseCache.delete(oldest);
        }
        clientReverseCache.set(cacheKey, { data: result, expiresAt: Date.now() + CLIENT_CACHE_TTL_MS });
        return result;
      }
    }
  } catch {
    // Honest coordinate fallback below
  }

  return {
    label: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    subtitle: '',
    source: 'coordinates',
  };
}

export async function reverseGeocodePoint(lat: number, lng: number, isUrdu = false): Promise<string> {
  const res = await reverseGeocodePointDetailed(lat, lng, isUrdu);
  return res.label;
}
