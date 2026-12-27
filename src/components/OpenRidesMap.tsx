import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { AlertTriangle, Crosshair, RefreshCw, Route } from 'lucide-react';
import { NOWSHERA_CENTER, calculateDistanceKm } from '../lib/constants';
import {
  CARTO_FALLBACK_TILE,
  isValidGpsCoord,
  MAP_TILE_LAYERS,
  type MapLayerId,
} from '../lib/mapConfig';
import {
  fetchRoadDistance,
  geoJsonLineToLatLngs,
  type RoadDistanceResult,
} from '../lib/roadDistance';
import type { BookingRecord, Language } from '../lib/types';

interface Props {
  bookings: BookingRecord[];
  selectedId: string | null;
  onSelect: (booking: BookingRecord) => void;
  language: Language;
  heightClass?: string;
}

function makeFarePinIcon(fare: number, selected: boolean) {
  const bg = selected ? '#C26E08' : '#0E4D3A';
  const scale = selected ? 'transform:scale(1.12);z-index:500;' : '';
  const text = fare > 0 ? `Rs ${fare}` : 'Bid';
  return L.divIcon({
    className: 'carwaan-fare-pin',
    html: `<div style="display:inline-flex;align-items:center;justify-content:center;padding:4px 9px;border-radius:9999px;background:${bg};color:#fff;font-weight:800;font-size:11px;font-family:'IBM Plex Mono',monospace;white-space:nowrap;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.32);${scale}">${text}</div>`,
    iconSize: [64, 26],
    iconAnchor: [32, 13],
  });
}

function makeDestIcon() {
  return L.divIcon({
    className: 'carwaan-dest-dot',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:9999px;background:#C26E08;color:#fff;font-weight:800;font-size:11px;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.28);">D</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

export const OpenRidesMap: React.FC<Props> = ({
  bookings,
  selectedId,
  onSelect,
  language,
  heightClass = 'h-72 md:h-96',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const lastFitKeyRef = useRef('');
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const isUrdu = language === 'ur';

  const [activeLayer, setActiveLayer] = useState<MapLayerId>('streets');
  const [selectedRoute, setSelectedRoute] = useState<RoadDistanceResult | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  const selectedBooking = useMemo(
    () => bookings.find((b) => b.id === selectedId) || null,
    [bookings, selectedId],
  );

  // Fetch actual OSRM road route for whichever open ride is selected
  useEffect(() => {
    if (
      !selectedBooking ||
      !isValidGpsCoord(selectedBooking.pickupLat, selectedBooking.pickupLng) ||
      !isValidGpsCoord(selectedBooking.destLat, selectedBooking.destLng)
    ) {
      setSelectedRoute(null);
      setLoadingRoute(false);
      return;
    }

    let cancelled = false;
    setLoadingRoute(true);
    void fetchRoadDistance(
      selectedBooking.pickupLat,
      selectedBooking.pickupLng,
      selectedBooking.destLat,
      selectedBooking.destLng,
      { skipCache: retryToken > 0, retries: 1 },
    ).then((res) => {
      if (!cancelled) {
        setSelectedRoute(res);
        setLoadingRoute(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    selectedBooking?.id,
    selectedBooking?.pickupLat,
    selectedBooking?.pickupLng,
    selectedBooking?.destLat,
    selectedBooking?.destLng,
    retryToken,
  ]);

  const routeLatLngs = useMemo(
    () => geoJsonLineToLatLngs(selectedRoute?.geometry),
    [selectedRoute?.geometry],
  );
  const hasRealRoadRoute = selectedRoute?.source === 'osrm' && routeLatLngs.length >= 2;
  const routeUnavailable =
    Boolean(selectedBooking) &&
    !loadingRoute &&
    Boolean(selectedRoute?.routeUnavailable || (selectedRoute && !hasRealRoadRoute));

  const recenterMap = useCallback(() => {
    const map = mapRef.current;
    if (!map || !containerRef.current || containerRef.current.offsetWidth === 0) return;
    const pts: [number, number][] = [];
    if (hasRealRoadRoute) {
      for (const pt of routeLatLngs) pts.push(pt);
    }
    for (const b of bookings) {
      if (isValidGpsCoord(b.pickupLat, b.pickupLng)) pts.push([b.pickupLat, b.pickupLng]);
    }
    if (selectedBooking && isValidGpsCoord(selectedBooking.destLat, selectedBooking.destLng)) {
      pts.push([selectedBooking.destLat, selectedBooking.destLng]);
    }
    if (pts.length > 0) {
      map.fitBounds(L.latLngBounds(pts), { padding: [46, 46], maxZoom: 15 });
    }
  }, [bookings, selectedBooking, hasRealRoadRoute, routeLatLngs]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [NOWSHERA_CENTER.lat, NOWSHERA_CENTER.lng],
      zoom: 13,
      zoomControl: true,
    });

    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const invalidate = () => mapRef.current?.invalidateSize({ animate: false });
    const t1 = window.setTimeout(invalidate, 100);
    const t2 = window.setTimeout(invalidate, 350);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(invalidate);
      ro.observe(el);
    }

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      if (ro) ro.disconnect();
      map.remove();
      mapRef.current = null;
      baseLayerRef.current = null;
      layerRef.current = null;
      lastFitKeyRef.current = '';
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
      baseLayerRef.current = null;
    }

    const cfg = MAP_TILE_LAYERS[activeLayer];
    const layer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {}),
    });

    let errCount = 0;
    let fallbackAdded = false;
    layer.on('tileerror', () => {
      errCount += 1;
      if (fallbackAdded || errCount < 3) return;
      fallbackAdded = true;
      const fallback = L.tileLayer(CARTO_FALLBACK_TILE.url, {
        attribution: CARTO_FALLBACK_TILE.attribution,
        maxZoom: CARTO_FALLBACK_TILE.maxZoom,
        subdomains: CARTO_FALLBACK_TILE.subdomains,
      });
      if (mapRef.current) {
        if (baseLayerRef.current) mapRef.current.removeLayer(baseLayerRef.current);
        fallback.addTo(mapRef.current);
        fallback.bringToBack();
        baseLayerRef.current = fallback;
      }
    });

    layer.addTo(map);
    layer.bringToBack();
    baseLayerRef.current = layer;
  }, [activeLayer]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const fitPoints: [number, number][] = [];

    // 1. Draw solid CARwaan forest-green road route for selected ride (no straight fallback line)
    if (selectedBooking && hasRealRoadRoute) {
      L.polyline(routeLatLngs, {
        color: '#FFFFFF',
        weight: 8,
        opacity: 0.72,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);
      L.polyline(routeLatLngs, {
        color: '#0E4D3A',
        weight: 5,
        opacity: 0.92,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);
      for (const pt of routeLatLngs) {
        fitPoints.push(pt);
      }
    }

    // 2. Render open ride fare pins
    for (const b of bookings) {
      if (!isValidGpsCoord(b.pickupLat, b.pickupLng)) continue;
      const fare = b.finalFare > 0 ? b.finalFare : b.suggestedFare;
      const isSelected = b.id === selectedId;
      const km =
        isSelected && hasRealRoadRoute && selectedRoute
          ? selectedRoute.distanceKm
          : b.distanceKm && b.distanceKm > 0
            ? b.distanceKm
            : calculateDistanceKm(b.pickupLat, b.pickupLng, b.destLat, b.destLng);

      const marker = L.marker([b.pickupLat, b.pickupLng], {
        icon: makeFarePinIcon(fare, isSelected),
        zIndexOffset: isSelected ? 500 : 100,
      }).addTo(group);

      marker.on('click', () => {
        onSelectRef.current(b);
      });

      marker.bindTooltip(
        `${b.pickupLocation} → ${b.destination} (${b.passengerCount} pax · ${km} km${!isSelected && !b.distanceKm ? ' est.' : ''})`,
        { direction: 'top', offset: [0, -14] },
      );

      fitPoints.push([b.pickupLat, b.pickupLng]);
    }

    // 3. Render destination pin for selected booking
    if (selectedBooking && isValidGpsCoord(selectedBooking.destLat, selectedBooking.destLng)) {
      L.marker([selectedBooking.destLat, selectedBooking.destLng], {
        icon: makeDestIcon(),
        zIndexOffset: 450,
      })
        .bindPopup(selectedBooking.destination)
        .addTo(group);
      fitPoints.push([selectedBooking.destLat, selectedBooking.destLng]);
    }

    const fitKey = `${bookings.map((b) => b.id).join(',')}|${selectedId || ''}|${hasRealRoadRoute ? `r${routeLatLngs.length}` : 'nr'}`;
    if (fitPoints.length > 0 && fitKey !== lastFitKeyRef.current) {
      lastFitKeyRef.current = fitKey;
      const bounds = L.latLngBounds(fitPoints);
      if (containerRef.current && containerRef.current.offsetWidth > 0) {
        map.fitBounds(bounds, { padding: [46, 46], maxZoom: 15 });
      }
    }
  }, [bookings, selectedId, selectedBooking, hasRealRoadRoute, routeLatLngs, selectedRoute]);

  const fallbackKm = selectedBooking
    ? selectedBooking.distanceKm && selectedBooking.distanceKm > 0
      ? selectedBooking.distanceKm
      : calculateDistanceKm(
          selectedBooking.pickupLat,
          selectedBooking.pickupLng,
          selectedBooking.destLat,
          selectedBooking.destLng,
        )
    : 0;

  return (
    <div className="space-y-2">
      <div className={`relative w-full ${heightClass} rounded-2xl overflow-hidden border border-[#DCE3DF] bg-[#E7ECE9]`}>
        <div ref={containerRef} className="h-full w-full" />

        <div className="absolute top-2.5 end-2.5 z-[400] flex items-center gap-0.5 rounded-xl border border-[#DCE3DF] bg-white/95 p-0.5 shadow-sm backdrop-blur-sm">
          {(['streets', 'osm', 'satellite'] as MapLayerId[]).map((layerId) => {
            const cfg = MAP_TILE_LAYERS[layerId];
            const active = activeLayer === layerId;
            return (
              <button
                key={layerId}
                type="button"
                onClick={() => setActiveLayer(layerId)}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-colors ${
                  active ? 'bg-[#0E4D3A] text-white' : 'text-[#52635B] hover:bg-[#F6F8F6]'
                }`}
              >
                {isUrdu ? cfg.labelUr : cfg.labelEn}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={recenterMap}
          title={isUrdu ? 'دوبارہ مرکز میں لائیں' : 'Recenter map'}
          aria-label={isUrdu ? 'دوبارہ مرکز میں لائیں' : 'Recenter map'}
          className="absolute bottom-3 end-2.5 z-[400] w-9 h-9 rounded-xl border border-[#DCE3DF] bg-white/95 shadow-sm flex items-center justify-center text-[#14201B] hover:bg-[#F6F8F6]"
        >
          <Crosshair className="w-4 h-4" />
        </button>
      </div>

      {selectedBooking && hasRealRoadRoute && selectedRoute && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#BBD3C8] bg-[#E7F0EC]/70 px-3 py-1.5 text-[11px] font-semibold text-[#0E4D3A]">
          <Route className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            {selectedBooking.pickupLocation} → {selectedBooking.destination}
          </span>
          <span className="font-mono tabular-nums ms-auto">
            {selectedRoute.distanceKm} km · ~{selectedRoute.durationMin} min
          </span>
        </div>
      )}

      {routeUnavailable && selectedBooking && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F3D39B] bg-[#FDF3E3] px-3 py-2 text-[11px] text-[#7C4A03]">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isUrdu
                ? `سڑک کا راستہ عارضی طور پر دستیاب نہیں ہے۔ فاصلہ (~${fallbackKm} km) تخمینہ ہے۔`
                : `Road route temporarily unavailable — approx. distance (~${fallbackKm} km) is an estimate.`}
            </span>
          </span>
          <button
            type="button"
            onClick={() => setRetryToken((n) => n + 1)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#D49A45] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#7C4A03]"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{isUrdu ? 'دوبارہ' : 'Retry'}</span>
          </button>
        </div>
      )}

      <p className="text-[11px] text-[#52635B]">
        {isUrdu
          ? 'کسی بھی کرایہ پن پر ٹیپ کریں تاکہ اصل سڑک کا راستہ دیکھیں اور قبول کریں۔'
          : 'Tap any fare pin on the map to preview the real road route and accept the official fare.'}
      </p>
    </div>
  );
};
