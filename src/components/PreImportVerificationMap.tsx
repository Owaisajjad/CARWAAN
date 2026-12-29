import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  CheckSquare,
  ExternalLink,
  Layers,
  MapPin,
  Move,
  RotateCcw,
  ShieldCheck,
  Square,
} from 'lucide-react';
import {
  buildGoogleMapsReferenceUrl,
  formatCategoryLabel,
  formatStatusBadgeLabel,
  isValidCoordPair,
  isWithinNowsheraBounds,
  parseNullableNumber,
  type LocalPlaceDraft,
  type LocalPlaceVerificationStatus,
} from '../lib/localPlaces';
import { MAP_TILE_LAYERS } from '../lib/mapConfig';
import { NOWSHERA_CENTER } from '../lib/constants';

export interface VerificationMapItem {
  key: string;
  draftIndex?: number;
  id: string;
  name: string;
  urduName: string;
  category: string;
  geometryType: string;
  latitude: number | null;
  longitude: number | null;
  source: string;
  notes: string;
  googleMapsUrl: string;
  verificationStatus: LocalPlaceVerificationStatus;
  isActive: boolean;
  isApprox?: boolean;
  sourceMode: 'preview' | 'stored';
}

interface Props {
  items: VerificationMapItem[];
  isFullAdmin: boolean;
  isUrdu?: boolean;
  onUpdateCoords?: (item: VerificationMapItem, lat: number | null, lng: number | null) => void;
  onToggleFieldVerified?: (item: VerificationMapItem, approved: boolean) => void;
  onSetStatus?: (item: VerificationMapItem, status: LocalPlaceVerificationStatus) => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function pinColor(status: LocalPlaceVerificationStatus): string {
  if (status === 'FIELD_VERIFIED') return '#0E4D3A';
  if (status === 'SOURCE_VERIFIED') return '#D97706';
  if (status === 'NEEDS_REVIEW') return '#B91C1C';
  return '#52635B';
}

function statusPillClass(status: LocalPlaceVerificationStatus): string {
  if (status === 'FIELD_VERIFIED') return 'bg-[#E7F0EC] text-[#0E4D3A] border-[#BBD3C8]';
  if (status === 'SOURCE_VERIFIED') return 'bg-[#FEF3C7] text-[#9A5506] border-[#F3D3A1]';
  if (status === 'NEEDS_REVIEW') return 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]';
  return 'bg-[#F6F8F6] text-[#52635B] border-[#DCE3DF]';
}

function makeVerificationIcon(
  num: number,
  color: string,
  label: string,
  selected: boolean,
  draggable: boolean,
) {
  const safeLabel = escapeHtml(label.length > 22 ? `${label.slice(0, 21)}…` : label);
  const ring = selected ? '0 0 0 3px rgba(14,77,58,0.28), 0 4px 10px rgba(0,0,0,0.3)' : '0 2px 6px rgba(0,0,0,0.28)';
  const cursor = draggable ? 'grab' : 'pointer';
  return L.divIcon({
    className: 'carwaan-verify-pin',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `
      <div style="position:relative;display:flex;align-items:center;cursor:${cursor};">
        <div style="
          width:${selected ? 30 : 26}px;
          height:${selected ? 30 : 26}px;
          border-radius:9999px;
          background:${color};
          color:#FFFFFF;
          border:2.5px solid #FFFFFF;
          box-shadow:${ring};
          display:flex;
          align-items:center;
          justify-content:center;
          font-size:11px;
          font-weight:800;
          font-family:system-ui,sans-serif;
          flex-shrink:0;
        ">${num}</div>
        <span style="
          margin-left:5px;
          background:${selected ? '#14201B' : 'rgba(255,255,255,0.95)'};
          color:${selected ? '#FFFFFF' : '#14201B'};
          border:1px solid ${selected ? '#14201B' : '#DCE3DF'};
          border-radius:6px;
          padding:2px 6px;
          font-size:10px;
          font-weight:700;
          white-space:nowrap;
          box-shadow:0 1px 4px rgba(0,0,0,0.16);
          pointer-events:none;
        ">${safeLabel}</span>
      </div>
    `,
  });
}

export const PreImportVerificationMap: React.FC<Props> = ({
  items,
  isFullAdmin,
  isUrdu = false,
  onUpdateCoords,
  onToggleFieldVerified,
  onSetStatus,
}) => {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersGroupRef = useRef<L.LayerGroup | null>(null);

  const [basemap, setBasemap] = useState<'streets' | 'satellite'>('streets');
  const [dragEnabled, setDragEnabled] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [editLat, setEditLat] = useState('');
  const [editLng, setEditLng] = useState('');
  const [coordFeedback, setCoordFeedback] = useState('');

  const plottedItems = useMemo(
    () => items.filter((it) => isValidCoordPair(it.latitude, it.longitude)),
    [items],
  );
  const unplottedCount = items.length - plottedItems.length;

  const selectedItem = useMemo(
    () => plottedItems.find((it) => it.key === selectedKey) || plottedItems[0] || null,
    [plottedItems, selectedKey],
  );

  useEffect(() => {
    if (selectedItem) {
      setEditLat(selectedItem.latitude !== null ? String(selectedItem.latitude) : '');
      setEditLng(selectedItem.longitude !== null ? String(selectedItem.longitude) : '');
      setCoordFeedback('');
    }
  }, [selectedItem?.key, selectedItem?.latitude, selectedItem?.longitude]);

  const counts = useMemo(() => {
    let fieldVerified = 0;
    let sourceVerified = 0;
    let needsReview = 0;
    for (const it of plottedItems) {
      if (it.verificationStatus === 'FIELD_VERIFIED') fieldVerified += 1;
      else if (it.verificationStatus === 'SOURCE_VERIFIED') sourceVerified += 1;
      else needsReview += 1;
    }
    return { fieldVerified, sourceVerified, needsReview };
  }, [plottedItems]);

  // Keep latest callbacks accessible from Leaflet handlers without rebuilding the map
  const onUpdateCoordsRef = useRef(onUpdateCoords);
  onUpdateCoordsRef.current = onUpdateCoords;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const map = L.map(mapElRef.current, {
      center: [NOWSHERA_CENTER.lat, NOWSHERA_CENTER.lng],
      zoom: 13,
      zoomControl: true,
      scrollWheelZoom: true,
    });
    const cfg = MAP_TILE_LAYERS.map;
    const layer = L.tileLayer(cfg.rasterLightUrl, {
      maxZoom: cfg.maxZoom,
      subdomains: cfg.rasterSubdomains || 'abcd',
      attribution: cfg.rasterAttribution,
    }).addTo(map);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    tileLayerRef.current = layer;
    markersGroupRef.current = group;

    const timer = window.setTimeout(() => map.invalidateSize(), 120);
    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersGroupRef.current = null;
    };
  }, []);

  // Switch between Street & Satellite basemap tiles
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }
    const cfg = basemap === 'satellite' ? MAP_TILE_LAYERS.satellite : MAP_TILE_LAYERS.map;
    tileLayerRef.current = L.tileLayer(cfg.rasterLightUrl, {
      maxZoom: cfg.maxZoom,
      ...(cfg.rasterSubdomains ? { subdomains: cfg.rasterSubdomains } : {}),
      attribution: cfg.rasterAttribution,
    }).addTo(map);
  }, [basemap]);

  // Render strictly point markers (zero artificial boundaries, zero rough OSM outlines)
  useEffect(() => {
    const group = markersGroupRef.current;
    const map = mapRef.current;
    if (!group || !map) return;
    group.clearLayers();

    plottedItems.forEach((item, idx) => {
      const lat = item.latitude as number;
      const lng = item.longitude as number;
      const isSelected = selectedItem?.key === item.key;
      const marker = L.marker([lat, lng], {
        icon: makeVerificationIcon(
          idx + 1,
          pinColor(item.verificationStatus),
          item.name,
          isSelected,
          dragEnabled && Boolean(onUpdateCoordsRef.current),
        ),
        draggable: dragEnabled && Boolean(onUpdateCoordsRef.current),
        zIndexOffset: isSelected ? 1000 : idx + 10,
      });

      const mapsHref = buildGoogleMapsReferenceUrl(lat, lng, item.googleMapsUrl);
      const safeName = escapeHtml(item.name);
      const safeSource = escapeHtml(item.source || '—');
      const safeStatus = escapeHtml(item.verificationStatus);
      marker.bindPopup(
        `<div style="font-family:system-ui,sans-serif;font-size:11px;line-height:1.4;min-width:190px;color:#14201B;">
          <div style="font-weight:800;font-size:12px;">${idx + 1}. ${safeName}</div>
          <div style="font-family:monospace;margin-top:2px;color:#0E4D3A;">${lat.toFixed(5)}, ${lng.toFixed(5)}</div>
          <div style="margin-top:3px;"><strong>Status:</strong> ${safeStatus}</div>
          <div style="margin-top:2px;color:#52635B;"><strong>Source:</strong> ${safeSource}</div>
          ${mapsHref ? `<a href="${escapeHtml(mapsHref)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:5px;color:#0E4D3A;font-weight:700;text-decoration:underline;">Open Google Maps ↗</a>` : ''}
        </div>`,
      );

      marker.on('click', () => {
        setSelectedKey(item.key);
      });

      if (dragEnabled && onUpdateCoordsRef.current) {
        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          const newLat = Number(pos.lat.toFixed(6));
          const newLng = Number(pos.lng.toFixed(6));
          setSelectedKey(item.key);
          onUpdateCoordsRef.current?.(item, newLat, newLng);
          setCoordFeedback(
            isWithinNowsheraBounds(newLat, newLng)
              ? `Updated pin in preview to ${newLat}, ${newLng} (not saved to Firestore).`
              : `Warning: ${newLat}, ${newLng} is outside typical Nowshera bounds.`,
          );
        });
      }

      marker.addTo(group);
    });
  }, [plottedItems, selectedItem?.key, dragEnabled]);

  // Fit bounds when plotted set count changes
  const plottedCount = plottedItems.length;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || plottedCount === 0) return;
    const bounds = L.latLngBounds(
      plottedItems.map((it) => [it.latitude as number, it.longitude as number] as [number, number]),
    );
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 14 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plottedCount]);

  const handleFitAll = () => {
    const map = mapRef.current;
    if (!map || plottedItems.length === 0) return;
    const bounds = L.latLngBounds(
      plottedItems.map((it) => [it.latitude as number, it.longitude as number] as [number, number]),
    );
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [44, 44], maxZoom: 14 });
  };

  const handleFocusItem = (item: VerificationMapItem) => {
    setSelectedKey(item.key);
    if (mapRef.current && isValidCoordPair(item.latitude, item.longitude)) {
      mapRef.current.setView([item.latitude as number, item.longitude as number], 16, { animate: true });
    }
  };

  const handleApplyManualCoords = () => {
    if (!selectedItem || !onUpdateCoords) return;
    const lat = parseNullableNumber(editLat);
    const lng = parseNullableNumber(editLng);
    if (!isValidCoordPair(lat, lng)) {
      setCoordFeedback('Enter valid latitude (-90..90) and longitude (-180..180).');
      return;
    }
    const fixedLat = Number((lat as number).toFixed(6));
    const fixedLng = Number((lng as number).toFixed(6));
    onUpdateCoords(selectedItem, fixedLat, fixedLng);
    mapRef.current?.setView([fixedLat, fixedLng], 16, { animate: true });
    setCoordFeedback(
      isWithinNowsheraBounds(fixedLat, fixedLng)
        ? `Manual coordinates applied to preview (${fixedLat}, ${fixedLng}). Nothing written to Firestore.`
        : `Warning: (${fixedLat}, ${fixedLng}) is outside typical Nowshera bounds — flagged NEEDS_REVIEW.`,
    );
  };

  const selectedMapsUrl = selectedItem
    ? buildGoogleMapsReferenceUrl(selectedItem.latitude, selectedItem.longitude, selectedItem.googleMapsUrl)
    : '';

  return (
    <div className="bg-white border border-[#BBD3C8] rounded-2xl p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-[#14201B] flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#0E4D3A]" />
            <span>Pre-Import Geographic Verification Map (Point Pins Only — No Boundaries)</span>
          </h4>
          <p className="text-[11px] text-[#52635B] mt-0.5">
            Plots <strong>{plottedItems.length}</strong> coordinate record(s) at their exact source coordinates.{' '}
            <strong>{unplottedCount}</strong> record(s) without verified coordinates stay unpublished and off the map.
            No artificial or rough OSM boundaries are drawn.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-xl border border-[#DCE3DF] overflow-hidden text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setBasemap('streets')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 ${
                basemap === 'streets' ? 'bg-[#0E4D3A] text-white' : 'bg-white text-[#14201B] hover:bg-[#F6F8F6]'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span>Streets</span>
            </button>
            <button
              type="button"
              onClick={() => setBasemap('satellite')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 ${
                basemap === 'satellite' ? 'bg-[#0E4D3A] text-white' : 'bg-white text-[#14201B] hover:bg-[#F6F8F6]'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span>Satellite</span>
            </button>
          </div>
          {onUpdateCoords && (
            <button
              type="button"
              onClick={() => setDragEnabled((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold ${
                dragEnabled
                  ? 'border-[#D97706] bg-[#FEF3C7] text-[#9A5506]'
                  : 'border-[#DCE3DF] bg-white text-[#14201B] hover:bg-[#F6F8F6]'
              }`}
            >
              <Move className="w-3 h-3" />
              <span>{dragEnabled ? 'Drag Pins: ON' : 'Drag Pins: OFF'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleFitAll}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#DCE3DF] bg-white text-[#14201B] text-[11px] font-semibold hover:bg-[#F6F8F6]"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Fit All ({plottedItems.length})</span>
          </button>
        </div>
      </div>

      {/* Status Legend */}
      <div className="flex flex-wrap items-center gap-3 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#0E4D3A]">
          <span className="w-3 h-3 rounded-full bg-[#0E4D3A] inline-block" />
          FIELD_VERIFIED ({counts.fieldVerified}) — Eligible to publish
        </span>
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#9A5506]">
          <span className="w-3 h-3 rounded-full bg-[#D97706] inline-block" />
          SOURCE_VERIFIED ({counts.sourceVerified}) — OSM source only, unpublished
        </span>
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#991B1B]">
          <span className="w-3 h-3 rounded-full bg-[#B91C1C] inline-block" />
          NEEDS_REVIEW ({counts.needsReview}) — Unpublished
        </span>
      </div>

      {/* Critical Disambiguation Banner: ASC Housing Society vs ASC Colony vs A.C. Colony */}
      <div className="rounded-xl border border-[#F3D3A1] bg-[#FDF3E3] p-3 text-[11px] text-[#7C4A03]">
        <div className="flex items-center gap-1.5 font-bold mb-1.5">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Critical Disambiguation — Never Treat These 3 Localities as Interchangeable</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <div className="rounded-lg bg-white/90 border border-[#F3D3A1] px-2.5 py-2">
            <strong className="text-[#14201B] block">1. ASC Housing Society</strong>
            <span className="font-mono text-[#0E4D3A]">33.98762, 72.00109</span>
            <p className="text-[10px] text-[#52635B] mt-0.5">
              Plotted on this map from OSM nodes 3248777067, 2781572271, 8987768317. Kept as SOURCE_VERIFIED until field check.
            </p>
          </div>
          <div className="rounded-lg bg-white/90 border border-[#FECACA] px-2.5 py-2">
            <strong className="text-[#991B1B] block">2. ASC Colony (Excluded)</strong>
            <span className="font-mono text-[#991B1B]">Not plotted / removed</span>
            <p className="text-[10px] text-[#52635B] mt-0.5">
              Removed from live map per user request. Note: OSM erroneously tags node 3248777068 (33.97533, 71.98299) as &ldquo;A C colony&rdquo;.
            </p>
          </div>
          <div className="rounded-lg bg-white/90 border border-[#DCE3DF] px-2.5 py-2">
            <strong className="text-[#14201B] block">3. A.C. Colony (Unpublished)</strong>
            <span className="font-mono text-[#52635B]">null, null (NEEDS_REVIEW)</span>
            <p className="text-[10px] text-[#52635B] mt-0.5">
              Not plotted — no verified coordinates stored. East side toward Hakim Abad per Google Maps ref; never invent coordinates.
            </p>
          </div>
        </div>
      </div>

      {plottedItems.length === 0 ? (
        <div className="rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-6 text-center text-xs text-[#52635B]">
          No coordinate records are loaded yet. Click <strong>Preview Workspace Seed</strong> to inspect all 14 proposed OSM coordinate pins before any Firestore import.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Interactive Map */}
          <div className="xl:col-span-8 space-y-2">
            <div
              ref={mapElRef}
              className="w-full h-[460px] rounded-xl overflow-hidden border border-[#DCE3DF] bg-[#EAEFED] relative z-0"
            />
            {dragEnabled && (
              <p className="text-[11px] text-[#9A5506] font-medium">
                Drag mode active: moving a pin updates coordinates <strong>only in this local preview</strong> (reverts status to SOURCE_VERIFIED if changed) and never writes to Firestore.
              </p>
            )}
          </div>

          {/* Selected Location Inspector & Approval Panel */}
          <div className="xl:col-span-4 space-y-3">
            {selectedItem && (
              <div className="rounded-xl border border-[#BBD3C8] bg-[#F6F8F6] p-3.5 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[#14201B]">{selectedItem.name}</p>
                    {selectedItem.urduName && (
                      <p className="text-xs text-[#52635B] font-urdu-text" dir="rtl">
                        {selectedItem.urduName}
                      </p>
                    )}
                    <p className="text-[10px] font-mono text-[#52635B] mt-0.5">{selectedItem.id}</p>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded border text-[10px] font-bold ${statusPillClass(
                      selectedItem.verificationStatus,
                    )}`}
                  >
                    {selectedItem.verificationStatus}
                  </span>
                </div>

                <div className="space-y-1 text-[11px]">
                  <p>
                    <strong className="text-[#52635B]">Category:</strong>{' '}
                    <span className="text-[#14201B]">{formatCategoryLabel(selectedItem.category, isUrdu)}</span>{' '}
                    <span className="font-mono text-[10px] text-[#52635B]">({selectedItem.geometryType})</span>
                  </p>
                  <p>
                    <strong className="text-[#52635B]">Source:</strong>{' '}
                    <span className="text-[#14201B]">{selectedItem.source || '—'}</span>
                  </p>
                  {selectedItem.notes && (
                    <p className="text-[#52635B] leading-snug">{selectedItem.notes}</p>
                  )}
                  {selectedItem.isApprox && (
                    <p className="text-[#9A5506] font-semibold">
                      Flagged approximate / rough OSM outline — boundary NOT rendered.
                    </p>
                  )}
                </div>

                {/* Manual Coordinate Correction */}
                <div className="space-y-1.5 border-t border-[#DCE3DF] pt-2.5">
                  <label className="block text-[11px] font-bold text-[#14201B]">
                    Coordinates (manual correction)
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={editLat}
                      onChange={(e) => setEditLat(e.target.value)}
                      placeholder="Latitude"
                      disabled={!onUpdateCoords}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCE3DF] bg-white font-mono text-[11px] text-[#14201B]"
                    />
                    <input
                      type="text"
                      value={editLng}
                      onChange={(e) => setEditLng(e.target.value)}
                      placeholder="Longitude"
                      disabled={!onUpdateCoords}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCE3DF] bg-white font-mono text-[11px] text-[#14201B]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {onUpdateCoords && (
                      <button
                        type="button"
                        onClick={handleApplyManualCoords}
                        className="px-2.5 py-1.5 rounded-lg bg-[#14201B] text-white text-[11px] font-semibold hover:opacity-90"
                      >
                        Apply Coords to Preview
                      </button>
                    )}
                    {selectedMapsUrl && (
                      <a
                        href={selectedMapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#0E4D3A] bg-white text-[#0E4D3A] text-[11px] font-semibold hover:bg-[#E7F0EC]"
                      >
                        <span>Google Maps</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  {coordFeedback && (
                    <p className="text-[10.5px] text-[#0E4D3A] font-medium">{coordFeedback}</p>
                  )}
                </div>

                {/* Individual Admin Approval Control */}
                <div className="border-t border-[#DCE3DF] pt-2.5 space-y-2">
                  <button
                    type="button"
                    disabled={!isFullAdmin || !onToggleFieldVerified}
                    onClick={() =>
                      onToggleFieldVerified?.(
                        selectedItem,
                        selectedItem.verificationStatus !== 'FIELD_VERIFIED',
                      )
                    }
                    className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition ${
                      selectedItem.verificationStatus === 'FIELD_VERIFIED'
                        ? 'bg-[#0E4D3A] text-white border-[#0E4D3A]'
                        : 'bg-white text-[#14201B] border-[#BBD3C8] hover:bg-[#E7F0EC]'
                    } disabled:opacity-50`}
                  >
                    {selectedItem.verificationStatus === 'FIELD_VERIFIED' ? (
                      <CheckSquare className="w-4 h-4 shrink-0" />
                    ) : (
                      <Square className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {selectedItem.verificationStatus === 'FIELD_VERIFIED'
                        ? 'FIELD_VERIFIED Approved (Publishable)'
                        : 'Approve as FIELD_VERIFIED'}
                    </span>
                  </button>
                  {onSetStatus && isFullAdmin && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSetStatus(selectedItem, 'SOURCE_VERIFIED')}
                        className="flex-1 px-2 py-1 rounded-lg border border-[#F3D3A1] bg-[#FEF3C7] text-[#9A5506] text-[10px] font-semibold"
                      >
                        Keep SOURCE_VERIFIED
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetStatus(selectedItem, 'NEEDS_REVIEW')}
                        className="flex-1 px-2 py-1 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] text-[10px] font-semibold"
                      >
                        Flag NEEDS_REVIEW
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Quick List of All Plotted Locations with Individual Checkboxes */}
            <div className="rounded-xl border border-[#DCE3DF] overflow-hidden max-h-[250px] overflow-y-auto divide-y divide-[#DCE3DF]">
              {plottedItems.map((it, idx) => {
                const isSelected = selectedItem?.key === it.key;
                const isFieldApproved = it.verificationStatus === 'FIELD_VERIFIED';
                const href = buildGoogleMapsReferenceUrl(it.latitude, it.longitude, it.googleMapsUrl);
                return (
                  <div
                    key={it.key}
                    className={`px-2.5 py-2 flex items-start gap-2 text-[11px] ${
                      isSelected ? 'bg-[#E7F0EC]' : 'bg-white hover:bg-[#F6F8F6]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!isFullAdmin || !onToggleFieldVerified}
                      checked={isFieldApproved}
                      onChange={(e) => onToggleFieldVerified?.(it, e.target.checked)}
                      title="Approve as FIELD_VERIFIED"
                      className="mt-0.5 accent-[#0E4D3A]"
                    />
                    <button
                      type="button"
                      onClick={() => handleFocusItem(it)}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className="inline-flex w-4 h-4 rounded-full text-[9px] font-bold text-white items-center justify-center shrink-0"
                          style={{ backgroundColor: pinColor(it.verificationStatus) }}
                        >
                          {idx + 1}
                        </span>
                        <span className="font-semibold text-[#14201B] truncate">{it.name}</span>
                      </div>
                      <div className="font-mono text-[10px] text-[#52635B] mt-0.5">
                        {it.latitude?.toFixed(5)}, {it.longitude?.toFixed(5)} ·{' '}
                        <span className="font-sans font-semibold">
                          {formatStatusBadgeLabel(it.verificationStatus, isUrdu)}
                        </span>
                      </div>
                    </button>
                    {href && (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open Google Maps"
                        className="p-1 text-[#0E4D3A] hover:bg-white rounded"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Compact Audit Status Strip */}
      <div className="flex items-center gap-2 text-[11px] text-[#52635B] pt-1">
        <ShieldCheck className="w-3.5 h-3.5 text-[#0E4D3A] shrink-0" />
        <span>
          <strong>Audit safety:</strong> Changes made on this verification map update local preview state only. Zero Firestore writes occur until you explicitly approve and commit.
        </span>
      </div>
    </div>
  );
};

export function draftsToVerificationItems(
  drafts: LocalPlaceDraft[],
  computedIds: string[],
): VerificationMapItem[] {
  return drafts.map((d, idx) => ({
    key: `row_${idx}`,
    draftIndex: idx,
    id: computedIds[idx] || d.id || `lp_row_${idx}`,
    name: d.name,
    urduName: d.urduName || '',
    category: d.category,
    geometryType: d.geometryType,
    latitude: d.latitude,
    longitude: d.longitude,
    source: d.source || '',
    notes: d.notes || '',
    googleMapsUrl: d.googleMapsUrl || '',
    verificationStatus: d.verificationStatus,
    isActive: Boolean(d.isActive),
    isApprox: Boolean(d.isApprox),
    sourceMode: 'preview',
  }));
}
