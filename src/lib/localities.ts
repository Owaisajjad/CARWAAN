export type LocalityZoneCode = 'A' | 'B' | 'C' | 'D' | 'E' | 'custom';
export type RolloutPhase = 1 | 2 | 3 | 4;

export type VerificationStatus =
  | 'verified_osm'
  | 'verified_google_ref'
  | 'imported_unverified'
  | 'needs_admin_verification'
  | 'rejected';

export type LocalityLabelTier = 'district' | 'city' | 'street';
export type PdfCandidateCategory = 'housing_society' | 'colony_neighbourhood' | 'road_landmark';
export type LocationType =
  | 'city'
  | 'town'
  | 'suburb'
  | 'neighbourhood'
  | 'housing_society'
  | 'colony'
  | 'village'
  | 'station'
  | 'chowk'
  | 'road'
  | 'market'
  | 'education'
  | 'hospital'
  | 'mosque'
  | 'shop'
  | 'landmark'
  | 'other';

export interface GeoJsonPolygonBoundary {
  type: 'Polygon';
  /** Outer ring in GeoJSON [lng, lat] order (closed loop, sourced strictly from verified OSM ways). */
  coordinates: [number, number][][];
}

export interface CoverageLocality {
  id: string;
  name: string;
  nameUr: string;
  zone: LocalityZoneCode;
  phase: RolloutPhase;
  lat: number;
  lng: number;
  approx?: boolean;
  altNames?: string[];
  /** Common Roman Urdu spelling variants for local passenger search (never alters coordinates). */
  romanUrduVariants?: string[];
  /** Structured geographic place type for search filtering and display. */
  locationType?: LocationType;
  city?: string;
  tehsil?: string;
  district?: string;
  adminArea?: string;
  isActive?: boolean;
  isCustom?: boolean;
  /** Optional verified polygon boundary (only populated from real OSM geometry — never invented). */
  boundary?: GeoJsonPolygonBoundary;
  /** Geographic source documenting how these coordinates / boundary were verified. */
  verificationSource: string;
  /** Verification status — automated geocoding and unverified manual edits cannot overwrite or auto-publish. */
  verificationStatus: VerificationStatus;
  /** ISO date string (YYYY-MM-DD) when the record was last verified/audited. */
  lastVerifiedDate: string;
  /** Optional audit note explaining disambiguation or mismatch risks. */
  auditNote?: string;
  /** Zoom visibility tier for non-overlapping geographic labels (never alters coordinates). */
  labelTier?: LocalityLabelTier;
}

/**
 * Candidate geographic reference record listed from Nowshera_map_coordinates.pdf.
 * Kept strictly separated from verified CARWAAN_LOCALITIES and NEVER auto-published.
 * Coordinates remain null whenever source coordinates are unavailable or unverified —
 * never guessed or inferred from a locality name alone.
 */
export interface PdfCandidateRecord {
  id: string;
  name: string;
  nameUr: string;
  category: PdfCandidateCategory;
  zone: LocalityZoneCode;
  city: string;
  district: string;
  /** Null until imported directly from the attached PDF or verified by an admin. */
  candidateLat: number | null;
  candidateLng: number | null;
  /** Always point_only — never synthesize polygons from a single reference coordinate. */
  geometryType: 'point_only';
  verificationStatus: 'imported_unverified';
  source: string;
  importedDate: string;
  /** Optional cross-reference to an already verified record (does NOT merge entries). */
  linkedVerifiedId?: string;
  auditNote: string;
}

/**
 * Unverified or previously misplaced manual locality entries REMOVED from the live map,
 * search index, and booking dropdowns. Stored strictly for admin audit/verification —
 * coordinates are NOT published until verified from a reliable geographic source and
 * explicitly approved by a full administrator.
 */
export interface FlaggedUnverifiedLocality {
  id: string;
  name: string;
  nameUr: string;
  zone: LocalityZoneCode;
  city: string;
  district: string;
  /** Previously stored unverified/misplaced coordinates (audit trail ONLY — never rendered). */
  removedPreviousLat: number | null;
  removedPreviousLng: number | null;
  verificationStatus: 'needs_admin_verification';
  /** Reason the manual record was removed from the live map. */
  verificationSource: string;
  lastVerifiedDate: string;
  auditNote: string;
}

export const LOCALITY_ZONES: Record<
  LocalityZoneCode,
  { en: string; ur: string; phase: RolloutPhase }
> = {
  A: { en: 'Hakim Abad side (East)', ur: 'حکیم آباد سائیڈ', phase: 2 },
  B: { en: 'Nowshera City & Cantonment', ur: 'نوشہرہ سٹی اور کینٹ', phase: 3 },
  C: { en: 'ASC Colony & ASC Housing Society', ur: 'اے ایس سی کالونی و ہاؤسنگ سوسائٹی', phase: 1 },
  D: { en: 'Armour Colony (awaiting verification)', ur: 'آرمر کالونی (تصدیق زیرِ التواء)', phase: 1 },
  E: { en: 'Aman Garh side (West)', ur: 'امان گڑھ سائیڈ', phase: 4 },
  custom: { en: 'CARwaan verified locality', ur: 'کاروان کا تصدیق شدہ علاقہ', phase: 1 },
};

export const LOCALITY_AUDIT_DATE = '2026-12-27';

/**
 * Helper: strictly check whether a locality record is verified and safe to publish on the map.
 */
export function isVerifiedLocality(loc: { verificationStatus?: string } | null | undefined): boolean {
  return (
    loc?.verificationStatus === 'verified_osm' ||
    loc?.verificationStatus === 'verified_google_ref'
  );
}

/**
 * VERIFIED Nowshera locality records ONLY (audited 2026-12-27 against live OpenStreetMap
 * Overpass API + user-supplied Google Maps reference screenshot).
 *
 * Rules strictly enforced:
 * 1. Zero unverified/guessed manual labels or fabricated boundaries appear in this array.
 * 2. ASC Colony (33.97533, 71.98299), ASC Housing Society (33.98762, 72.00109), and
 *    A.C. Colony (flagged unverified below) are NEVER treated as interchangeable.
 * 3. Polygon boundaries are included ONLY where verified OSM landuse=residential ways exist
 *    (Labour Colony Old, Akramabad, Khat Kalay, Nowshera Cantt, Ashor Abad).
 * 4. Paradise City Nowshera is permanently excluded.
 * 5. Never infer coordinates from a locality's name alone.
 */
export const CARWAAN_LOCALITIES: CoverageLocality[] = [
  // =========================================================================
  // A. Hakim Abad side (East)
  // =========================================================================
  {
    id: 'loc-hakim-abad',
    name: 'Hakim Abad',
    nameUr: 'حکیم آباد',
    altNames: ['Hakeemabad', 'Hakeem Abad'],
    romanUrduVariants: ['hakeem abad', 'hakimabad', 'hakeemabad'],
    locationType: 'village',
    zone: 'A',
    phase: 2,
    lat: 34.01134,
    lng: 72.03072,
    city: 'Nowshera',
    tehsil: 'Nowshera',
    district: 'Nowshera',
    adminArea: 'East Nowshera',
    verificationSource: 'OpenStreetMap way 589642932 (Hakeemabad, place=village) + Google Maps ref',
    verificationStatus: 'verified_osm',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    labelTier: 'district',
  },
  {
    id: 'loc-labour-colony-old',
    name: 'Labour Colony (Old), Hakim Abad',
    nameUr: 'لیبر کالونی (پرانی)، حکیم آباد',
    romanUrduVariants: ['labor colony', 'labour calony', 'purani labour colony'],
    locationType: 'colony',
    zone: 'A',
    phase: 2,
    lat: 34.01507,
    lng: 72.03331,
    city: 'Nowshera',
    tehsil: 'Nowshera',
    district: 'Nowshera',
    adminArea: 'Hakim Abad',
    verificationSource: 'OpenStreetMap way 647159276 (landuse=residential)',
    verificationStatus: 'verified_osm',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    boundary: {
      type: 'Polygon',
      coordinates: [
        [
          [72.03274, 34.01339],
          [72.03349, 34.01333],
          [72.03367, 34.01402],
          [72.03384, 34.01471],
          [72.03391, 34.01532],
          [72.03399, 34.01614],
          [72.03408, 34.01661],
          [72.0334, 34.01667],
          [72.0334, 34.0168],
          [72.03325, 34.01678],
          [72.03279, 34.01647],
          [72.0326, 34.01642],
          [72.03255, 34.01614],
          [72.03255, 34.01552],
          [72.03254, 34.01516],
          [72.03256, 34.01467],
          [72.03256, 34.01432],
          [72.03263, 34.01392],
          [72.03271, 34.01351],
          [72.03274, 34.01339],
        ],
      ],
    },
  },

  // =========================================================================
  // B. Nowshera City & Cantonment
  // =========================================================================
  {
    id: 'loc-nowshera-city',
    name: 'Nowshera City',
    nameUr: 'نوشہرہ سٹی',
    altNames: ['Nowshera', 'نوشہرہ'],
    romanUrduVariants: ['naushera', 'nowshera shehar', 'noshera city', 'nowshera kalan'],
    locationType: 'city',
    zone: 'B',
    phase: 3,
    lat: 34.01556,
    lng: 71.98128,
    city: 'Nowshera',
    tehsil: 'Nowshera',
    district: 'Nowshera',
    adminArea: 'North of River Kabul',
    verificationSource: 'OpenStreetMap node 90536341 (place=city, wikidata Q2003745)',
    verificationStatus: 'verified_osm',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    labelTier: 'district',
  },
  {
    id: 'loc-akramabad',
    name: 'Akramabad',
    nameUr: 'اکرم آباد',
    altNames: ['Akram Abad'],
    romanUrduVariants: ['akram abad', 'akramabaad', 'akram abd'],
    locationType: 'neighbourhood',
    zone: 'B',
    phase: 3,
    lat: 34.00494,
    lng: 71.96832,
    city: 'Nowshera',
    tehsil: 'Nowshera',
    district: 'Nowshera',
    adminArea: 'South of River Kabul & N-5',
    verificationSource: 'OpenStreetMap way 319202932 (landuse=residential) + Google Maps ref',
    verificationStatus: 'verified_osm',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    boundary: {
      type: 'Polygon',
      coordinates: [
        [
          [71.96539, 34.00763],
          [71.96437, 34.00635],
          [71.96375, 34.00268],
          [71.96391, 34.00175],
          [71.96859, 34.00175],
          [71.97108, 34.00267],
          [71.97289, 34.00438],
          [71.96879, 34.00614],
          [71.96636, 34.00813],
          [71.96539, 34.00763],
        ],
      ],
    },
  },
  {
    id: 'loc-khat-kalay',
    name: 'Khat Kalay',
    nameUr: 'کھٹ کلے',
    altNames: ['Khat Kalle', 'خٹ کلی'],
    romanUrduVariants: ['khat kalai', 'khat kali', 'khat kale', 'khatkalay'],
    locationType: 'neighbourhood',
    zone: 'B',
    phase: 3,
    lat: 34.00806,
    lng: 71.96072,
    city: 'Nowshera',
    tehsil: 'Nowshera',
    district: 'Nowshera',
    adminArea: 'South of River Kabul, East of Amangarh',
    verificationSource: 'OpenStreetMap way 71937795 (landuse=residential, note: rough OSM outline)',
    verificationStatus: 'verified_osm',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'OSM tags this polygon as a rough outline of the built-up area pending finer mapping.',
    boundary: {
      type: 'Polygon',
      coordinates: [
        [
          [71.96192, 34.00521],
          [71.96173, 34.00523],
          [71.96118, 34.00492],
          [71.96139, 34.0044],
          [71.96326, 34.00373],
          [71.96354, 34.00216],
          [71.96092, 34.0018],
          [71.96079, 34.00236],
          [71.95697, 34.00209],
          [71.95631, 34.00337],
          [71.95485, 34.00509],
          [71.95519, 34.00913],
          [71.95506, 34.01214],
          [71.95489, 34.01431],
          [71.95631, 34.01427],
          [71.95642, 34.01223],
          [71.95805, 34.01225],
          [71.9594, 34.01198],
          [71.96019, 34.0134],
          [71.9627, 34.01203],
          [71.96416, 34.01072],
          [71.96616, 34.00885],
          [71.96659, 34.00846],
          [71.9644, 34.00773],
          [71.9633, 34.00725],
          [71.96249, 34.00709],
          [71.96209, 34.00566],
          [71.96192, 34.00521],
        ],
      ],
    },
  },
  {
    id: 'loc-nowshera-cantt',
    name: 'Nowshera Cantt',
    nameUr: 'نوشہرہ کینٹ',
    altNames: ['Nowshera Cantonment', 'Cantt'],
    romanUrduVariants: ['naushera kant', 'nowshera kant', 'noshera cantt', 'chawni', 'nowshera chawni'],
    locationType: 'suburb',
    zone: 'B',
    phase: 3,
    lat: 34.00217,
    lng: 72.00248,
    city: 'Nowshera',
    tehsil: 'Nowshera',
    district: 'Nowshera',
    adminArea: 'Nowshera Cantonment (South of River Kabul)',
    verificationSource: 'OpenStreetMap way 319122478 (landuse=residential) + Google Maps ref',
    verificationStatus: 'verified_osm',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    labelTier: 'district',
    boundary: {
      type: 'Polygon',
      coordinates: [
        [
          [72.0146, 34.00766],
          [72.01416, 34.00188],
          [72.00872, 34.00119],
          [72.00946, 33.99884],
          [72.00797, 33.99525],
          [71.99731, 33.99192],
          [71.99406, 33.99359],
          [71.99287, 33.99745],
          [71.99149, 34.00032],
          [71.99185, 34.00196],
          [71.9913, 34.0054],
          [71.99036, 34.01039],
          [71.998, 34.01155],
          [72.00241, 34.01231],
          [72.00543, 34.01242],
          [72.01456, 34.01092],
          [72.0146, 34.00766],
        ],
      ],
    },
  },
  {
    id: 'loc-badrashi',
    name: 'Badrashi',
    nameUr: 'بدرشی',
    altNames: ['بد راشي'],
    romanUrduVariants: ['badrashi', 'badarshi', 'badrashee'],
    locationType: 'suburb',
    zone: 'B',
    phase: 3,
    lat: 33.99482,
    lng: 72.0125,
    city: 'Nowshera',
    tehsil: 'Nowshera',
    district: 'Nowshera',
    adminArea: 'East of Nowshera Cantt',
    verificationSource: 'OpenStreetMap node 3248777069 (place=suburb)',
    verificationStatus: 'verified_osm',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
  },

  // =========================================================================
  // C. ASC Housing Society — STRICTLY SEPARATE from ASC Colony & A.C. Colony
  // (loc-asc-colony removed from live map per user request; see FLAGGED_UNVERIFIED_LOCALITIES)
  // =========================================================================
  {
    id: 'loc-asc-housing-society',
    name: 'ASC Housing Society',
    nameUr: 'اے ایس سی ہاؤسنگ سوسائٹی',
    altNames: ['ASC HS', 'ASC Society'],
    romanUrduVariants: ['a s c housing society', 'asc socity', 'asc housng society', 'asc society nowshera'],
    locationType: 'housing_society',
    zone: 'C',
    phase: 1,
    lat: 33.98762,
    lng: 72.00109,
    city: 'Nowshera',
    tehsil: 'Nowshera',
    district: 'Nowshera',
    adminArea: 'South of Nowshera Junction / NE of ASC Colony',
    verificationSource: 'OpenStreetMap nodes 3248777067, 2781572271, 8987768317 + Google Maps ref',
    verificationStatus: 'verified_osm',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote:
      'Distinct entity from ASC Colony (33.97533, 71.98299) and A.C. Colony (flagged unverified, east near Hakim Abad).',
  },

  // =========================================================================
  // E. Aman Garh side (West)
  // =========================================================================
  {
    id: 'loc-aman-garh',
    name: 'Aman Garh',
    nameUr: 'امان گڑھ',
    altNames: ['Amangarh'],
    romanUrduVariants: ['aman gar', 'amangarh', 'amanghar'],
    locationType: 'village',
    zone: 'E',
    phase: 4,
    lat: 34.00599,
    lng: 71.92927,
    city: 'Nowshera',
    tehsil: 'Nowshera',
    district: 'Nowshera',
    adminArea: 'West Nowshera',
    verificationSource: 'OpenStreetMap node 8573263259 (place=village) + Google Maps ref',
    verificationStatus: 'verified_osm',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
  },
  {
    id: 'loc-ashor-abad',
    name: 'Ashor Abad',
    nameUr: 'آشور آباد',
    altNames: ['Ashoor Abad'],
    romanUrduVariants: ['ashorabad', 'ashoorabad', 'ashur abad'],
    locationType: 'neighbourhood',
    zone: 'E',
    phase: 4,
    lat: 34.00422,
    lng: 71.94717,
    city: 'Nowshera',
    tehsil: 'Nowshera',
    district: 'Nowshera',
    adminArea: 'Aman Garh / East of Khushhal',
    verificationSource: 'OpenStreetMap way 319202934 (landuse=residential)',
    verificationStatus: 'verified_osm',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    boundary: {
      type: 'Polygon',
      coordinates: [
        [
          [71.9436, 34.00399],
          [71.94531, 34.00434],
          [71.94711, 34.00434],
          [71.94773, 34.00534],
          [71.94981, 34.00591],
          [71.95085, 34.00683],
          [71.95116, 34.00685],
          [71.95121, 34.00523],
          [71.94978, 34.00498],
          [71.94958, 34.00217],
          [71.95088, 34.00164],
          [71.9478, 34.00159],
          [71.94312, 34.00322],
          [71.9436, 34.00399],
        ],
      ],
    },
  },
  {
    id: 'loc-khushhal-kot',
    name: 'Khushhal Kot',
    nameUr: 'خوشحال کوٹ',
    altNames: ['Khushhal'],
    romanUrduVariants: ['khushal kot', 'khushhal station', 'khushal railway station'],
    locationType: 'station',
    zone: 'E',
    phase: 4,
    lat: 34.00944,
    lng: 71.93883,
    city: 'Nowshera',
    tehsil: 'Nowshera',
    district: 'Nowshera',
    adminArea: 'Aman Garh (Khushhal Railway Station)',
    verificationSource: 'OpenStreetMap node 2432160532 (railway=station, wikidata Q18517084)',
    verificationStatus: 'verified_osm',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
  },
];

/**
 * REMOVED FROM LIVE MAP & SEARCH (26 unverified / removed entries).
 * None of these coordinates are displayed on CARwaan maps or returned by local search.
 * To publish any of these, an admin must supply verified GPS/authoritative coordinates
 * and geographic source via the verification workflow (full admin approval required).
 */
export const FLAGGED_UNVERIFIED_LOCALITIES: FlaggedUnverifiedLocality[] = [
  {
    id: 'loc-asc-colony',
    name: 'ASC Colony',
    nameUr: 'اے ایس سی کالونی',
    zone: 'C',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 33.97533,
    removedPreviousLng: 71.98299,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from live map per user request (previously referenced OSM node 3248777068, which OSM labels "A C colony")',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Removed from live map display. Keep strictly distinct from ASC Housing Society and A.C. Colony. Supply verified field GPS coordinates before re-publishing.',
  },
  {
    id: 'loc-ac-colony',
    name: 'A.C. Colony',
    nameUr: 'اے سی کالونی',
    zone: 'A',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0022,
    removedPreviousLng: 72.0315,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: not present as a verified node/way in OSM (previous value was a visual estimate south of Hakim Abad)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Do NOT substitute OSM node 3248777068 (33.97533, 71.98299), which sits on ASC Colony. Provide verified field GPS or survey coordinates before publishing.',
  },
  {
    id: 'loc-meetha-khel',
    name: 'Mohalla Meetha Khel',
    nameUr: 'محلہ میٹھا خیل',
    zone: 'B',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0118,
    removedPreviousLng: 71.9728,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: not mapped in OSM (originally misplaced ~5.9 km east in Hakim Abad; later visual estimate removed pending exact pin)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Located in Nowshera City north of River Kabul per Google Maps ref — exact street/centroid GPS must be verified before publishing.',
  },
  {
    id: 'loc-shamer-garhi',
    name: 'Shah Mir Garhi',
    nameUr: 'شاہ میر گڑھی',
    zone: 'B',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0218,
    removedPreviousLng: 71.9775,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: not mapped in OSM (originally misplaced ~5.6 km west in Aman Garh; later visual estimate removed pending exact pin)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Located north of River Kabul & Nowshera City per Google Maps ref — exact GPS pin required before publishing.',
  },
  {
    id: 'loc-riaz-colony',
    name: 'Riaz Colony, Hakim Abad',
    nameUr: 'ریاض کالونی، حکیم آباد',
    zone: 'A',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0132,
    removedPreviousLng: 72.0298,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not found in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found. Do not publish guessed coordinates.',
  },
  {
    id: 'loc-labour-colony-352',
    name: 'Labour Colony – 352 Family Flats',
    nameUr: 'لیبر کالونی – 352 فیملی فلیٹس',
    zone: 'A',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0156,
    removedPreviousLng: 72.0371,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not found in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Separate from verified Labour Colony (Old), Hakim Abad (OSM way 647159276). Exact flats pin required.',
  },
  {
    id: 'loc-armour-chs-p2-hakim',
    name: 'Armour Cooperative Housing Society Phase 2, Hakim Abad',
    nameUr: 'آرمر کوآپریٹو ہاؤسنگ سوسائٹی فیز 2، حکیم آباد',
    zone: 'A',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0094,
    removedPreviousLng: 72.0315,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not found in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found. Do not conflate with Armour Colony on the south side.',
  },
  {
    id: 'loc-khattak-colony',
    name: 'Khattak Colony',
    nameUr: 'خٹک کالونی',
    zone: 'A',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0085,
    removedPreviousLng: 72.0289,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not found in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found.',
  },
  {
    id: 'loc-cantt-residential',
    name: 'Nowshera Cantonment residential area',
    nameUr: 'نوشہرہ کینٹونمنٹ رہائشی علاقہ',
    zone: 'B',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 33.9968,
    removedPreviousLng: 71.9998,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: redundant/unverified manual sub-pin inside verified Nowshera Cantt polygon',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Use verified Nowshera Cantt (OSM way 319122478) until a specific sub-area is verified.',
  },
  {
    id: 'loc-dheri-katti-khel',
    name: 'Dheri Katti Khel',
    nameUr: 'ڈھیری کٹی خیل',
    zone: 'B',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0023,
    removedPreviousLng: 72.0354,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not found in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found.',
  },
  {
    id: 'loc-asc-hs-p1',
    name: 'ASC Housing Society Phase I',
    nameUr: 'اے ایس سی ہاؤسنگ سوسائٹی فیز I',
    zone: 'C',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 33.9892,
    removedPreviousLng: 71.9996,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified phase-level pin (not separated in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Use verified ASC Housing Society until Phase I boundary/gate GPS is independently verified.',
  },
  {
    id: 'loc-asc-hs-p2',
    name: 'ASC Housing Society Phase II',
    nameUr: 'اے ایس سی ہاؤسنگ سوسائٹی فیز II',
    zone: 'C',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 33.9728,
    removedPreviousLng: 71.9818,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Verify exact Phase II location vs ASC Colony before publishing.',
  },
  {
    id: 'loc-asc-hs-p2-lower',
    name: 'ASC Housing Society Phase II Lower',
    nameUr: 'اے ایس سی ہاؤسنگ سوسائٹی فیز II لوئر',
    zone: 'C',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 33.9708,
    removedPreviousLng: 71.9802,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found.',
  },
  {
    id: 'loc-asc-chs',
    name: 'ASC Cooperative Housing Scheme',
    nameUr: 'اے ایس سی کوآپریٹو ہاؤسنگ اسکیم',
    zone: 'C',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 33.9741,
    removedPreviousLng: 71.9794,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found. Never treat as interchangeable with ASC Colony or ASC Housing Society.',
  },
  {
    id: 'loc-asc-block-a',
    name: 'ASC Colony Block A',
    nameUr: 'اے ایس سی کالونی بلاک اے',
    zone: 'C',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 33.9768,
    removedPreviousLng: 71.9835,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified block-level manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Exact block pin required before publishing.',
  },
  {
    id: 'loc-armour-chs',
    name: 'Armour Cooperative Housing Society',
    nameUr: 'آرمر کوآپریٹو ہاؤسنگ سوسائٹی',
    zone: 'D',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 33.9737,
    removedPreviousLng: 71.989,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Verify exact Armour Colony coordinates on the ground before publishing.',
  },
  {
    id: 'loc-armour-p1',
    name: 'Armour Colony Phase 1',
    nameUr: 'آرمر کالونی فیز 1',
    zone: 'D',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 33.9754,
    removedPreviousLng: 71.9912,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found.',
  },
  {
    id: 'loc-armour-p2',
    name: 'Armour Colony Phase 2',
    nameUr: 'آرمر کالونی فیز 2',
    zone: 'D',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 33.9724,
    removedPreviousLng: 71.9924,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found.',
  },
  {
    id: 'loc-armour-p4',
    name: 'Armour Colony Phase 4',
    nameUr: 'آرمر کالونی فیز 4',
    zone: 'D',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 33.9706,
    removedPreviousLng: 71.9905,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found.',
  },
  {
    id: 'loc-armour-market',
    name: 'Armour Colony Commercial Market',
    nameUr: 'آرمر کالونی کمرشل مارکیٹ',
    zone: 'D',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 33.9746,
    removedPreviousLng: 71.9886,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found.',
  },
  {
    id: 'loc-aman-garh-colony',
    name: 'Aman Garh Colony',
    nameUr: 'امان گڑھ کالونی',
    zone: 'E',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0044,
    removedPreviousLng: 71.9325,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found. Distinct from verified Aman Garh village node 8573263259.',
  },
  {
    id: 'loc-asgharabad',
    name: 'Asgharabad',
    nameUr: 'اصغر آباد',
    zone: 'E',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0021,
    removedPreviousLng: 71.9394,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found.',
  },
  {
    id: 'loc-khalil-abad',
    name: 'Khalil Abad',
    nameUr: 'خلیل آباد',
    zone: 'E',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0089,
    removedPreviousLng: 71.9441,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found.',
  },
  {
    id: 'loc-mana-khel',
    name: 'Mana Khel',
    nameUr: 'مانا خیل',
    zone: 'E',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0031,
    removedPreviousLng: 71.9248,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found.',
  },
  {
    id: 'loc-bara-khel',
    name: 'Bara Khel',
    nameUr: 'باڑہ خیل',
    zone: 'E',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0072,
    removedPreviousLng: 71.9225,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found.',
  },
  {
    id: 'loc-nawan-killi',
    name: 'Nawan Killi',
    nameUr: 'نواں کلی',
    zone: 'E',
    city: 'Nowshera',
    district: 'Nowshera',
    removedPreviousLat: 34.0102,
    removedPreviousLng: 71.9395,
    verificationStatus: 'needs_admin_verification',
    verificationSource: 'Removed from map: unverified legacy manual entry (not mapped in OSM)',
    lastVerifiedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'No verified geographic source found.',
  },
];

const PDF_MISSING_SOURCE =
  'Nowshera_map_coordinates.pdf (file not attached in workspace — awaiting PDF upload or verified admin coordinates)';

/**
 * Centralized candidate reference dataset for all 24 items named in the
 * Nowshera_map_coordinates.pdf integration brief.
 *
 * Rules strictly enforced:
 * 1. Paradise City is explicitly excluded and NOT imported here.
 * 2. Similarly named records (e.g. Phase II listing 1 vs Phase 2 listing 2, ASC Colony vs
 *    ASC Housing Society vs Armour Colony 2 Park / A.C. Colony 2) are NEVER merged.
 * 3. Every entry is marked `imported_unverified` and kept OFF the live map until verified
 *    by a full administrator with a reliable geographic source.
 * 4. Zero coordinates are fabricated where the PDF attachment was missing.
 * 5. Single reference points NEVER generate polygon boundaries.
 */
export const PDF_CANDIDATE_LOCALITIES: PdfCandidateRecord[] = [
  // Housing societies (11)
  {
    id: 'pdf-asc-housing-society',
    name: 'ASC Housing Society',
    nameUr: 'اے ایس سی ہاؤسنگ سوسائٹی',
    category: 'housing_society',
    zone: 'C',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    linkedVerifiedId: 'loc-asc-housing-society',
    auditNote: 'Existing verified OSM record loc-asc-housing-society (33.98762, 72.00109) kept separate; re-upload PDF to compare table coords.',
  },
  {
    id: 'pdf-asc-hs-phase-ii-1',
    name: 'ASC Housing Society Phase II (listing 1)',
    nameUr: 'اے ایس سی ہاؤسنگ سوسائٹی فیز 2 (لسٹنگ 1)',
    category: 'housing_society',
    zone: 'C',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Kept strictly separate from listing 2. Do not merge without independent coordinate verification.',
  },
  {
    id: 'pdf-asc-hs-phase-2-2',
    name: 'ASC Housing Society Phase 2 (listing 2)',
    nameUr: 'اے ایس سی ہاؤسنگ سوسائٹی فیز 2 (لسٹنگ 2)',
    category: 'housing_society',
    zone: 'C',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Kept strictly separate from listing 1. Do not merge without independent coordinate verification.',
  },
  {
    id: 'pdf-asc-colony',
    name: 'ASC Colony',
    nameUr: 'اے ایس سی کالونی',
    category: 'housing_society',
    zone: 'C',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Distinct from ASC Housing Society and A.C. Colony. loc-asc-colony was removed from the live map per user request and awaits verified coordinates.',
  },
  {
    id: 'pdf-armour-colony',
    name: 'Armour Colony',
    nameUr: 'آرمر کالونی',
    category: 'housing_society',
    zone: 'D',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Awaiting PDF coordinates and independent verification before publishing.',
  },
  {
    id: 'pdf-armour-colony-phase-1',
    name: 'Armour Colony Phase 1',
    nameUr: 'آرمر کالونی فیز 1',
    category: 'housing_society',
    zone: 'D',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Separate from Armour Colony base listing; do not assume identical coordinates.',
  },
  {
    id: 'pdf-armour-coop-hs',
    name: 'Armour Co-op Housing Society',
    nameUr: 'آرمر کوآپریٹو ہاؤسنگ سوسائٹی',
    category: 'housing_society',
    zone: 'D',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Awaiting PDF coordinates and independent verification.',
  },
  {
    id: 'pdf-armour-phase-4-hq',
    name: 'Armour Colony Phase 4 head office',
    nameUr: 'آرمر کالونی فیز 4 ہیڈ آفس',
    category: 'housing_society',
    zone: 'D',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Reference office point only — never draw a Phase 4 boundary from a single coordinate.',
  },
  {
    id: 'pdf-gulberg-model-city',
    name: 'Gulberg Model City',
    nameUr: 'گلبرگ ماڈل سٹی',
    category: 'housing_society',
    zone: 'custom',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Excluded from earlier revised working list; kept hidden pending explicit admin verification.',
  },
  {
    id: 'pdf-satellite-town',
    name: 'Satellite Town',
    nameUr: 'سیٹلائٹ ٹاؤن',
    category: 'housing_society',
    zone: 'custom',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Excluded from earlier revised working list; kept hidden pending explicit admin verification.',
  },
  {
    id: 'pdf-new-city-kaka-sahib',
    name: 'New City (Kaka Sahib Road)',
    nameUr: 'نیو سٹی (کاکا صاحب روڈ)',
    category: 'housing_society',
    zone: 'custom',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Awaiting PDF coordinates and independent verification.',
  },

  // Colonies and neighbourhoods (6)
  {
    id: 'pdf-national-colony-kalan',
    name: 'National Colony, Nowshera Kalan',
    nameUr: 'نیشنل کالونی، نوشہرہ کلاں',
    category: 'colony_neighbourhood',
    zone: 'B',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Awaiting PDF coordinates and independent verification.',
  },
  {
    id: 'pdf-riaz-colony-hakimabad',
    name: 'Riaz Colony, Hakimabad',
    nameUr: 'ریاض کالونی، حکیم آباد',
    category: 'colony_neighbourhood',
    zone: 'A',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Previously removed legacy manual entry — do not restore without verified coordinates.',
  },
  {
    id: 'pdf-labour-colony-family-flats',
    name: 'Labour Colony Family Flats, Hakimabad',
    nameUr: 'لیبر کالونی فیملی فلیٹس، حکیم آباد',
    category: 'colony_neighbourhood',
    zone: 'A',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Distinct from verified Labour Colony (Old) OSM polygon way 647159276.',
  },
  {
    id: 'pdf-railway-colony-hakimabad',
    name: 'Railway Colony, Hakimabad',
    nameUr: 'ریلوے کالونی، حکیم آباد',
    category: 'colony_neighbourhood',
    zone: 'A',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Awaiting PDF coordinates and independent verification.',
  },
  {
    id: 'pdf-armour-colony-2-park',
    name: 'Armour Colony 2 Park (A.C. Colony 2)',
    nameUr: 'آرمر کالونی 2 پارک (اے سی کالونی 2)',
    category: 'colony_neighbourhood',
    zone: 'D',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Park point only; do NOT conflate with ASC Colony or unverified A.C. Colony.',
  },
  {
    id: 'pdf-akram-abad',
    name: 'Akram Abad',
    nameUr: 'اکرم آباد',
    category: 'colony_neighbourhood',
    zone: 'B',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    linkedVerifiedId: 'loc-akramabad',
    auditNote: 'Existing verified OSM polygon loc-akramabad (34.00494, 71.96832) remains active.',
  },

  // Roads and landmarks (7)
  {
    id: 'pdf-gt-road',
    name: 'Grand Trunk Road',
    nameUr: 'جی ٹی روڈ',
    category: 'road_landmark',
    zone: 'B',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Linear corridor — do not assign a single point as the entire road.',
  },
  {
    id: 'pdf-manki-sharif-road',
    name: 'Manki Sharif Road',
    nameUr: 'مانکی شریف روڈ',
    category: 'road_landmark',
    zone: 'C',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Linear corridor — awaiting PDF reference point for verification.',
  },
  {
    id: 'pdf-kaka-sahib-road',
    name: 'Kaka Sahib Road',
    nameUr: 'کاکا صاحب روڈ',
    category: 'road_landmark',
    zone: 'C',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Linear corridor — awaiting PDF reference point for verification.',
  },
  {
    id: 'pdf-mall-road-cantt',
    name: 'Mall Road (Cantonment Board)',
    nameUr: 'مال روڈ (کینٹونمنٹ بورڈ)',
    category: 'road_landmark',
    zone: 'B',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Awaiting PDF coordinates and independent verification.',
  },
  {
    id: 'pdf-shoba-bazar-gt-road',
    name: 'Shoba Bazar, GT Road',
    nameUr: 'شوبہ بازار، جی ٹی روڈ',
    category: 'road_landmark',
    zone: 'B',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Verify distinct position vs Shobra Chowk (G.T. Road) before publishing.',
  },
  {
    id: 'pdf-bus-adda',
    name: 'Bus Adda',
    nameUr: 'بس اڈا',
    category: 'road_landmark',
    zone: 'B',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Verified OSM BUSES ADDA node 3255364760 exists at 34.00481, 71.98604; confirm PDF matches.',
  },
  {
    id: 'pdf-dhq-chungi-stop',
    name: 'DHQ / Chungi Stop',
    nameUr: 'ڈی ایچ کیو / چنگی اسٹاپ',
    category: 'road_landmark',
    zone: 'B',
    city: 'Nowshera',
    district: 'Nowshera',
    candidateLat: null,
    candidateLng: null,
    geometryType: 'point_only',
    verificationStatus: 'imported_unverified',
    source: PDF_MISSING_SOURCE,
    importedDate: LOCALITY_AUDIT_DATE,
    auditNote: 'Awaiting PDF coordinates and independent verification.',
  },
];
