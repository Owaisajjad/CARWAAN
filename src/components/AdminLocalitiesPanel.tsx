import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  MapPin,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  adminDeleteLocality,
  adminSaveLocality,
  subscribeLocalities,
  toMillis,
  type AuditActor,
} from '../lib/firestoreService';
import { formatUserFriendlyError } from '../lib/firebase';
import {
  CARWAAN_LOCALITIES,
  FLAGGED_UNVERIFIED_LOCALITIES,
  LOCALITY_AUDIT_DATE,
  LOCALITY_ZONES,
  PDF_CANDIDATE_LOCALITIES,
  isVerifiedLocality,
  type CoverageLocality,
  type FlaggedUnverifiedLocality,
  type LocalityZoneCode,
  type LocationType,
  type PdfCandidateRecord,
  type VerificationStatus,
} from '../lib/localities';
import { RideMap } from './RideMap';
import { AdminLocalPlacesSection } from './AdminLocalPlacesSection';
import type { AuditLogRecord, CustomLocalityRecord, Language } from '../lib/types';

interface Props {
  uid: string;
  language: Language;
  isFullAdmin: boolean;
  actor?: AuditActor;
  auditLogs?: AuditLogRecord[];
}

const DEFAULT_LAT = 34.0045;
const DEFAULT_LNG = 71.9885;

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function roughDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  return Math.hypot((lat1 - lat2) * 111_000, (lng1 - lng2) * 92_000);
}

function formatStatusLabel(status?: string): string {
  if (status === 'verified_osm') return 'Verified (OSM)';
  if (status === 'verified_google_ref') return 'Verified (Google ref)';
  if (status === 'imported_unverified') return 'Imported / Unverified';
  if (status === 'rejected') return 'Rejected';
  return 'Pending verification';
}

const PDF_CATEGORY_LABELS: Record<PdfCandidateRecord['category'], string> = {
  housing_society: 'Housing society',
  colony_neighbourhood: 'Colony / neighbourhood',
  road_landmark: 'Road / landmark',
};

const LOCATION_TYPE_OPTIONS: Array<{ value: LocationType; label: string }> = [
  { value: 'neighbourhood', label: 'Neighbourhood / Mohalla' },
  { value: 'colony', label: 'Colony' },
  { value: 'housing_society', label: 'Housing Society' },
  { value: 'village', label: 'Village / Town' },
  { value: 'chowk', label: 'Chowk / Intersection' },
  { value: 'road', label: 'Road / Street' },
  { value: 'market', label: 'Market / Mall / Bazaar' },
  { value: 'education', label: 'School / College / University' },
  { value: 'hospital', label: 'Hospital / Clinic' },
  { value: 'mosque', label: 'Mosque / Masjid' },
  { value: 'shop', label: 'Shop / Business' },
  { value: 'station', label: 'Station / Bus Terminal' },
  { value: 'suburb', label: 'Suburb / Cantt Area' },
  { value: 'landmark', label: 'Landmark / Park / Public Bldg' },
  { value: 'city', label: 'City' },
  { value: 'town', label: 'Town' },
  { value: 'other', label: 'Other Place' },
];

function formatLocationCategory(value?: string): string {
  if (!value) return '';
  const hit = LOCATION_TYPE_OPTIONS.find((o) => o.value === value);
  return hit ? hit.label.split(' / ')[0] : value.replace(/_/g, ' ');
}

export const AdminLocalitiesPanel: React.FC<Props> = ({
  uid,
  language,
  isFullAdmin,
  actor,
  auditLogs = [],
}) => {
  const isUrdu = language === 'ur';
  const [viewTab, setViewTab] = useState<'local_places' | 'legacy_audit'>('local_places');
  const [localities, setLocalities] = useState<CustomLocalityRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [saving, setSaving] = useState(false);

  // Form state — always defaults to unpublished pending_verification so nothing auto-publishes
  const [editing, setEditing] = useState<CustomLocalityRecord | null>(null);
  const [targetIdOverride, setTargetIdOverride] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [nameUr, setNameUr] = useState('');
  const [altNamesInput, setAltNamesInput] = useState('');
  const [romanUrduInput, setRomanUrduInput] = useState('');
  const [locationType, setLocationType] = useState<LocationType>('neighbourhood');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Nowshera');
  const [tehsil, setTehsil] = useState('Nowshera');
  const [district, setDistrict] = useState('Nowshera');
  const [zone, setZone] = useState<LocalityZoneCode>('custom');
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus>('needs_admin_verification');
  const [verificationSource, setVerificationSource] = useState('');
  const [lastVerifiedDate, setLastVerifiedDate] = useState(todayIsoDate());
  const [auditNote, setAuditNote] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [publishLive, setPublishLive] = useState(false);
  const [isApprox, setIsApprox] = useState(false);
  const [focusToken, setFocusToken] = useState(0);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [searchFilter, setSearchFilter] = useState('');
  const [verifiedSearch, setVerifiedSearch] = useState('');
  const [flaggedSearch, setFlaggedSearch] = useState('');
  const [pdfSearch, setPdfSearch] = useState('');

  useEffect(() => {
    setLoading(true);
    const unsub = subscribeLocalities(
      (rows) => {
        setLocalities(rows);
        setLoading(false);
      },
      (err) => {
        setErrorMsg(formatUserFriendlyError(err, isUrdu));
        setLoading(false);
      },
    );
    return unsub;
  }, [isUrdu]);

  const parsedLat = latInput.trim() === '' ? NaN : Number(latInput);
  const parsedLng = lngInput.trim() === '' ? NaN : Number(lngInput);
  const coordsValid =
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180 &&
    !(parsedLat === 0 && parsedLng === 0);

  const previewLat = coordsValid ? parsedLat : DEFAULT_LAT;
  const previewLng = coordsValid ? parsedLng : DEFAULT_LNG;

  // Map preview strictly shows ONLY verified active custom localities
  const verifiedCustomForMap = useMemo<CoverageLocality[]>(() => {
    return localities
      .filter(
        (l) =>
          l.isActive !== false &&
          isVerifiedLocality(l) &&
          !/paradise\s*city/i.test(l.name),
      )
      .map((l) => ({
        id: l.id,
        name: l.name,
        nameUr: l.nameUr || l.name,
        zone: l.zone || 'custom',
        phase: 1,
        lat: l.lat,
        lng: l.lng,
        approx: l.isApprox,
        altNames: l.altNames || [],
        romanUrduVariants: l.romanUrduNames || [],
        locationType: l.locationType || 'neighbourhood',
        adminArea: l.address || undefined,
        city: l.city || 'Nowshera',
        tehsil: l.tehsil || 'Nowshera',
        district: l.district || 'Nowshera',
        isActive: true,
        isCustom: true,
        verificationStatus: l.verificationStatus || 'verified_google_ref',
        verificationSource: l.verificationSource || 'Admin-verified locality',
        lastVerifiedDate: l.lastVerifiedDate || '',
        auditNote: l.auditNote,
      }));
  }, [localities]);

  const customById = useMemo(() => new Map(localities.map((l) => [l.id, l])), [localities]);

  const customCounts = useMemo(() => {
    const published = localities.filter((l) => l.isActive && isVerifiedLocality(l)).length;
    const pending = localities.filter(
      (l) => !isVerifiedLocality(l) && l.verificationStatus !== 'rejected',
    ).length;
    return { total: localities.length, published, pending };
  }, [localities]);

  const filteredCustom = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    if (!q) return localities;
    return localities.filter((l) =>
      [l.name, l.nameUr || '', ...(l.altNames || []), l.city, l.district, l.verificationSource || '', l.auditNote || '']
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [localities, searchFilter]);

  const filteredVerified = useMemo(() => {
    const q = verifiedSearch.trim().toLowerCase();
    if (!q) return CARWAAN_LOCALITIES;
    return CARWAAN_LOCALITIES.filter((l) =>
      [l.name, l.nameUr, ...(l.altNames || []), l.adminArea || '', l.verificationSource, l.auditNote || '']
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [verifiedSearch]);

  const filteredFlagged = useMemo(() => {
    const q = flaggedSearch.trim().toLowerCase();
    if (!q) return FLAGGED_UNVERIFIED_LOCALITIES;
    return FLAGGED_UNVERIFIED_LOCALITIES.filter((l) =>
      [l.name, l.nameUr, l.verificationSource, l.auditNote].join(' ').toLowerCase().includes(q),
    );
  }, [flaggedSearch]);

  const filteredPdfCandidates = useMemo(() => {
    const q = pdfSearch.trim().toLowerCase();
    if (!q) return PDF_CANDIDATE_LOCALITIES;
    return PDF_CANDIDATE_LOCALITIES.filter((l) =>
      [l.name, l.nameUr, l.category, l.source, l.auditNote].join(' ').toLowerCase().includes(q),
    );
  }, [pdfSearch]);

  const localityHistory = useMemo(() => {
    return auditLogs
      .filter((log) => log.targetType === 'locality')
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
      .slice(0, 40);
  }, [auditLogs]);

  const isStatusVerified =
    verificationStatus === 'verified_osm' || verificationStatus === 'verified_google_ref';

  const resetForm = () => {
    setEditing(null);
    setTargetIdOverride(null);
    setName('');
    setNameUr('');
    setAltNamesInput('');
    setRomanUrduInput('');
    setLocationType('neighbourhood');
    setAddress('');
    setCity('Nowshera');
    setTehsil('Nowshera');
    setDistrict('Nowshera');
    setZone('custom');
    setLatInput('');
    setLngInput('');
    setVerificationStatus('needs_admin_verification');
    setVerificationSource('');
    setLastVerifiedDate(todayIsoDate());
    setAuditNote('');
    setCorrectionReason('');
    setPublishLive(false);
    setIsApprox(false);
  };

  const handleStartEdit = (loc: CustomLocalityRecord) => {
    setEditing(loc);
    setTargetIdOverride(loc.id);
    setName(loc.name);
    setNameUr(loc.nameUr || '');
    setAltNamesInput((loc.altNames || []).join(', '));
    setRomanUrduInput((loc.romanUrduNames || []).join(', '));
    setLocationType((loc.locationType as LocationType) || 'neighbourhood');
    setAddress(loc.address || '');
    setCity(loc.city || 'Nowshera');
    setTehsil(loc.tehsil || 'Nowshera');
    setDistrict(loc.district || 'Nowshera');
    setZone(loc.zone || 'custom');
    setLatInput(String(loc.lat));
    setLngInput(String(loc.lng));
    const status =
      isFullAdmin && loc.verificationStatus
        ? loc.verificationStatus
        : 'needs_admin_verification';
    setVerificationStatus(status);
    setVerificationSource(loc.verificationSource || '');
    setLastVerifiedDate(loc.lastVerifiedDate || todayIsoDate());
    setAuditNote(loc.auditNote || '');
    setPublishLive(isFullAdmin && loc.isActive === true && isVerifiedLocality(loc));
    setIsApprox(Boolean(loc.isApprox));
    setFocusToken(Date.now());
    setErrorMsg('');
    setSuccessMsg('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleReviewVerified = (loc: CoverageLocality) => {
    const existingOverride = customById.get(loc.id) ?? null;
    if (existingOverride) {
      handleStartEdit(existingOverride);
      return;
    }
    setEditing(null);
    setTargetIdOverride(loc.id);
    setName(loc.name);
    setNameUr(loc.nameUr);
    setAltNamesInput((loc.altNames || []).join(', '));
    setRomanUrduInput((loc.romanUrduVariants || []).join(', '));
    setLocationType(loc.locationType || 'neighbourhood');
    setAddress(loc.adminArea || '');
    setCity(loc.city || 'Nowshera');
    setTehsil(loc.tehsil || 'Nowshera');
    setDistrict(loc.district || 'Nowshera');
    setZone(loc.zone);
    setLatInput(String(loc.lat));
    setLngInput(String(loc.lng));
    setVerificationStatus('needs_admin_verification');
    setVerificationSource(loc.verificationSource);
    setLastVerifiedDate(todayIsoDate());
    setAuditNote(loc.auditNote || '');
    setPublishLive(false);
    setIsApprox(Boolean(loc.approx));
    setFocusToken(Date.now());
    setErrorMsg('');
    setSuccessMsg('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleProposeFlagged = (loc: FlaggedUnverifiedLocality) => {
    const existingOverride = customById.get(loc.id) ?? null;
    if (existingOverride) {
      handleStartEdit(existingOverride);
      return;
    }
    setEditing(null);
    setTargetIdOverride(loc.id);
    setName(loc.name);
    setNameUr(loc.nameUr);
    setAltNamesInput('');
    setRomanUrduInput('');
    setLocationType('neighbourhood');
    setAddress('');
    setCity(loc.city);
    setTehsil(loc.city);
    setDistrict(loc.district);
    setZone(loc.zone);
    // Intentionally leave coordinates blank so admins MUST enter verified GPS/source coordinates
    setLatInput('');
    setLngInput('');
    setVerificationStatus('needs_admin_verification');
    setVerificationSource('');
    setLastVerifiedDate(todayIsoDate());
    setAuditNote(loc.auditNote);
    setCorrectionReason('');
    setPublishLive(false);
    setIsApprox(false);
    setErrorMsg('');
    setSuccessMsg(
      `Enter verified coordinates and a reliable geographic source for "${loc.name}". Previous unverified coordinates were intentionally cleared.`,
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleProposePdfCandidate = (loc: PdfCandidateRecord) => {
    const existingOverride = customById.get(loc.id) ?? null;
    if (existingOverride) {
      handleStartEdit(existingOverride);
      return;
    }
    setEditing(null);
    setTargetIdOverride(loc.id);
    setName(loc.name);
    setNameUr(loc.nameUr);
    setAltNamesInput('');
    setRomanUrduInput('');
    setLocationType(
      loc.category === 'housing_society'
        ? 'housing_society'
        : loc.category === 'road_landmark'
          ? 'landmark'
          : 'colony',
    );
    setAddress('');
    setCity(loc.city);
    setTehsil(loc.city);
    setDistrict(loc.district);
    setZone(loc.zone);
    setLatInput(loc.candidateLat != null ? String(loc.candidateLat) : '');
    setLngInput(loc.candidateLng != null ? String(loc.candidateLng) : '');
    setVerificationStatus('imported_unverified');
    setVerificationSource(loc.source);
    setLastVerifiedDate(todayIsoDate());
    setAuditNote(loc.auditNote);
    setCorrectionReason('');
    setPublishLive(false);
    setIsApprox(false);
    setErrorMsg('');
    setSuccessMsg(
      loc.candidateLat == null
        ? `No PDF coordinates are available yet for "${loc.name}". Enter verified coordinates from the PDF or field GPS before saving.`
        : `Review imported coordinates for "${loc.name}". This record remains unpublished until verified by a full admin.`,
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleMapPick = (lat: number, lng: number) => {
    setLatInput(lat.toFixed(6));
    setLngInput(lng.toFixed(6));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setErrorMsg('Locality name must be at least 2 characters.');
      return;
    }
    if (/paradise\s*city/i.test(cleanName)) {
      setErrorMsg('Paradise City Nowshera is explicitly excluded from CARwaan coverage.');
      return;
    }
    if (!coordsValid) {
      setErrorMsg('Enter valid verified latitude and longitude (or pick on the map). Coordinates cannot be left blank or assumed from name alone.');
      return;
    }

    const effectiveStatus: VerificationStatus = isFullAdmin
      ? verificationStatus
      : 'needs_admin_verification';
    const effectiveVerified =
      effectiveStatus === 'verified_osm' || effectiveStatus === 'verified_google_ref';
    const effectivePublish = isFullAdmin && effectiveVerified ? publishLive : false;

    if (effectiveVerified && verificationSource.trim().length < 5) {
      setErrorMsg('Provide a geographic source (e.g., OSM node/way ID, survey record, or field GPS check) before marking as verified.');
      return;
    }
    if (effectiveVerified && lastVerifiedDate.trim().length < 8) {
      setErrorMsg('Provide a valid last verification date (YYYY-MM-DD).');
      return;
    }
    if ((editing || effectiveVerified || effectiveStatus === 'rejected') && correctionReason.trim().length < 4) {
      setErrorMsg('Enter a brief Correction / Verification Reason (min 4 characters) for the audit history.');
      return;
    }

    const targetId = editing?.id || targetIdOverride || undefined;
    const lowerName = cleanName.toLowerCase();
    const dupBuiltIn = CARWAAN_LOCALITIES.find(
      (b) =>
        b.id !== targetId &&
        b.name.trim().toLowerCase() === lowerName &&
        roughDistanceMeters(b.lat, b.lng, parsedLat, parsedLng) < 120,
    );
    if (dupBuiltIn) {
      setErrorMsg(`"${cleanName}" already exists in verified records near these coordinates. Use "Review" below to propose a correction.`);
      return;
    }
    const dupCustom = localities.find(
      (c) =>
        c.id !== targetId &&
        c.name.trim().toLowerCase() === lowerName &&
        roughDistanceMeters(c.lat, c.lng, parsedLat, parsedLng) < 120,
    );
    if (dupCustom) {
      setErrorMsg(`A record named "${cleanName}" already exists near these coordinates.`);
      return;
    }

    const altNames = altNamesInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 12);
    const romanUrduNames = romanUrduInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 12);

    setSaving(true);
    try {
      await adminSaveLocality({
        id: targetId,
        name: cleanName,
        nameUr: nameUr.trim() || undefined,
        altNames,
        romanUrduNames,
        locationType,
        address: address.trim(),
        lat: parsedLat,
        lng: parsedLng,
        city: city.trim() || 'Nowshera',
        tehsil: tehsil.trim() || 'Nowshera',
        district: district.trim() || 'Nowshera',
        zone,
        isActive: effectivePublish,
        isApprox,
        verificationStatus: effectiveStatus,
        verificationSource: verificationSource.trim(),
        lastVerifiedDate: lastVerifiedDate.trim(),
        auditNote: auditNote.trim(),
        reason: correctionReason.trim() || verificationSource.trim(),
        actor,
        createdByUid: uid,
        existing: editing,
      });
      setSuccessMsg(
        effectivePublish
          ? `Verified and published "${cleanName}". It is now active on the map and search.`
          : `Saved "${cleanName}" as unpublished (${formatStatusLabel(effectiveStatus)}). It will NOT appear on the live map until verified and published by a full admin.`,
      );
      resetForm();
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err, isUrdu));
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatusChange = async (
    loc: CustomLocalityRecord,
    nextStatus: VerificationStatus,
    nextActive: boolean,
  ) => {
    if (!isFullAdmin) return;
    setErrorMsg('');
    setSuccessMsg('');
    const verified = nextStatus === 'verified_osm' || nextStatus === 'verified_google_ref';
    if (verified && (!loc.verificationSource || loc.verificationSource.trim().length < 5)) {
      setErrorMsg(`"${loc.name}" has no geographic source. Click Edit to enter its verification source and date before publishing.`);
      return;
    }
    try {
      await adminSaveLocality({
        id: loc.id,
        name: loc.name,
        nameUr: loc.nameUr,
        altNames: loc.altNames || [],
        romanUrduNames: loc.romanUrduNames || [],
        locationType: loc.locationType,
        address: loc.address || '',
        lat: loc.lat,
        lng: loc.lng,
        city: loc.city,
        tehsil: loc.tehsil,
        district: loc.district,
        zone: loc.zone,
        isActive: verified ? nextActive : false,
        isApprox: loc.isApprox,
        verificationStatus: nextStatus,
        verificationSource: loc.verificationSource || '',
        lastVerifiedDate: verified ? (loc.lastVerifiedDate || todayIsoDate()) : (loc.lastVerifiedDate || ''),
        auditNote: loc.auditNote || '',
        reason:
          nextStatus === 'rejected'
            ? `Rejected unverified record ${loc.name}`
            : nextActive
              ? `Published verified record ${loc.name}`
              : `Unpublished record ${loc.name}`,
        actor,
        createdByUid: uid,
        existing: loc,
      });
      setSuccessMsg(
        verified && nextActive
          ? `"${loc.name}" verified and published to live map.`
          : `"${loc.name}" updated to ${formatStatusLabel(nextStatus)} (hidden from live map).`,
      );
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err, isUrdu));
    }
  };

  const handleDelete = async (loc: CustomLocalityRecord) => {
    if (!isFullAdmin) return;
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await adminDeleteLocality(loc.id, {
        name: loc.name,
        actor,
        reason: `Deleted manual locality record ${loc.name}`,
      });
      if (editing?.id === loc.id) resetForm();
      setConfirmDeleteId(null);
      setSuccessMsg(`Deleted manual record "${loc.name}".`);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err, isUrdu));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-[#14201B] flex items-center gap-2">
            <MapPin className="w-5 h-5 text-[#0E4D3A]" />
            <span>Locality Verification & Geographic Accuracy</span>
          </h2>
          <p className="text-xs text-[#52635B] mt-0.5">
            Only verified records appear on passenger maps and search. Unverified manual submissions stay hidden until a full admin confirms the geographic source and approves publication. Paradise City Nowshera is excluded.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono font-semibold text-[#0E4D3A] bg-[#E7F0EC] border border-[#BBD3C8] rounded-xl px-2.5 py-1.5">
            {CARWAAN_LOCALITIES.length} verified built-in
          </span>
          <span className="text-[11px] font-mono font-semibold text-[#9A5506] bg-[#FEF3C7] border border-[#FCD34D] rounded-xl px-2.5 py-1.5">
            {PDF_CANDIDATE_LOCALITIES.length} PDF candidates
          </span>
          <span className="text-[11px] font-mono font-semibold text-[#9A5506] bg-[#FEF3C7] border border-[#FCD34D] rounded-xl px-2.5 py-1.5">
            {FLAGGED_UNVERIFIED_LOCALITIES.length} removed / flagged
          </span>
          <span className="text-[11px] font-mono font-semibold text-[#14201B] bg-[#F6F8F6] border border-[#DCE3DF] rounded-xl px-2.5 py-1.5">
            {customCounts.published} published custom · {customCounts.pending} pending
          </span>
        </div>
      </div>

      {/* Section Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#DCE3DF] pb-3">
        <button
          type="button"
          onClick={() => setViewTab('local_places')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
            viewTab === 'local_places'
              ? 'bg-[#0E4D3A] text-white border-[#0E4D3A]'
              : 'bg-white text-[#52635B] border-[#DCE3DF] hover:text-[#14201B]'
          }`}
        >
          Local Places Database & Import
        </button>
        <button
          type="button"
          onClick={() => setViewTab('legacy_audit')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
            viewTab === 'legacy_audit'
              ? 'bg-[#0E4D3A] text-white border-[#0E4D3A]'
              : 'bg-white text-[#52635B] border-[#DCE3DF] hover:text-[#14201B]'
          }`}
        >
          Legacy Locality Verification Audit
        </button>
      </div>

      {viewTab === 'local_places' ? (
        <AdminLocalPlacesSection
          uid={uid}
          language={language}
          isFullAdmin={isFullAdmin}
          actor={actor || { uid, name: 'Admin', role: isFullAdmin ? 'admin' : 'dispatcher' }}
        />
      ) : (
      <>
      {errorMsg && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#FCA5A5] px-4 py-2.5 text-xs font-medium text-[#991B1B] flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')} aria-label="Dismiss error">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl bg-[#E7F0EC] border border-[#BBD3C8] px-4 py-2.5 text-xs font-medium text-[#0E4D3A] flex items-center justify-between gap-2">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} aria-label="Dismiss notice">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Verification Form */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-5 bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#14201B]">
              {editing
                ? `Review / Edit: ${editing.name}`
                : targetIdOverride
                  ? `Submit Correction: ${name || targetIdOverride}`
                  : 'Submit Locality Proposal'}
            </h3>
            {(editing || targetIdOverride) && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-semibold text-[#52635B] hover:text-[#14201B]"
              >
                Cancel
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                Locality Name *
              </label>
              <input
                type="text"
                required
                maxLength={140}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. A.C. Colony"
                className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm text-[#14201B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                Urdu Name
              </label>
              <input
                type="text"
                dir="rtl"
                maxLength={160}
                value={nameUr}
                onChange={(e) => setNameUr(e.target.value)}
                placeholder="اے سی کالونی"
                className="w-full min-h-[42px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-sm text-[#14201B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                Location Category
              </label>
              <select
                value={locationType}
                onChange={(e) => setLocationType(e.target.value as LocationType)}
                className="w-full min-h-[40px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-2.5 text-xs text-[#14201B]"
              >
                {LOCATION_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                Alternative Spellings (max 12)
              </label>
              <input
                type="text"
                value={altNamesInput}
                onChange={(e) => setAltNamesInput(e.target.value)}
                placeholder="e.g. AC Colony, Canteen Store"
                className="w-full min-h-[40px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs text-[#14201B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                Roman Urdu / Local Nicknames
              </label>
              <input
                type="text"
                value={romanUrduInput}
                onChange={(e) => setRomanUrduInput(e.target.value)}
                placeholder="e.g. madina coloney, chawni market"
                className="w-full min-h-[40px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs text-[#14201B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                Full Address / Street (optional)
              </label>
              <input
                type="text"
                maxLength={200}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="e.g. Near GT Road, Nowshera Cantt"
                className="w-full min-h-[40px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs text-[#14201B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">City</label>
              <input
                type="text"
                required
                maxLength={100}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-2.5 text-xs text-[#14201B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Tehsil</label>
              <input
                type="text"
                required
                maxLength={100}
                value={tehsil}
                onChange={(e) => setTehsil(e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-2.5 text-xs text-[#14201B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">District</label>
              <input
                type="text"
                required
                maxLength={100}
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-2.5 text-xs text-[#14201B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Zone</label>
              <select
                value={zone}
                onChange={(e) => setZone(e.target.value as LocalityZoneCode)}
                className="w-full min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-2.5 text-xs text-[#14201B]"
              >
                {(Object.keys(LOCALITY_ZONES) as LocalityZoneCode[]).map((z) => (
                  <option key={z} value={z}>
                    {LOCALITY_ZONES[z].en}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Latitude *</label>
              <input
                type="number"
                step="any"
                required
                placeholder="Pick on map"
                value={latInput}
                onChange={(e) => setLatInput(e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-2.5 text-xs font-mono tabular-nums text-[#14201B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Longitude *</label>
              <input
                type="number"
                step="any"
                required
                placeholder="Pick on map"
                value={lngInput}
                onChange={(e) => setLngInput(e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-2.5 text-xs font-mono tabular-nums text-[#14201B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                Verification Status
              </label>
              <select
                value={isFullAdmin ? verificationStatus : 'needs_admin_verification'}
                disabled={!isFullAdmin}
                onChange={(e) => {
                  const next = e.target.value as VerificationStatus;
                  setVerificationStatus(next);
                  if (next !== 'verified_osm' && next !== 'verified_google_ref') {
                    setPublishLive(false);
                  }
                }}
                className="w-full min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-2.5 text-xs text-[#14201B] disabled:opacity-60"
              >
                <option value="needs_admin_verification">Pending verification (hidden)</option>
                <option value="imported_unverified">Imported / Unverified (hidden)</option>
                {isFullAdmin && <option value="verified_osm">Verified — OpenStreetMap</option>}
                {isFullAdmin && <option value="verified_google_ref">Verified — Authoritative ref / field GPS</option>}
                {isFullAdmin && <option value="rejected">Rejected (hidden)</option>}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                Last Verification Date
              </label>
              <input
                type="date"
                value={lastVerifiedDate}
                onChange={(e) => setLastVerifiedDate(e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-2.5 text-xs font-mono text-[#14201B]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
              Geographic Source {isStatusVerified ? '*' : '(required before publishing)'}
            </label>
            <input
              type="text"
              maxLength={240}
              value={verificationSource}
              onChange={(e) => setVerificationSource(e.target.value)}
              placeholder="e.g. Field GPS check, OSM way/node ID, Survey record"
              className="w-full min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs text-[#14201B]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
              Audit / Disambiguation Note
            </label>
            <input
              type="text"
              maxLength={400}
              value={auditNote}
              onChange={(e) => setAuditNote(e.target.value)}
              placeholder="e.g. Distinct from ASC Colony and ASC Housing Society"
              className="w-full min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs text-[#14201B]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
              Correction / Verification Reason {(editing || isStatusVerified || verificationStatus === 'rejected') ? '*' : '(optional for new drafts)'}
            </label>
            <input
              type="text"
              maxLength={400}
              value={correctionReason}
              onChange={(e) => setCorrectionReason(e.target.value)}
              placeholder="e.g. Confirmed entrance GPS against Google Maps & site visit"
              className="w-full min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs text-[#14201B]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-0.5 text-xs text-[#14201B]">
            <label className={`inline-flex items-center gap-2 font-medium ${isFullAdmin && isStatusVerified ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
              <input
                type="checkbox"
                checked={isFullAdmin && isStatusVerified && publishLive}
                disabled={!isFullAdmin || !isStatusVerified}
                onChange={(e) => setPublishLive(e.target.checked)}
                className="w-4 h-4 accent-[#0E4D3A]"
              />
              <span>Publish to live map (verified only)</span>
            </label>
            <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={isApprox}
                onChange={(e) => setIsApprox(e.target.checked)}
                className="w-4 h-4 accent-[#C26E08]"
              />
              <span>Approximate center</span>
            </label>
          </div>

          {!isFullAdmin && (
            <p className="text-[11px] text-[#9A5506] bg-[#FEF3C7] border border-[#FCD34D] rounded-xl px-3 py-2">
              Submissions are saved as <strong>Pending verification</strong> and stay hidden until a full admin verifies the source and publishes them.
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[44px] rounded-xl bg-[#0E4D3A] text-white text-sm font-semibold hover:bg-[#0B3E2F] disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            {editing || (isFullAdmin && isStatusVerified && publishLive) ? (
              <Check className="w-4 h-4" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            <span>
              {saving
                ? 'Saving...'
                : isFullAdmin && isStatusVerified && publishLive
                  ? 'Save & Publish Verified Locality'
                  : 'Save for Verification (Unpublished)'}
            </span>
          </button>
        </form>

        {/* Map Preview & Pin Picker */}
        <div className="lg:col-span-7 bg-white border border-[#DCE3DF] rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#14201B]">
              Click map or drag the green pin to read exact coordinates (only verified labels shown)
            </span>
            <span className="font-mono text-[#52635B] tabular-nums">
              {coordsValid ? `${previewLat.toFixed(5)}, ${previewLng.toFixed(5)}` : 'No pin entered'}
            </span>
          </div>
          <RideMap
            pickupLat={previewLat}
            pickupLng={previewLng}
            pickupLabel={coordsValid ? name.trim() || 'Proposed Pin' : ''}
            destLat={previewLat}
            destLng={previewLng}
            destLabel=""
            heightClass="h-[360px]"
            language={language}
            interactivePick
            draggablePins={coordsValid}
            onMapClick={handleMapPick}
            onPickupDragEnd={handleMapPick}
            showLocalityLabels
            extraLocalities={verifiedCustomForMap}
            focusPoint={
              focusToken > 0 && coordsValid
                ? { lat: previewLat, lng: previewLng, zoom: 15, token: focusToken }
                : null
            }
            compactMode
          />
        </div>
      </div>

      {/* Custom / Pending Verification Queue */}
      <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3 overflow-x-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#14201B]">
              Manual Submissions & Overrides ({localities.length})
            </h3>
            <p className="text-[11px] text-[#52635B]">
              Records without verified status and geographic source remain hidden from passengers and drivers.
            </p>
          </div>
          <input
            type="search"
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            placeholder="Filter manual records..."
            className="w-full sm:w-64 min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs text-[#14201B]"
          />
        </div>

        {loading ? (
          <p className="text-xs text-[#52635B] py-4">Loading manual locality records...</p>
        ) : filteredCustom.length === 0 ? (
          <p className="text-xs text-[#52635B] py-4">
            {searchFilter.trim()
              ? 'No manual records match your filter.'
              : 'No manual Firestore locality proposals or overrides submitted yet.'}
          </p>
        ) : (
          <table className="w-full text-xs text-left min-w-[780px]">
            <thead className="text-[#52635B] border-b border-[#DCE3DF]">
              <tr>
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 px-2">Coordinates</th>
                <th className="py-2 px-2">Geographic Source</th>
                <th className="py-2 px-2">Verification Status</th>
                <th className="py-2 px-2">Last Verified</th>
                <th className="py-2 pl-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE3DF]">
              {filteredCustom.map((loc) => {
                const verified = isVerifiedLocality(loc);
                const live = loc.isActive === true && verified;
                return (
                  <tr key={loc.id}>
                    <td className="py-2.5 pr-3 align-top">
                      <p className="font-semibold text-[#14201B]">{loc.name}</p>
                      {loc.nameUr && <p className="text-[11px] text-[#52635B]">{loc.nameUr}</p>}
                      <div className="flex flex-wrap items-center gap-1 mt-0.5">
                        {loc.locationType && (
                          <span className="inline-block px-1.5 py-0.5 rounded bg-[#E7F0EC] text-[#0E4D3A] text-[9.5px] font-semibold">
                            {formatLocationCategory(loc.locationType)}
                          </span>
                        )}
                        {loc.address && (
                          <span className="text-[10px] text-[#52635B] truncate max-w-[160px]">
                            {loc.address}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 align-top font-mono text-[#52635B] tabular-nums whitespace-nowrap">
                      {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
                    </td>
                    <td className="py-2.5 px-2 align-top max-w-[220px] text-[#14201B]">
                      <p>{loc.verificationSource || 'Missing source'}</p>
                      {loc.auditNote && (
                        <p className="text-[10px] text-[#52635B] mt-0.5">{loc.auditNote}</p>
                      )}
                    </td>
                    <td className="py-2.5 px-2 align-top whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold px-2 py-0.5 rounded-lg text-[10px] ${
                          live
                            ? 'bg-[#E7F0EC] text-[#0E4D3A]'
                            : loc.verificationStatus === 'rejected'
                              ? 'bg-[#FEF2F2] text-[#991B1B]'
                              : 'bg-[#FEF3C7] text-[#9A5506]'
                        }`}
                      >
                        {live ? <ShieldCheck className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                        <span>
                          {live
                            ? `${formatStatusLabel(loc.verificationStatus)} · Live`
                            : `${formatStatusLabel(loc.verificationStatus)} · Hidden`}
                        </span>
                      </span>
                    </td>
                    <td className="py-2.5 px-2 align-top font-mono text-[#52635B] whitespace-nowrap">
                      {loc.lastVerifiedDate || '—'}
                    </td>
                    <td className="py-2.5 pl-2 align-top text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(loc)}
                        title="Edit / review locality"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE3DF] text-[#0E4D3A] font-semibold hover:bg-[#E7F0EC]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      {isFullAdmin && verified && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickStatusChange(
                              loc,
                              loc.verificationStatus || 'verified_google_ref',
                              !loc.isActive,
                            )
                          }
                          title={loc.isActive ? 'Unpublish from live map' : 'Publish to live map'}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE3DF] text-[#52635B] font-semibold hover:bg-[#F6F8F6]"
                        >
                          {loc.isActive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      {isFullAdmin && !verified && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickStatusChange(loc, 'rejected', false)
                          }
                          title="Reject unverified submission"
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-[#FCA5A5] text-[#991B1B] font-semibold hover:bg-[#FEF2F2]"
                        >
                          Reject
                        </button>
                      )}
                      {isFullAdmin &&
                        (confirmDeleteId === loc.id ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDelete(loc)}
                              className="px-2 py-1.5 rounded-lg bg-[#B91C1C] text-white font-semibold"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1.5 rounded-lg border border-[#DCE3DF] text-[#52635B]"
                            >
                              No
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(loc.id)}
                            title="Delete manual record"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#FCA5A5] text-[#B91C1C] font-semibold hover:bg-[#FEF2F2]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Verified Built-In Geographic Records */}
      <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3 overflow-x-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#14201B] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0E4D3A]" />
              <span>Verified Geographic Records ({CARWAAN_LOCALITIES.length})</span>
            </h3>
            <p className="text-[11px] text-[#52635B] mt-0.5">
              Displayed on maps and search. Anchored directly to verified OpenStreetMap features (last audited {LOCALITY_AUDIT_DATE}).
            </p>
          </div>
          <input
            type="search"
            value={verifiedSearch}
            onChange={(e) => setVerifiedSearch(e.target.value)}
            placeholder="Filter verified records..."
            className="w-full md:w-56 min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs text-[#14201B]"
          />
        </div>

        <table className="w-full text-xs text-left min-w-[780px]">
          <thead className="text-[#52635B] border-b border-[#DCE3DF]">
            <tr>
              <th className="py-2 pr-3">Name</th>
              <th className="py-2 px-2">Coordinates</th>
              <th className="py-2 px-2">Geometry</th>
              <th className="py-2 px-2">Status</th>
              <th className="py-2 px-2">Geographic Source & Audit Note</th>
              <th className="py-2 px-2">Last Verified</th>
              <th className="py-2 pl-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DCE3DF]">
            {filteredVerified.map((loc) => {
              const hasBoundary = Boolean(loc.boundary?.coordinates?.[0]?.length);
              return (
                <tr key={loc.id}>
                  <td className="py-2.5 pr-3 align-top">
                    <p className="font-semibold text-[#14201B]">{loc.name}</p>
                    <p className="text-[11px] text-[#52635B]">{loc.nameUr}</p>
                  </td>
                  <td className="py-2.5 px-2 align-top font-mono text-[#14201B] tabular-nums whitespace-nowrap">
                    {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
                  </td>
                  <td className="py-2.5 px-2 align-top whitespace-nowrap">
                    <span
                      className={`inline-block font-semibold px-2 py-0.5 rounded-lg text-[10px] ${
                        hasBoundary
                          ? 'bg-[#E7F0EC] text-[#0E4D3A]'
                          : 'bg-[#F6F8F6] text-[#52635B] border border-[#DCE3DF]'
                      }`}
                    >
                      {hasBoundary ? 'OSM Polygon' : 'Point only'}
                    </span>
                  </td>
                  <td className="py-2.5 px-2 align-top whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 font-semibold px-2 py-0.5 rounded-lg text-[10px] bg-[#E7F0EC] text-[#0E4D3A]">
                      <ShieldCheck className="w-3 h-3" />
                      <span>{formatStatusLabel(loc.verificationStatus)}</span>
                    </span>
                  </td>
                  <td className="py-2.5 px-2 align-top max-w-[260px]">
                    <p className="text-[11px] text-[#14201B]">{loc.verificationSource}</p>
                    {loc.auditNote && (
                      <p className="text-[10px] text-[#52635B] mt-0.5">{loc.auditNote}</p>
                    )}
                  </td>
                  <td className="py-2.5 px-2 align-top font-mono text-[#52635B] whitespace-nowrap">
                    {loc.lastVerifiedDate}
                  </td>
                  <td className="py-2.5 pl-2 align-top text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleReviewVerified(loc)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE3DF] text-[#0E4D3A] font-semibold hover:bg-[#E7F0EC]"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Propose Edit</span>
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Removed / Flagged Unverified Manual Entries */}
      <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3 overflow-x-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#14201B] flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#9A5506]" />
              <span>Removed From Map — Flagged for Verification ({FLAGGED_UNVERIFIED_LOCALITIES.length})</span>
            </h3>
            <p className="text-[11px] text-[#52635B] mt-0.5">
              These manual records have been removed from the live map and search because their coordinates could not be verified from reliable geographic data.
            </p>
          </div>
          <input
            type="search"
            value={flaggedSearch}
            onChange={(e) => setFlaggedSearch(e.target.value)}
            placeholder="Filter flagged records..."
            className="w-full md:w-56 min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs text-[#14201B]"
          />
        </div>

        <table className="w-full text-xs text-left min-w-[780px]">
          <thead className="text-[#52635B] border-b border-[#DCE3DF]">
            <tr>
              <th className="py-2 pr-3">Name</th>
              <th className="py-2 px-2">Removed Previous Coords</th>
              <th className="py-2 px-2">Status</th>
              <th className="py-2 px-2">Reason Removed & Notes</th>
              <th className="py-2 px-2">Audited</th>
              <th className="py-2 pl-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DCE3DF]">
            {filteredFlagged.map((loc) => (
              <tr key={loc.id}>
                <td className="py-2.5 pr-3 align-top">
                  <p className="font-semibold text-[#14201B]">{loc.name}</p>
                  <p className="text-[11px] text-[#52635B]">{loc.nameUr}</p>
                </td>
                <td className="py-2.5 px-2 align-top font-mono text-[#52635B] line-through tabular-nums whitespace-nowrap">
                  {loc.removedPreviousLat != null && loc.removedPreviousLng != null
                    ? `${loc.removedPreviousLat.toFixed(5)}, ${loc.removedPreviousLng.toFixed(5)}`
                    : '—'}
                </td>
                <td className="py-2.5 px-2 align-top whitespace-nowrap">
                  <span className="inline-flex items-center gap-1 font-semibold px-2 py-0.5 rounded-lg text-[10px] bg-[#FEF3C7] text-[#9A5506]">
                    <AlertTriangle className="w-3 h-3" />
                    <span>Removed · Needs verification</span>
                  </span>
                </td>
                <td className="py-2.5 px-2 align-top max-w-[280px]">
                  <p className="text-[11px] text-[#14201B]">{loc.verificationSource}</p>
                  <p className="text-[10px] text-[#52635B] mt-0.5">{loc.auditNote}</p>
                </td>
                <td className="py-2.5 px-2 align-top font-mono text-[#52635B] whitespace-nowrap">
                  {loc.lastVerifiedDate}
                </td>
                <td className="py-2.5 pl-2 align-top text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleProposeFlagged(loc)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE3DF] text-[#0E4D3A] font-semibold hover:bg-[#E7F0EC]"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Enter Verified Coords</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* PDF Candidate Imports (Imported / Unverified — awaiting Nowshera_map_coordinates.pdf) */}
      <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3 overflow-x-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#14201B] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#9A5506]" />
              <span>PDF Candidate Imports — Unverified ({PDF_CANDIDATE_LOCALITIES.length})</span>
            </h3>
            <p className="text-[11px] text-[#52635B] mt-0.5">
              Structured slots for the 24 entries listed from Nowshera_map_coordinates.pdf (Paradise City excluded). Marked <strong>IMPORTED / UNVERIFIED</strong> and kept off the live map until coordinates are supplied and verified.
            </p>
          </div>
          <input
            type="search"
            value={pdfSearch}
            onChange={(e) => setPdfSearch(e.target.value)}
            placeholder="Filter PDF candidates..."
            className="w-full md:w-56 min-h-[38px] rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 text-xs text-[#14201B]"
          />
        </div>

        <table className="w-full text-xs text-left min-w-[780px]">
          <thead className="text-[#52635B] border-b border-[#DCE3DF]">
            <tr>
              <th className="py-2 pr-3">Name</th>
              <th className="py-2 px-2">Category</th>
              <th className="py-2 px-2">PDF Coords</th>
              <th className="py-2 px-2">Status</th>
              <th className="py-2 px-2">Source & Notes</th>
              <th className="py-2 pl-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DCE3DF]">
            {filteredPdfCandidates.map((loc) => (
              <tr key={loc.id}>
                <td className="py-2.5 pr-3 align-top">
                  <p className="font-semibold text-[#14201B]">{loc.name}</p>
                  <p className="text-[11px] text-[#52635B]">{loc.nameUr}</p>
                </td>
                <td className="py-2.5 px-2 align-top text-[#52635B] whitespace-nowrap">
                  {PDF_CATEGORY_LABELS[loc.category]}
                </td>
                <td className="py-2.5 px-2 align-top font-mono text-[#52635B] whitespace-nowrap">
                  {loc.candidateLat != null && loc.candidateLng != null
                    ? `${loc.candidateLat.toFixed(5)}, ${loc.candidateLng.toFixed(5)}`
                    : 'Awaiting PDF'}
                </td>
                <td className="py-2.5 px-2 align-top whitespace-nowrap">
                  <span className="inline-flex items-center gap-1 font-semibold px-2 py-0.5 rounded-lg text-[10px] bg-[#FEF3C7] text-[#9A5506]">
                    Imported / Unverified
                  </span>
                </td>
                <td className="py-2.5 px-2 align-top max-w-[280px]">
                  <p className="text-[11px] text-[#14201B]">{loc.auditNote}</p>
                  <p className="text-[10px] text-[#52635B] mt-0.5">{loc.source}</p>
                </td>
                <td className="py-2.5 pl-2 align-top text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleProposePdfCandidate(loc)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE3DF] text-[#0E4D3A] font-semibold hover:bg-[#E7F0EC]"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Review / Coords</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Immutable Geographic Correction History */}
      {isFullAdmin && (
        <div className="bg-white border border-[#DCE3DF] rounded-2xl p-5 space-y-3 overflow-x-auto">
          <div>
            <h3 className="text-sm font-bold text-[#14201B]">
              Geographic Correction History ({localityHistory.length})
            </h3>
            <p className="text-[11px] text-[#52635B] mt-0.5">
              Immutable audit log of locality coordinate corrections, approvals, rejections, and deletions.
            </p>
          </div>
          {localityHistory.length === 0 ? (
            <p className="text-xs text-[#52635B] py-2">
              No locality verification or coordinate edits recorded yet.
            </p>
          ) : (
            <table className="w-full text-xs text-left min-w-[760px]">
              <thead className="text-[#52635B] border-b border-[#DCE3DF]">
                <tr>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 px-2">Actor</th>
                  <th className="py-2 px-2">Previous</th>
                  <th className="py-2 px-2">New</th>
                  <th className="py-2 pl-2">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE3DF]">
                {localityHistory.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 pr-3 align-top font-mono text-[11px] text-[#0E4D3A] whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-2 px-2 align-top text-[#14201B] whitespace-nowrap">
                      {log.actorName} ({log.actorRole})
                    </td>
                    <td className="py-2 px-2 align-top text-[#52635B] max-w-[200px]">
                      {log.previousValue}
                    </td>
                    <td className="py-2 px-2 align-top text-[#14201B] max-w-[200px]">
                      {log.newValue}
                    </td>
                    <td className="py-2 pl-2 align-top text-[#14201B] max-w-[220px]">
                      {log.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      </>
      )}
    </div>
  );
};
