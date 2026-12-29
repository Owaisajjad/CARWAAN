import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Database,
  ExternalLink,
  FileUp,
  MapPin,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  adminBatchImportLocalPlaces,
  adminDeleteLocalPlace,
  adminSaveLocalPlace,
  subscribeLocalPlaces,
  type AuditActor,
  type BatchImportResult,
} from '../lib/firestoreService';
import { formatUserFriendlyError } from '../lib/firebase';
import {
  LOCAL_PLACE_CATEGORIES,
  LOCAL_PLACE_STATUSES,
  buildGoogleMapsReferenceUrl,
  buildWorkspaceSeedPlaces,
  findDuplicatesAndConflicts,
  formatCategoryLabel,
  formatPlaceBreadcrumb,
  formatStatusBadgeLabel,
  isLocalPlaceSearchable,
  isValidCoordPair,
  isWithinNowsheraBounds,
  parseNullableNumber,
  parseResearchDocument,
  sanitizeHttpsMapsUrl,
  splitListField,
  validateImportBatch,
  type ImportValidationReport,
  type LocalPlaceCategory,
  type LocalPlaceConfidenceLevel,
  type LocalPlaceDraft,
  type LocalPlaceGeometryType,
  type LocalPlaceRecord,
  type LocalPlaceVerificationStatus,
} from '../lib/localPlaces';
import {
  PreImportVerificationMap,
  draftsToVerificationItems,
  type VerificationMapItem,
} from './PreImportVerificationMap';
import { RideMap } from './RideMap';
import type { Language } from '../lib/types';

interface Props {
  uid: string;
  language: Language;
  isFullAdmin: boolean;
  actor: AuditActor;
}

function statusBadgeClass(status: LocalPlaceVerificationStatus): string {
  switch (status) {
    case 'FIELD_VERIFIED':
      return 'bg-[#E7F0EC] text-[#0E4D3A] border-[#BBD3C8]';
    case 'SOURCE_VERIFIED':
      return 'bg-[#FEF3C7] text-[#9A5506] border-[#F3D3A1]';
    case 'NEEDS_REVIEW':
      return 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]';
    default:
      return 'bg-[#F6F8F6] text-[#52635B] border-[#DCE3DF]';
  }
}

export const AdminLocalPlacesSection: React.FC<Props> = ({
  uid,
  language,
  isFullAdmin,
  actor,
}) => {
  const isUrdu = language === 'ur';
  const [places, setPlaces] = useState<LocalPlaceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [conflictsOnly, setConflictsOnly] = useState(false);

  // Add / Edit form
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<LocalPlaceRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [fName, setFName] = useState('');
  const [fUrdu, setFUrdu] = useState('');
  const [fAliases, setFAliases] = useState('');
  const [fRoman, setFRoman] = useState('');
  const [fCategory, setFCategory] = useState<LocalPlaceCategory>('neighbourhood');
  const [fCity, setFCity] = useState('Nowshera');
  const [fLocality, setFLocality] = useState('');
  const [fParentId, setFParentId] = useState('');
  const [fPhase, setFPhase] = useState('');
  const [fBlock, setFBlock] = useState('');
  const [fStreet, setFStreet] = useState('');
  const [fLat, setFLat] = useState('');
  const [fLng, setFLng] = useState('');
  const [fGeom, setFGeom] = useState<LocalPlaceGeometryType>('point');
  const [fPlusCode, setFPlusCode] = useState('');
  const [fMapsUrl, setFMapsUrl] = useState('');
  const [fSource, setFSource] = useState('');
  const [fStatus, setFStatus] = useState<LocalPlaceVerificationStatus>('NEEDS_REVIEW');
  const [fConfidence, setFConfidence] = useState<LocalPlaceConfidenceLevel>('LOW');
  const [fNotes, setFNotes] = useState('');
  const [fIsActive, setFIsActive] = useState(false);

  // Import wizard state
  const [showImporter, setShowImporter] = useState(false);
  const [rawImportText, setRawImportText] = useState('');
  const [importSourceLabel, setImportSourceLabel] = useState('Uploaded research document');
  const [previewDrafts, setPreviewDrafts] = useState<LocalPlaceDraft[] | null>(null);
  const [rowSkipOverrides, setRowSkipOverrides] = useState<Record<string, boolean>>({});
  const [overwriteVerified, setOverwriteVerified] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<BatchImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Real-record map verification preview (plots strictly stored Firestore localPlaces — never simulated data)
  const [showMapVerifier, setShowMapVerifier] = useState(false);
  const [verifyAId, setVerifyAId] = useState('');
  const [verifyBId, setVerifyBId] = useState('');
  const [verifyFocusToken, setVerifyFocusToken] = useState(0);
  const [showPreImportMap, setShowPreImportMap] = useState(true);

  useEffect(() => {
    setLoading(true);
    const unsub = subscribeLocalPlaces(
      (rows) => {
        setPlaces(rows);
        setLoading(false);
      },
      (err) => {
        setErrorMsg(formatUserFriendlyError(err, isUrdu));
        setLoading(false);
      },
    );
    return unsub;
  }, [isUrdu]);

  const byId = useMemo(() => new Map(places.map((p) => [p.id, p])), [places]);

  const conflicts = useMemo(() => findDuplicatesAndConflicts(places), [places]);
  const conflictPlaceIds = useMemo(() => {
    const s = new Set<string>();
    conflicts.forEach((g) => g.placeIds.forEach((id) => s.add(id)));
    return s;
  }, [conflicts]);

  const stats = useMemo(() => {
    let fieldVerified = 0;
    let sourceVerified = 0;
    let needsReview = 0;
    let unverified = 0;
    let live = 0;
    for (const p of places) {
      if (p.verificationStatus === 'FIELD_VERIFIED') fieldVerified += 1;
      else if (p.verificationStatus === 'SOURCE_VERIFIED') sourceVerified += 1;
      else if (p.verificationStatus === 'NEEDS_REVIEW') needsReview += 1;
      else unverified += 1;
      if (isLocalPlaceSearchable(p)) live += 1;
    }
    return { total: places.length, fieldVerified, sourceVerified, needsReview, unverified, live };
  }, [places]);

  const mappedPlaces = useMemo(
    () => places.filter((p) => isValidCoordPair(p.latitude, p.longitude)),
    [places],
  );
  const verifyA = useMemo(
    () => mappedPlaces.find((p) => p.id === verifyAId) || mappedPlaces[0] || null,
    [mappedPlaces, verifyAId],
  );
  const verifyB = useMemo(
    () =>
      mappedPlaces.find((p) => p.id === verifyBId) ||
      mappedPlaces.find((p) => p.id !== verifyA?.id) ||
      verifyA ||
      null,
    [mappedPlaces, verifyBId, verifyA],
  );

  const filteredPlaces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return places.filter((p) => {
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (statusFilter !== 'ALL' && p.verificationStatus !== statusFilter) return false;
      if (conflictsOnly && !conflictPlaceIds.has(p.id)) return false;
      if (!q) return true;
      const hay = [
        p.name,
        p.urduName,
        ...(p.aliases || []),
        ...(p.romanNames || []),
        p.category,
        p.locality,
        p.phase,
        p.block,
        p.street,
        p.plusCode,
        p.source,
        p.notes,
        p.city,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [places, searchQuery, categoryFilter, statusFilter, conflictsOnly, conflictPlaceIds]);

  const importReport: ImportValidationReport | null = useMemo(() => {
    if (!previewDrafts) return null;
    return validateImportBatch(previewDrafts, places);
  }, [previewDrafts, places]);

  const resetForm = () => {
    setEditing(null);
    setFName('');
    setFUrdu('');
    setFAliases('');
    setFRoman('');
    setFCategory('neighbourhood');
    setFCity('Nowshera');
    setFLocality('');
    setFParentId('');
    setFPhase('');
    setFBlock('');
    setFStreet('');
    setFLat('');
    setFLng('');
    setFGeom('point');
    setFPlusCode('');
    setFMapsUrl('');
    setFSource('');
    setFStatus(isFullAdmin ? 'SOURCE_VERIFIED' : 'NEEDS_REVIEW');
    setFConfidence('LOW');
    setFNotes('');
    setFIsActive(false);
    setShowForm(false);
  };

  const openEditForm = (p: LocalPlaceRecord) => {
    setEditing(p);
    setFName(p.name);
    setFUrdu(p.urduName || '');
    setFAliases((p.aliases || []).join(', '));
    setFRoman((p.romanNames || []).join(', '));
    setFCategory(p.category);
    setFCity(p.city || 'Nowshera');
    setFLocality(p.locality || '');
    setFParentId(p.parentLocationId || '');
    setFPhase(p.phase || '');
    setFBlock(p.block || '');
    setFStreet(p.street || '');
    setFLat(p.latitude !== null ? String(p.latitude) : '');
    setFLng(p.longitude !== null ? String(p.longitude) : '');
    setFGeom(p.geometryType || (p.latitude !== null ? 'point' : 'unknown'));
    setFPlusCode(p.plusCode || '');
    setFMapsUrl(p.googleMapsUrl || '');
    setFSource(p.source || '');
    setFStatus(p.verificationStatus);
    setFConfidence(p.confidenceLevel);
    setFNotes(p.notes || '');
    setFIsActive(Boolean(p.isActive));
    setShowForm(true);
    setErrorMsg('');
    setSuccessMsg('');
  };

  const handleSavePlace = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const lat = parseNullableNumber(fLat);
    const lng = parseNullableNumber(fLng);
    const safeUrl = sanitizeHttpsMapsUrl(fMapsUrl);
    if (fMapsUrl.trim() && !safeUrl) {
      setErrorMsg('Google Maps URL must start with https://');
      return;
    }
    const effectiveStatus: LocalPlaceVerificationStatus = isFullAdmin
      ? fStatus
      : fStatus === 'UNVERIFIED'
        ? 'UNVERIFIED'
        : 'NEEDS_REVIEW';
    const effectiveActive = isFullAdmin && effectiveStatus === 'FIELD_VERIFIED' ? fIsActive : false;

    setSaving(true);
    try {
      await adminSaveLocalPlace({
        id: editing?.id,
        existing: editing,
        actor,
        createdByUid: uid,
        draft: {
          name: fName,
          urduName: fUrdu,
          aliases: splitListField(fAliases),
          romanNames: splitListField(fRoman),
          category: fCategory,
          city: fCity,
          locality: fLocality,
          parentLocationId: fParentId,
          phase: fPhase,
          block: fBlock,
          street: fStreet,
          latitude: lat,
          longitude: lng,
          geometryType: isValidCoordPair(lat, lng) ? fGeom : 'unknown',
          plusCode: fPlusCode,
          googleMapsUrl: safeUrl,
          source: fSource,
          verificationStatus: effectiveStatus,
          confidenceLevel: fConfidence,
          notes: fNotes,
          isActive: effectiveActive,
        },
        reason: editing ? `Admin updated ${fName}` : `Admin added ${fName}`,
      });
      setSuccessMsg(editing ? `Updated "${fName}".` : `Added "${fName}" to localPlaces.`);
      resetForm();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : formatUserFriendlyError(err, isUrdu));
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatus = async (
    p: LocalPlaceRecord,
    nextStatus: LocalPlaceVerificationStatus,
    nextActive: boolean,
  ) => {
    if (!isFullAdmin) {
      setErrorMsg('Only full admins can verify or publish local places.');
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await adminSaveLocalPlace({
        id: p.id,
        existing: p,
        actor,
        createdByUid: uid,
        draft: {
          ...p,
          verificationStatus: nextStatus,
          isActive: nextStatus === 'FIELD_VERIFIED' ? nextActive : false,
          confidenceLevel: nextStatus === 'FIELD_VERIFIED' ? 'HIGH' : nextStatus === 'SOURCE_VERIFIED' ? 'MEDIUM' : 'LOW',
        },
        reason: `Status changed to ${nextStatus} (${nextStatus === 'FIELD_VERIFIED' && nextActive ? 'published' : 'hidden'})`,
      });
      setSuccessMsg(`"${p.name}" marked ${nextStatus}${nextStatus === 'FIELD_VERIFIED' && nextActive ? ' and published to search.' : ' (hidden).'}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : formatUserFriendlyError(err, isUrdu));
    }
  };

  const handleDelete = async (p: LocalPlaceRecord) => {
    if (!isFullAdmin) return;
    setErrorMsg('');
    try {
      await adminDeleteLocalPlace(p.id, {
        name: p.name,
        actor,
        reason: `Deleted local place ${p.name}`,
      });
      setConfirmDeleteId(null);
      setSuccessMsg(`Deleted "${p.name}".`);
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err, isUrdu));
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportResult(null);
    setErrorMsg('');
    try {
      const text = await file.text();
      setRawImportText(text);
      setImportSourceLabel(file.name);
      const parsed = parseResearchDocument(text, file.name);
      if (parsed.length === 0) {
        setErrorMsg(`No geographic records could be parsed from "${file.name}". Use JSON, CSV, TSV, Markdown table, or structured lines.`);
        return;
      }
      setPreviewDrafts(parsed);
      setRowSkipOverrides({});
      setShowImporter(true);
    } catch {
      setErrorMsg('Could not read uploaded file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleParsePasted = () => {
    setImportResult(null);
    setErrorMsg('');
    const parsed = parseResearchDocument(rawImportText, importSourceLabel || 'Pasted research text');
    if (parsed.length === 0) {
      setErrorMsg('No records found. Paste JSON, CSV, a Markdown table, or one place per line.');
      return;
    }
    setPreviewDrafts(parsed);
    setRowSkipOverrides({});
  };

  const handleLoadWorkspaceSeed = () => {
    setImportResult(null);
    setErrorMsg('');
    const seed = buildWorkspaceSeedPlaces();
    setPreviewDrafts(seed);
    setRowSkipOverrides({});
    setImportSourceLabel('Workspace OSM source records (SOURCE_VERIFIED) + coverage PDF names');
    setShowImporter(true);
    setShowPreImportMap(true);
  };

  const handleUpdatePreviewField = (
    idx: number,
    patch: Partial<LocalPlaceDraft>,
  ) => {
    setPreviewDrafts((prev) => {
      if (!prev) return prev;
      const next = [...prev];
      next[idx] = { ...next[idx], ...patch };
      return next;
    });
  };

  const handlePreviewCoordEdit = (item: VerificationMapItem, lat: number | null, lng: number | null) => {
    if (item.draftIndex === undefined) return;
    const coordsValid = isValidCoordPair(lat, lng);
    const inBounds = coordsValid && isWithinNowsheraBounds(lat as number, lng as number);
    // Changing coordinates ALWAYS clears FIELD_VERIFIED approval so re-verification is mandatory.
    handleUpdatePreviewField(item.draftIndex, {
      latitude: lat,
      longitude: lng,
      geometryType: coordsValid ? 'point' : 'unknown',
      verificationStatus: !coordsValid ? 'UNVERIFIED' : inBounds ? 'SOURCE_VERIFIED' : 'NEEDS_REVIEW',
      confidenceLevel: inBounds ? 'MEDIUM' : 'LOW',
      isActive: false,
    });
  };

  const handlePreviewFieldApproval = (item: VerificationMapItem, approved: boolean) => {
    if (!isFullAdmin || item.draftIndex === undefined) return;
    const coordsValid = isValidCoordPair(item.latitude, item.longitude);
    if (approved && !coordsValid) {
      setErrorMsg(`Cannot mark "${item.name}" as FIELD_VERIFIED without valid coordinates.`);
      return;
    }
    if (approved && !isWithinNowsheraBounds(item.latitude as number, item.longitude as number)) {
      setErrorMsg(`"${item.name}" is outside typical Nowshera bounds — verify coordinates first.`);
      return;
    }
    handleUpdatePreviewField(item.draftIndex, {
      verificationStatus: approved ? 'FIELD_VERIFIED' : 'SOURCE_VERIFIED',
      confidenceLevel: approved ? 'HIGH' : 'MEDIUM',
      isActive: approved,
    });
  };

  const handlePreviewSetStatus = (item: VerificationMapItem, status: LocalPlaceVerificationStatus) => {
    if (!isFullAdmin || item.draftIndex === undefined) return;
    handleUpdatePreviewField(item.draftIndex, {
      verificationStatus: status,
      confidenceLevel: status === 'FIELD_VERIFIED' ? 'HIGH' : status === 'SOURCE_VERIFIED' ? 'MEDIUM' : 'LOW',
      isActive: status === 'FIELD_VERIFIED' && isValidCoordPair(item.latitude, item.longitude),
    });
  };

  const previewVerificationItems = useMemo<VerificationMapItem[]>(() => {
    if (!previewDrafts || !importReport) return [];
    return draftsToVerificationItems(
      previewDrafts,
      importReport.rows.map((r) => r.computedId),
    );
  }, [previewDrafts, importReport]);

  const previewFieldVerifiedCount = useMemo(
    () => (importReport ? importReport.rows.filter((r) => !r.excluded && r.draft.verificationStatus === 'FIELD_VERIFIED').length : 0),
    [importReport],
  );

  const handleCommitBatch = async () => {
    if (!importReport) return;
    setErrorMsg('');
    setSuccessMsg('');
    const selectedItems = importReport.rows
      .filter((r) => {
        if (r.excluded) return false;
        const override = rowSkipOverrides[r.rowKey];
        const shouldSkip = override !== undefined ? override : r.skipByDefault;
        return !shouldSkip;
      })
      .map((r) => ({
        id: r.computedId,
        draft: isFullAdmin
          ? {
              ...r.draft,
              isActive: r.draft.verificationStatus === 'FIELD_VERIFIED' && Boolean(r.draft.isActive),
            }
          : {
              ...r.draft,
              verificationStatus: (r.draft.verificationStatus === 'UNVERIFIED'
                ? 'UNVERIFIED'
                : 'NEEDS_REVIEW') as LocalPlaceVerificationStatus,
              isActive: false,
            },
      }));

    if (selectedItems.length === 0) {
      setErrorMsg('No rows selected for import.');
      return;
    }

    setImporting(true);
    try {
      const res = await adminBatchImportLocalPlaces({
        items: selectedItems,
        actor,
        createdByUid: uid,
        overwriteVerified: isFullAdmin ? overwriteVerified : false,
      });
      setImportResult(res);
      setSuccessMsg(
        `Batch complete: ${res.created} created, ${res.updated} updated, ${res.skippedVerified} field-verified preserved, ${res.skippedExcluded} excluded.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : formatUserFriendlyError(err, isUrdu));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Actions */}
      <div className="bg-white border border-[#DCE3DF] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#14201B] flex items-center gap-2">
              <Database className="w-4 h-4 text-[#0E4D3A]" />
              <span>Local Places Research Database (localPlaces)</span>
            </h3>
            <p className="text-xs text-[#52635B] mt-0.5">
              Central searchable geography store for Nowshera societies, colonies, phases, blocks, streets, chowks, mosques, parks, markets, and landmarks. Paradise City is strictly blocked.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLoadWorkspaceSeed}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#BBD3C8] bg-[#E7F0EC] text-[#0E4D3A] text-xs font-semibold hover:opacity-90"
            >
              <Database className="w-3.5 h-3.5" />
              <span>Preview Workspace Seed</span>
            </button>
            <button
              type="button"
              onClick={() => setShowMapVerifier((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#DCE3DF] bg-white text-[#14201B] text-xs font-semibold hover:bg-[#F6F8F6]"
            >
              <MapPin className="w-3.5 h-3.5 text-[#0E4D3A]" />
              <span>{showMapVerifier ? 'Hide Map Check' : 'Map Verification'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowImporter((v) => !v);
                setImportResult(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#DCE3DF] bg-white text-[#14201B] text-xs font-semibold hover:bg-[#F6F8F6]"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>Import Research</span>
            </button>
            <button
              type="button"
              onClick={() => {
                resetForm();
                setShowForm(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold hover:bg-[#0B3E2F]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Place</span>
            </button>
          </div>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <div className="rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#52635B]">Total</p>
            <p className="text-base font-bold text-[#14201B] tabular-nums">{stats.total}</p>
          </div>
          <div className="rounded-xl border border-[#BBD3C8] bg-[#E7F0EC] px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#0E4D3A]">Field Verified</p>
            <p className="text-base font-bold text-[#0E4D3A] tabular-nums">{stats.fieldVerified}</p>
          </div>
          <div className="rounded-xl border border-[#F3D3A1] bg-[#FEF3C7] px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#9A5506]">Source Verified</p>
            <p className="text-base font-bold text-[#9A5506] tabular-nums">{stats.sourceVerified}</p>
          </div>
          <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#991B1B]">Needs Review</p>
            <p className="text-base font-bold text-[#991B1B] tabular-nums">{stats.needsReview}</p>
          </div>
          <div className="rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#52635B]">Unverified</p>
            <p className="text-base font-bold text-[#52635B] tabular-nums">{stats.unverified}</p>
          </div>
          <div className="rounded-xl border border-[#BBD3C8] bg-white px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#0E4D3A]">Search Live</p>
            <p className="text-base font-bold text-[#14201B] tabular-nums">{stats.live}</p>
          </div>
        </div>

        {/* Format support & missing research docs notice */}
        <div className="rounded-xl border border-[#F3D3A1] bg-[#FDF3E3] px-3.5 py-2.5 text-[11px] text-[#7C4A03] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>
            Supported upload formats: <strong>JSON, CSV, TSV, Markdown (.md), TXT</strong>. Direct <strong>PDF extraction is not supported</strong> by the parser — convert PDF tables/records to CSV, JSON, or Markdown (or paste extracted text) inside <strong>Import Research</strong>. Missing coordinates are never invented.
          </p>
        </div>
      </div>

      {/* Real-Record Map Verification Preview (strictly Firestore localPlaces — zero simulated points) */}
      {showMapVerifier && (
        <div className="bg-white border border-[#BBD3C8] rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h4 className="text-sm font-bold text-[#14201B]">Real Stored Records — Map & OSRM Verification</h4>
              <p className="text-[11px] text-[#52635B]">
                Plots only actual Firestore localPlaces records with valid coordinates. No simulated markers or invented boundaries are drawn.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowMapVerifier(false)}
              className="text-xs text-[#52635B] hover:text-[#14201B] p-1"
              aria-label="Close map verification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {mappedPlaces.length === 0 ? (
            <div className="rounded-xl border border-[#F3D3A1] bg-[#FDF3E3] p-4 text-xs text-[#7C4A03] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span>
                No Firestore <code>localPlaces</code> records exist yet. Use the Pre-Import Verification Map to inspect and correct all 14 proposed OSM coordinate pins before any commit.
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowMapVerifier(false);
                  handleLoadWorkspaceSeed();
                }}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0E4D3A] text-white font-semibold hover:bg-[#0B3E2F]"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Inspect 14 Proposed Pins</span>
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Pickup / Point A (Real localPlaces)</label>
                  <select
                    value={verifyA?.id || ''}
                    onChange={(e) => {
                      setVerifyAId(e.target.value);
                      setVerifyFocusToken(Date.now());
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
                  >
                    {mappedPlaces.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.verificationStatus}) — {p.latitude?.toFixed(5)}, {p.longitude?.toFixed(5)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Destination / Point B (Real localPlaces)</label>
                  <select
                    value={verifyB?.id || ''}
                    onChange={(e) => {
                      setVerifyBId(e.target.value);
                      setVerifyFocusToken(Date.now());
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
                  >
                    {mappedPlaces.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.verificationStatus}) — {p.latitude?.toFixed(5)}, {p.longitude?.toFixed(5)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {verifyA && verifyB && (
                <div className="rounded-xl overflow-hidden border border-[#DCE3DF]">
                  <RideMap
                    pickupLat={verifyA.latitude as number}
                    pickupLng={verifyA.longitude as number}
                    pickupLabel={verifyA.name}
                    destLat={verifyB.latitude as number}
                    destLng={verifyB.longitude as number}
                    destLabel={verifyB.name}
                    language={language}
                    heightClass="h-[340px]"
                    showDistance
                    focusPoint={
                      verifyFocusToken > 0
                        ? { lat: verifyA.latitude as number, lng: verifyA.longitude as number, zoom: 15, token: verifyFocusToken }
                        : null
                    }
                  />
                </div>
              )}
            </>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-2.5 text-xs font-medium text-[#991B1B] flex items-center justify-between gap-2">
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

      {/* Duplicate & Conflict Alert */}
      {conflicts.length > 0 && (
        <div className="rounded-2xl border border-[#F3D3A1] bg-[#FDF3E3] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h4 className="text-xs font-bold text-[#7C4A03] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" />
              <span>{conflicts.length} Duplicate / Coordinate Conflict Group(s)</span>
            </h4>
            <button
              type="button"
              onClick={() => setConflictsOnly((v) => !v)}
              className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-[#D49A45] text-[#7C4A03] hover:bg-white"
            >
              {conflictsOnly ? 'Show All Places' : 'Filter Conflicts Only'}
            </button>
          </div>
          <ul className="space-y-1 text-[11px] text-[#7C4A03]">
            {conflicts.map((g) => (
              <li key={g.normalizedName}>
                <strong>{g.label}</strong> ({g.placeIds.length} records) —{' '}
                {g.reason === 'CONFLICTING_COORDS'
                  ? `Conflicting coordinates (${g.distanceMeters}m apart) — kept separate pending review.`
                  : 'Possible duplicate names — review before verifying.'}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Safe Idempotent Batch Import Wizard */}
      {showImporter && (
        <div className="bg-white border border-[#BBD3C8] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[#14201B]">Research Data Import Wizard</h4>
              <p className="text-[11px] text-[#52635B]">
                Idempotent import: validates coordinates, blocks Paradise City, separates conflicting locations, and never overwrites existing VERIFIED records unless opted in.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowImporter(false)}
              className="text-xs text-[#52635B] hover:text-[#14201B] p-1"
              aria-label="Close importer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                Source Reference Label
              </label>
              <input
                type="text"
                value={importSourceLabel}
                onChange={(e) => setImportSourceLabel(e.target.value)}
                placeholder="e.g., Nowshera Research Report Dec 2026"
                className="w-full px-3 py-2 text-xs rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
              />
            </div>
            <div className="flex items-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.csv,.tsv,.md,.txt"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#0E4D3A] text-[#0E4D3A] text-xs font-semibold hover:bg-[#E7F0EC]"
              >
                <FileUp className="w-3.5 h-3.5" />
                <span>Upload File</span>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
              Or paste JSON / CSV / Markdown table / structured lines
            </label>
            <textarea
              rows={5}
              value={rawImportText}
              onChange={(e) => setRawImportText(e.target.value)}
              placeholder='[{"name":"Rehman Baba Block","category":"block","locality":"ASC Housing Society","latitude":null,"longitude":null,"plusCode":"","googleMapsUrl":"","source":"Research doc"}]'
              className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleParsePasted}
                className="px-3.5 py-1.5 rounded-xl bg-[#0E4D3A] text-white text-xs font-semibold hover:bg-[#0B3E2F]"
              >
                Parse & Validate Preview
              </button>
              <button
                type="button"
                onClick={handleLoadWorkspaceSeed}
                className="px-3.5 py-1.5 rounded-xl border border-[#DCE3DF] text-[#14201B] text-xs font-semibold hover:bg-[#F6F8F6]"
              >
                Load Workspace Seed
              </button>
            </div>
          </div>

          {/* Preview Report */}
          {importReport && (
            <div className="space-y-3 border-t border-[#DCE3DF] pt-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-[11px]">
                <div className="rounded-lg border border-[#DCE3DF] bg-[#F6F8F6] p-2">
                  <span className="text-[#52635B] block">Extracted</span>
                  <strong className="text-sm text-[#14201B] tabular-nums">{importReport.totalExtracted}</strong>
                </div>
                <div className="rounded-lg border border-[#BBD3C8] bg-[#E7F0EC] p-2">
                  <span className="text-[#0E4D3A] block">Ready</span>
                  <strong className="text-sm text-[#0E4D3A] tabular-nums">{importReport.readyToImport}</strong>
                </div>
                <div className="rounded-lg border border-[#DCE3DF] bg-[#F6F8F6] p-2">
                  <span className="text-[#52635B] block">Missing coords</span>
                  <strong className="text-sm text-[#14201B] tabular-nums">{importReport.missingCoords}</strong>
                </div>
                <div className="rounded-lg border border-[#F3D3A1] bg-[#FEF3C7] p-2">
                  <span className="text-[#9A5506] block">Outside bounds</span>
                  <strong className="text-sm text-[#9A5506] tabular-nums">{importReport.outsideNowshera}</strong>
                </div>
                <div className="rounded-lg border border-[#F3D3A1] bg-[#FEF3C7] p-2">
                  <span className="text-[#9A5506] block">Duplicates</span>
                  <strong className="text-sm text-[#9A5506] tabular-nums">{importReport.duplicatesCount}</strong>
                </div>
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-2">
                  <span className="text-[#991B1B] block">Conflicts</span>
                  <strong className="text-sm text-[#991B1B] tabular-nums">{importReport.conflictsCount}</strong>
                </div>
                <div className="rounded-lg border border-[#BBD3C8] bg-[#E7F0EC] p-2">
                  <span className="text-[#0E4D3A] block">Verified kept</span>
                  <strong className="text-sm text-[#0E4D3A] tabular-nums">{importReport.protectedVerifiedCount}</strong>
                </div>
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-2">
                  <span className="text-[#991B1B] block">Excluded</span>
                  <strong className="text-sm text-[#991B1B] tabular-nums">{importReport.excludedCount}</strong>
                </div>
              </div>

              <div className="text-[11px] text-[#52635B]">
                <strong>By category:</strong>{' '}
                {Object.entries(importReport.byCategory)
                  .sort((a, b) => b[1] - a[1])
                  .map(([cat, count]) => `${formatCategoryLabel(cat)} (${count})`)
                  .join(' · ') || 'None'}
              </div>

              {/* Interactive Pre-Import Verification Map */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs font-semibold text-[#14201B]">
                  Audit Gate: <strong>{previewFieldVerifiedCount}</strong> explicitly approved as <code>FIELD_VERIFIED</code> · OSM sources start as <code>SOURCE_VERIFIED</code> (unpublished).
                </p>
                <button
                  type="button"
                  onClick={() => setShowPreImportMap((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#0E4D3A] bg-[#E7F0EC] text-[#0E4D3A] text-xs font-semibold hover:opacity-90"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{showPreImportMap ? 'Hide Verification Map' : 'Show Verification Map'}</span>
                </button>
              </div>

              {showPreImportMap && (
                <PreImportVerificationMap
                  items={previewVerificationItems}
                  isFullAdmin={isFullAdmin}
                  isUrdu={isUrdu}
                  onUpdateCoords={handlePreviewCoordEdit}
                  onToggleFieldVerified={handlePreviewFieldApproval}
                  onSetStatus={handlePreviewSetStatus}
                />
              )}

              <div className="overflow-x-auto max-h-[460px] overflow-y-auto border border-[#DCE3DF] rounded-xl">
                <table className="w-full text-[11px] text-left min-w-[1400px]">
                  <thead className="bg-[#F6F8F6] text-[#52635B] sticky top-0 z-10 border-b border-[#DCE3DF]">
                    <tr>
                      <th className="py-2 px-2">Import</th>
                      <th className="py-2 px-2 text-[#0E4D3A]">Field Verified?</th>
                      <th className="py-2 px-2">Location Name</th>
                      <th className="py-2 px-2">Alternative Names</th>
                      <th className="py-2 px-2">Category</th>
                      <th className="py-2 px-2">Parent Locality</th>
                      <th className="py-2 px-2">Latitude</th>
                      <th className="py-2 px-2">Longitude</th>
                      <th className="py-2 px-2">Plus Code / Link</th>
                      <th className="py-2 px-2">Source Reference</th>
                      <th className="py-2 px-2">Verification Status</th>
                      <th className="py-2 px-2">Validation / Warnings</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3DF]">
                    {importReport.rows.map((r, idx) => {
                      const skipped =
                        r.excluded ||
                        (rowSkipOverrides[r.rowKey] !== undefined
                          ? rowSkipOverrides[r.rowKey]
                          : r.skipByDefault);
                      const safeUrl = sanitizeHttpsMapsUrl(r.draft.googleMapsUrl);
                      return (
                        <tr key={r.rowKey} className={r.excluded ? 'bg-[#FEF2F2] opacity-80' : skipped ? 'opacity-60' : ''}>
                          <td className="py-2 px-2 align-top">
                            <input
                              type="checkbox"
                              disabled={r.excluded}
                              checked={!skipped}
                              onChange={(e) =>
                                setRowSkipOverrides((prev) => ({ ...prev, [r.rowKey]: !e.target.checked }))
                              }
                            />
                          </td>
                          <td className="py-2 px-2 align-top text-center">
                            <input
                              type="checkbox"
                              disabled={
                                r.excluded ||
                                !isFullAdmin ||
                                !isValidCoordPair(r.draft.latitude, r.draft.longitude) ||
                                r.issues.includes('OUTSIDE_NOWSHERA') ||
                                r.issues.includes('CONFLICT_COORDS_IN_BATCH') ||
                                r.issues.includes('CONFLICT_COORDS_EXISTING')
                              }
                              checked={r.draft.verificationStatus === 'FIELD_VERIFIED'}
                              title="Explicit admin approval required to mark FIELD_VERIFIED and publish"
                              onChange={(e) =>
                                handleUpdatePreviewField(idx, {
                                  verificationStatus: e.target.checked ? 'FIELD_VERIFIED' : 'SOURCE_VERIFIED',
                                  confidenceLevel: e.target.checked ? 'HIGH' : 'MEDIUM',
                                  isActive: e.target.checked,
                                })
                              }
                              className="accent-[#0E4D3A]"
                            />
                          </td>
                          <td className="py-2 px-2 align-top min-w-[160px]">
                            <input
                              type="text"
                              disabled={r.excluded}
                              value={r.draft.name}
                              onChange={(e) => handleUpdatePreviewField(idx, { name: e.target.value })}
                              className="w-full px-1.5 py-1 rounded border border-[#DCE3DF] bg-white text-[#14201B] font-semibold"
                            />
                            {r.draft.urduName && (
                              <div className="text-[10px] text-[#52635B] font-urdu-text mt-0.5" dir="rtl">
                                {r.draft.urduName}
                              </div>
                            )}
                            <div className="text-[9.5px] text-[#52635B] font-mono mt-0.5 truncate max-w-[155px]">
                              {r.computedId}
                            </div>
                          </td>
                          <td className="py-2 px-2 align-top min-w-[140px]">
                            <input
                              type="text"
                              disabled={r.excluded}
                              placeholder="Aliases / Roman"
                              defaultValue={[...(r.draft.aliases || []), ...(r.draft.romanNames || [])].join(', ')}
                              onBlur={(e) => {
                                const parsedList = splitListField(e.target.value);
                                handleUpdatePreviewField(idx, {
                                  aliases: parsedList,
                                  romanNames: [],
                                });
                              }}
                              className="w-full px-1.5 py-1 rounded border border-[#DCE3DF] bg-white text-[#14201B]"
                            />
                          </td>
                          <td className="py-2 px-2 align-top whitespace-nowrap">
                            <select
                              disabled={r.excluded}
                              value={r.draft.category}
                              onChange={(e) =>
                                handleUpdatePreviewField(idx, { category: e.target.value as LocalPlaceCategory })
                              }
                              className="px-1.5 py-1 rounded border border-[#DCE3DF] bg-white text-[#14201B]"
                            >
                              {LOCAL_PLACE_CATEGORIES.map((c) => (
                                <option key={c.value} value={c.value}>{c.label}</option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2 px-2 align-top min-w-[130px]">
                            <input
                              type="text"
                              disabled={r.excluded}
                              placeholder="Parent / locality"
                              value={r.draft.locality || r.draft.parentNameHint || r.draft.parentLocationId || ''}
                              onChange={(e) =>
                                handleUpdatePreviewField(idx, {
                                  locality: e.target.value,
                                  parentNameHint: e.target.value,
                                })
                              }
                              className="w-full px-1.5 py-1 rounded border border-[#DCE3DF] bg-white text-[#14201B]"
                            />
                            {(r.draft.phase || r.draft.block || r.draft.street) && (
                              <div className="text-[9.5px] text-[#52635B] mt-0.5">
                                {[r.draft.phase, r.draft.block, r.draft.street].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2 align-top whitespace-nowrap">
                            <input
                              type="text"
                              disabled={r.excluded}
                              placeholder="null"
                              value={r.draft.latitude ?? ''}
                              onChange={(e) => {
                                const nextLat = parseNullableNumber(e.target.value);
                                handleUpdatePreviewField(idx, {
                                  latitude: nextLat,
                                  verificationStatus:
                                    r.draft.verificationStatus === 'FIELD_VERIFIED' ? 'SOURCE_VERIFIED' : r.draft.verificationStatus,
                                  isActive: false,
                                });
                              }}
                              className="w-20 px-1.5 py-1 rounded border border-[#DCE3DF] bg-white text-[#14201B] font-mono"
                            />
                          </td>
                          <td className="py-2 px-2 align-top whitespace-nowrap">
                            <input
                              type="text"
                              disabled={r.excluded}
                              placeholder="null"
                              value={r.draft.longitude ?? ''}
                              onChange={(e) => {
                                const nextLng = parseNullableNumber(e.target.value);
                                handleUpdatePreviewField(idx, {
                                  longitude: nextLng,
                                  verificationStatus:
                                    r.draft.verificationStatus === 'FIELD_VERIFIED' ? 'SOURCE_VERIFIED' : r.draft.verificationStatus,
                                  isActive: false,
                                });
                              }}
                              className="w-20 px-1.5 py-1 rounded border border-[#DCE3DF] bg-white text-[#14201B] font-mono"
                            />
                          </td>
                          <td className="py-2 px-2 align-top min-w-[115px]">
                            <input
                              type="text"
                              disabled={r.excluded}
                              placeholder="Plus Code"
                              value={r.draft.plusCode || ''}
                              onChange={(e) => handleUpdatePreviewField(idx, { plusCode: e.target.value })}
                              className="w-full px-1.5 py-1 rounded border border-[#DCE3DF] bg-white text-[#14201B] font-mono"
                            />
                            {(() => {
                              const refHref = buildGoogleMapsReferenceUrl(
                                r.draft.latitude,
                                r.draft.longitude,
                                safeUrl,
                              );
                              return refHref ? (
                                <a
                                  href={refHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-[10px] text-[#0E4D3A] font-semibold hover:underline mt-0.5"
                                >
                                  <span>{safeUrl ? 'Maps URL' : 'Open Maps'}</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              ) : null;
                            })()}
                          </td>
                          <td className="py-2 px-2 align-top min-w-[140px]">
                            <input
                              type="text"
                              disabled={r.excluded}
                              placeholder="Source"
                              value={r.draft.source || ''}
                              onChange={(e) => handleUpdatePreviewField(idx, { source: e.target.value })}
                              className="w-full px-1.5 py-1 rounded border border-[#DCE3DF] bg-white text-[#14201B]"
                            />
                          </td>
                          <td className="py-2 px-2 align-top whitespace-nowrap">
                            <select
                              disabled={r.excluded || !isFullAdmin}
                              value={r.draft.verificationStatus}
                              onChange={(e) => {
                                const nextSt = e.target.value as LocalPlaceVerificationStatus;
                                handleUpdatePreviewField(idx, {
                                  verificationStatus: nextSt,
                                  confidenceLevel:
                                    nextSt === 'FIELD_VERIFIED' ? 'HIGH' : nextSt === 'SOURCE_VERIFIED' ? 'MEDIUM' : 'LOW',
                                  isActive: nextSt === 'FIELD_VERIFIED' && isValidCoordPair(r.draft.latitude, r.draft.longitude),
                                });
                              }}
                              className="px-1.5 py-1 rounded border border-[#DCE3DF] bg-white text-[#14201B]"
                            >
                              {LOCAL_PLACE_STATUSES.map((st) => (
                                <option key={st} value={st}>{st}</option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2 px-2 align-top max-w-[230px]">
                            {r.warnings.length === 0 ? (
                              <span className="text-[#0E4D3A] font-medium">Valid & ready</span>
                            ) : (
                              <ul className="space-y-0.5 text-[#9A5506]">
                                {r.warnings.map((w, wi) => (
                                  <li key={wi} className={r.excluded ? 'text-[#991B1B] font-semibold' : ''}>
                                    • {w}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  {isFullAdmin ? (
                    <label className="inline-flex items-center gap-2 text-xs text-[#52635B]">
                      <input
                        type="checkbox"
                        checked={overwriteVerified}
                        onChange={(e) => setOverwriteVerified(e.target.checked)}
                      />
                      <span>Allow overwriting existing FIELD_VERIFIED records (off by default)</span>
                    </label>
                  ) : (
                    <span className="text-xs text-[#9A5506]">
                      Dispatcher imports save strictly as unpublished NEEDS_REVIEW / UNVERIFIED.
                    </span>
                  )}
                  <p className="text-[11px] text-[#52635B]">
                    Will publish <strong>{previewFieldVerifiedCount}</strong> <code>FIELD_VERIFIED</code> record(s). All <code>SOURCE_VERIFIED</code>, <code>NEEDS_REVIEW</code>, and <code>UNVERIFIED</code> records remain unpublished.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={importing}
                  onClick={handleCommitBatch}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0E4D3A] text-white text-xs font-bold hover:bg-[#0B3E2F] disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>{importing ? 'Importing in batches…' : 'Commit Idempotent Import'}</span>
                </button>
              </div>

              {importResult && (
                <div className="rounded-xl border border-[#BBD3C8] bg-[#E7F0EC] px-3.5 py-2.5 text-xs text-[#0E4D3A]">
                  <strong>Result:</strong> Created {importResult.created} · Updated {importResult.updated} · Protected Verified Skipped {importResult.skippedVerified} · Excluded Skipped {importResult.skippedExcluded} · Failed {importResult.failed}
                  {importResult.errors.length > 0 && (
                    <div className="mt-1 text-[#991B1B]">{importResult.errors.join(' | ')}</div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Single Place Form */}
      {showForm && (
        <form
          onSubmit={handleSavePlace}
          className="bg-white border border-[#BBD3C8] rounded-2xl p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-[#14201B]">
              {editing ? `Edit Local Place: ${editing.name}` : 'Add Local Place'}
            </h4>
            <button type="button" onClick={resetForm} className="text-xs font-semibold text-[#52635B] hover:text-[#14201B]">
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Primary Name *</label>
              <input
                type="text"
                required
                value={fName}
                onChange={(e) => setFName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Urdu Name</label>
              <input
                type="text"
                dir="rtl"
                value={fUrdu}
                onChange={(e) => setFUrdu(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B] font-urdu-text"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Category</label>
              <select
                value={fCategory}
                onChange={(e) => setFCategory(e.target.value as LocalPlaceCategory)}
                className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
              >
                {LOCAL_PLACE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Parent Location (Optional)</label>
              <select
                value={fParentId}
                onChange={(e) => setFParentId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
              >
                <option value="">— Top-level / None —</option>
                {places
                  .filter((p) => p.id !== editing?.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Aliases (comma-separated)</label>
              <input
                type="text"
                value={fAliases}
                onChange={(e) => setFAliases(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Roman Urdu Variants</label>
              <input
                type="text"
                value={fRoman}
                onChange={(e) => setFRoman(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Locality / City</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="Locality"
                  value={fLocality}
                  onChange={(e) => setFLocality(e.target.value)}
                  className="w-1/2 px-2.5 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
                />
                <input
                  type="text"
                  placeholder="City"
                  value={fCity}
                  onChange={(e) => setFCity(e.target.value)}
                  className="w-1/2 px-2.5 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Phase / Block / Street</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="Phase"
                  value={fPhase}
                  onChange={(e) => setFPhase(e.target.value)}
                  className="w-1/3 px-2 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
                />
                <input
                  type="text"
                  placeholder="Block"
                  value={fBlock}
                  onChange={(e) => setFBlock(e.target.value)}
                  className="w-1/3 px-2 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
                />
                <input
                  type="text"
                  placeholder="Street"
                  value={fStreet}
                  onChange={(e) => setFStreet(e.target.value)}
                  className="w-1/3 px-2 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Latitude (leave blank if unknown)</label>
              <input
                type="text"
                value={fLat}
                onChange={(e) => setFLat(e.target.value)}
                placeholder="e.g., 33.98762"
                className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B] font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Longitude (leave blank if unknown)</label>
              <input
                type="text"
                value={fLng}
                onChange={(e) => setFLng(e.target.value)}
                placeholder="e.g., 72.00109"
                className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B] font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Plus Code</label>
              <input
                type="text"
                value={fPlusCode}
                onChange={(e) => setFPlusCode(e.target.value)}
                placeholder="e.g., X2Q2+4C"
                className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B] font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Google Maps URL (https:// only)</label>
              <input
                type="url"
                value={fMapsUrl}
                onChange={(e) => setFMapsUrl(e.target.value)}
                placeholder="https://maps.google.com/..."
                className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Verification Source Reference *</label>
              <input
                type="text"
                value={fSource}
                onChange={(e) => setFSource(e.target.value)}
                placeholder="OSM way/node ID, field GPS check, or research document name"
                className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Verification Status</label>
              <select
                disabled={!isFullAdmin}
                value={fStatus}
                onChange={(e) => setFStatus(e.target.value as LocalPlaceVerificationStatus)}
                className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
              >
                {LOCAL_PLACE_STATUSES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Confidence / Geometry</label>
              <div className="flex gap-1.5">
                <select
                  value={fConfidence}
                  onChange={(e) => setFConfidence(e.target.value as LocalPlaceConfidenceLevel)}
                  className="w-1/2 px-2 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
                >
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>
                <select
                  value={fGeom}
                  onChange={(e) => setFGeom(e.target.value as LocalPlaceGeometryType)}
                  className="w-1/2 px-2 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
                >
                  <option value="point">Point</option>
                  <option value="polygon_ref">Polygon ref</option>
                  <option value="unknown">Unknown</option>
                </select>
              </div>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-[11px] font-semibold text-[#52635B] mb-1">Notes</label>
              <input
                type="text"
                value={fNotes}
                onChange={(e) => setFNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
              />
            </div>
            <div className="flex items-end">
              <label className="inline-flex items-center gap-2 text-xs text-[#14201B] pb-2">
                <input
                  type="checkbox"
                  disabled={!isFullAdmin || fStatus !== 'FIELD_VERIFIED'}
                  checked={fStatus === 'FIELD_VERIFIED' && fIsActive}
                  onChange={(e) => setFIsActive(e.target.checked)}
                />
                <span>Publish to passenger search (FIELD_VERIFIED only)</span>
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={resetForm}
              className="px-3.5 py-2 rounded-xl border border-[#DCE3DF] text-xs font-semibold text-[#52635B] hover:text-[#14201B]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-[#0E4D3A] text-white text-xs font-bold hover:bg-[#0B3E2F] disabled:opacity-50"
            >
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Local Place'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter Bar */}
      <div className="bg-white border border-[#DCE3DF] rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, Urdu, alias, block, street, Plus Code…"
            className="sm:col-span-2 px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
          />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
          >
            <option value="ALL">All categories</option>
            {LOCAL_PLACE_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] text-[#14201B]"
          >
            <option value="ALL">All statuses</option>
            {LOCAL_PLACE_STATUSES.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          {loading ? (
            <p className="text-xs text-[#52635B] py-6 text-center">Loading localPlaces database…</p>
          ) : filteredPlaces.length === 0 ? (
            <div className="text-center py-8 space-y-2">
              <MapPin className="w-6 h-6 text-[#52635B] mx-auto opacity-60" />
              <p className="text-xs text-[#52635B]">
                {places.length === 0
                  ? 'No records in localPlaces yet. Click "Preview Workspace Seed" to import audited workspace records, or upload your research documents.'
                  : 'No places match the current filters.'}
              </p>
            </div>
          ) : (
            <table className="w-full text-xs text-left min-w-[920px]">
              <thead className="text-[#52635B] border-b border-[#DCE3DF]">
                <tr>
                  <th className="py-2 pr-3">Place & Hierarchy</th>
                  <th className="py-2 px-2">Category</th>
                  <th className="py-2 px-2">Coordinates & Links</th>
                  <th className="py-2 px-2">Status</th>
                  <th className="py-2 px-2">Source & Verifier</th>
                  <th className="py-2 pl-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE3DF]">
                {filteredPlaces.map((p) => {
                  const breadcrumb = formatPlaceBreadcrumb(p, byId);
                  const hasCoords = isValidCoordPair(p.latitude, p.longitude);
                  const safeUrl = sanitizeHttpsMapsUrl(p.googleMapsUrl);
                  const isConflict = conflictPlaceIds.has(p.id);
                  return (
                    <tr key={p.id} className={isConflict ? 'bg-[#FDF3E3]/60' : ''}>
                      <td className="py-2.5 pr-3 align-top max-w-[260px]">
                        <p className="font-semibold text-[#14201B]">{p.name}</p>
                        {p.urduName && (
                          <p className="text-[11px] text-[#52635B] font-urdu-text" dir="rtl">
                            {p.urduName}
                          </p>
                        )}
                        {breadcrumb && <p className="text-[10px] text-[#0E4D3A] mt-0.5">{breadcrumb}</p>}
                        {(p.aliases?.length > 0 || p.romanNames?.length > 0) && (
                          <p className="text-[10px] text-[#52635B] truncate">
                            {[...(p.aliases || []), ...(p.romanNames || [])].join(', ')}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 px-2 align-top whitespace-nowrap">
                        <span className="inline-block px-2 py-0.5 rounded bg-[#F6F8F6] border border-[#DCE3DF] text-[10px] font-semibold text-[#14201B]">
                          {formatCategoryLabel(p.category)}
                        </span>
                        <div className="text-[10px] text-[#52635B] mt-0.5 font-mono">{p.geometryType}</div>
                      </td>
                      <td className="py-2.5 px-2 align-top whitespace-nowrap">
                        {hasCoords ? (
                          <p className="font-mono text-[11px] text-[#14201B]">
                            {p.latitude?.toFixed(5)}, {p.longitude?.toFixed(5)}
                          </p>
                        ) : (
                          <p className="text-[11px] text-[#9A5506] font-semibold">Missing coords</p>
                        )}
                        {p.plusCode && (
                          <p className="font-mono text-[10px] text-[#52635B]">Plus: {p.plusCode}</p>
                        )}
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] text-[#0E4D3A] font-semibold hover:underline mt-0.5"
                          >
                            <span>Google Maps</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </td>
                      <td className="py-2.5 px-2 align-top whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${statusBadgeClass(p.verificationStatus)}`}
                        >
                          {formatStatusBadgeLabel(p.verificationStatus)}
                        </span>
                        <div className="text-[10px] text-[#52635B] mt-0.5">
                          {p.confidenceLevel} · {isLocalPlaceSearchable(p) ? 'Live' : 'Hidden'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 align-top max-w-[240px]">
                        <p className="text-[11px] text-[#14201B] truncate">{p.source || '—'}</p>
                        {p.notes && <p className="text-[10px] text-[#52635B] line-clamp-2">{p.notes}</p>}
                        {p.verifiedByName && (
                          <p className="text-[10px] text-[#0E4D3A] mt-0.5">
                            By {p.verifiedByName} ({(p.verifiedAt || '').slice(0, 10)})
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 pl-2 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {isFullAdmin && hasCoords && p.verificationStatus !== 'FIELD_VERIFIED' && (
                            <button
                              type="button"
                              onClick={() => handleQuickStatus(p, 'FIELD_VERIFIED', true)}
                              title="Approve FIELD_VERIFIED & Publish"
                              className="p-1.5 rounded-lg border border-[#BBD3C8] bg-[#E7F0EC] text-[#0E4D3A] hover:opacity-90"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditForm(p)}
                            title="Edit"
                            className="p-1.5 rounded-lg border border-[#DCE3DF] text-[#14201B] hover:bg-[#F6F8F6]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {isFullAdmin && p.isActive && (
                            <button
                              type="button"
                              onClick={() => handleQuickStatus(p, 'NEEDS_REVIEW', false)}
                              title="Unpublish / Review"
                              className="p-1.5 rounded-lg border border-[#F3D3A1] text-[#9A5506] hover:bg-[#FDF3E3]"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isFullAdmin && (
                            confirmDeleteId === p.id ? (
                              <button
                                type="button"
                                onClick={() => handleDelete(p)}
                                className="px-2 py-1 rounded-lg bg-[#991B1B] text-white text-[10px] font-bold"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(p.id)}
                                title="Delete"
                                className="p-1.5 rounded-lg border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
