import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AttributionControl,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  type GeoJSONSource,
} from 'maplibre-gl';
import L from 'leaflet';
import { AlertTriangle, Crosshair, RefreshCw, Route } from 'lucide-react';
import { NOWSHERA_CENTER, calculateDistanceKm } from '../lib/constants';
import {
  DEFAULT_MAP_LAYER_ID,
  ensureMapLibreWorker,
  isValidGpsCoord,
  isWebGLSupported,
  MAP_TILE_LAYERS,
  resolveMapLibreStyle,
  useIsDarkMode,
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

const OPEN_ROUTE_SRC = 'carwaan-open-ride-route';
const OPEN_ROUTE_CASING = 'carwaan-open-ride-casing';
const OPEN_ROUTE_LINE = 'carwaan-open-ride-line';

function makeFarePinEl(fare: number, selected: boolean): HTMLDivElement {
  const el = document.createElement('div');
  const bg = selected ? '#C26E08' : '#0E4D3A';
  const scale = selected ? 'transform:scale(1.1);' : '';
  el.style.cssText = `display:inline-flex;align-items:center;justify-content:center;padding:4px 9px;border-radius:9999px;background:${bg};color:#fff;font-weight:800;font-size:11px;font-family:'IBM Plex Mono',monospace;white-space:nowrap;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.34);cursor:pointer;${scale}`;
  el.textContent = fare > 0 ? `Rs ${fare}` : 'Bid';
  return el;
}

function makeDestDotEl(): HTMLDivElement {
  const el = document.createElement('div');
  el.style.cssText = `display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:9999px;background:#C26E08;color:#fff;font-weight:800;font-size:11px;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);`;
  el.textContent = 'D';
  return el;
}

function makeLeafletFarePinIcon(fare: number, selected: boolean) {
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

function makeLeafletDestIcon() {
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
  const isDark = useIsDarkMode();
  const isUrdu = language === 'ur';
  const [useVector, setUseVector] = useState<boolean>(() => isWebGLSupported());

  const containerRef = useRef<HTMLDivElement | null>(null);
  // MapLibre refs
  const mlMapRef = useRef<MapLibreMap | null>(null);
  const mlMarkersRef = useRef<Marker[]>([]);
  const mlAppliedStyleKeyRef = useRef('');
  // Leaflet fallback refs
  const lfMapRef = useRef<L.Map | null>(null);
  const lfBaseLayerRef = useRef<L.TileLayer | null>(null);
  const lfLayerRef = useRef<L.LayerGroup | null>(null);

  const lastFitKeyRef = useRef('');
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const [activeLayer, setActiveLayer] = useState<MapLayerId>(DEFAULT_MAP_LAYER_ID);
  const [mlStyleVersion, setMlStyleVersion] = useState(0);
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
  const routeCoordsLngLat = useMemo<[number, number][]>(
    () => (selectedRoute?.geometry?.coordinates as [number, number][]) ?? [],
    [selectedRoute?.geometry],
  );
  const hasRealRoadRoute = selectedRoute?.source === 'osrm' && routeLatLngs.length >= 2;
  const routeUnavailable =
    Boolean(selectedBooking) &&
    !loadingRoute &&
    Boolean(selectedRoute?.routeUnavailable || (selectedRoute && !hasRealRoadRoute));

  const recenterMap = useCallback(() => {
    const ptsLngLat: [number, number][] = [];
    if (hasRealRoadRoute) {
      for (const pt of routeCoordsLngLat) ptsLngLat.push(pt);
    }
    for (const b of bookings) {
      if (isValidGpsCoord(b.pickupLat, b.pickupLng)) ptsLngLat.push([b.pickupLng, b.pickupLat]);
    }
    if (selectedBooking && isValidGpsCoord(selectedBooking.destLat, selectedBooking.destLng)) {
      ptsLngLat.push([selectedBooking.destLng, selectedBooking.destLat]);
    }
    if (ptsLngLat.length === 0) return;

    if (mlMapRef.current) {
      const bounds = new LngLatBounds(ptsLngLat[0], ptsLngLat[0]);
      for (const p of ptsLngLat) bounds.extend(p);
      mlMapRef.current.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 450 });
    } else if (lfMapRef.current) {
      lfMapRef.current.fitBounds(
        L.latLngBounds(ptsLngLat.map(([lng, lat]) => [lat, lng] as [number, number])),
        { padding: [46, 46], maxZoom: 15 },
      );
    }
  }, [bookings, selectedBooking, hasRealRoadRoute, routeCoordsLngLat]);

  // PRIMARY: MapLibre GL JS + OpenFreeMap vector tiles (with automatic raster fallback)
  useEffect(() => {
    if (!useVector) return;
    const el = containerRef.current;
    if (!el || mlMapRef.current) return;

    ensureMapLibreWorker();
    let cancelled = false;
    let fallbackTriggered = false;
    let fatalErrorCount = 0;
    let styleReady = false;
    let watchdogTimer: number | null = null;

    const triggerRasterFallback = (reason: string) => {
      if (cancelled || fallbackTriggered) return;
      fallbackTriggered = true;
      console.warn(`[CARwaan OpenRidesMap] Falling back to raster tiles (${reason}).`);
      setUseVector(false);
    };

    void resolveMapLibreStyle(activeLayer, isDark)
      .then((style) => {
        if (cancelled || !containerRef.current || mlMapRef.current) return;
        mlAppliedStyleKeyRef.current = `${activeLayer}|${isDark ? 'dark' : 'light'}`;
        let map: MapLibreMap;
        try {
          map = new MapLibreMap({
            container: containerRef.current,
            style,
            center: [NOWSHERA_CENTER.lng, NOWSHERA_CENTER.lat],
            zoom: 13,
            maxZoom: 19,
            dragRotate: false,
            pitchWithRotate: false,
            attributionControl: false,
          });
        } catch (err) {
          triggerRasterFallback(err instanceof Error ? err.message : 'MapLibre init failed');
          return;
        }
        const canvas = map.getCanvas();
        const onContextLost = (ev: Event) => {
          ev.preventDefault();
          triggerRasterFallback('WebGL context lost');
        };
        canvas?.addEventListener('webglcontextlost', onContextLost, false);

        map.addControl(new NavigationControl({ showCompass: false }), 'top-left');
        map.addControl(new AttributionControl({ compact: true }), 'bottom-left');
        map.on('style.load', () => {
          styleReady = true;
          if (watchdogTimer !== null) {
            window.clearTimeout(watchdogTimer);
            watchdogTimer = null;
          }
          setMlStyleVersion((v) => v + 1);
        });
        map.on('error', (e) => {
          const msg = String(e?.error?.message || '');
          if (/abort|cancel/i.test(msg)) return;
          if (/worker|webgl|failed to fetch|shader|style/i.test(msg)) {
            fatalErrorCount += 1;
            if (fatalErrorCount >= 2 || !styleReady) {
              triggerRasterFallback(msg || 'MapLibre render error');
            }
          }
        });
        mlMapRef.current = map;

        watchdogTimer = window.setTimeout(() => {
          if (!styleReady) triggerRasterFallback('vector style load timeout');
        }, 8000);

        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => map.resize()) : null;
        if (ro && containerRef.current) ro.observe(containerRef.current);
        const t1 = window.setTimeout(() => map.resize(), 120);
        const t2 = window.setTimeout(() => map.resize(), 400);
        (map as unknown as { __cwCleanup?: () => void }).__cwCleanup = () => {
          window.clearTimeout(t1);
          window.clearTimeout(t2);
          if (watchdogTimer !== null) window.clearTimeout(watchdogTimer);
          canvas?.removeEventListener('webglcontextlost', onContextLost, false);
          ro?.disconnect();
        };
      })
      .catch((err) => {
        triggerRasterFallback(err instanceof Error ? err.message : 'style resolution failed');
      });

    return () => {
      cancelled = true;
      if (watchdogTimer !== null) window.clearTimeout(watchdogTimer);
      mlMarkersRef.current.forEach((m) => m.remove());
      mlMarkersRef.current = [];
      if (mlMapRef.current) {
        (mlMapRef.current as unknown as { __cwCleanup?: () => void }).__cwCleanup?.();
        mlMapRef.current.remove();
        mlMapRef.current = null;
      }
      lastFitKeyRef.current = '';
      mlAppliedStyleKeyRef.current = '';
    };
  }, [useVector]);

  useEffect(() => {
    if (!useVector) return;
    if (!mlMapRef.current) return;
    const key = `${activeLayer}|${isDark ? 'dark' : 'light'}`;
    if (mlAppliedStyleKeyRef.current === key) return;
    let cancelled = false;
    void resolveMapLibreStyle(activeLayer, isDark).then((style) => {
      if (cancelled || !mlMapRef.current) return;
      mlAppliedStyleKeyRef.current = key;
      mlMapRef.current.setStyle(style);
    });
    return () => {
      cancelled = true;
    };
  }, [useVector, activeLayer, isDark]);

  // Draw selected ride OSRM route + fare pins in MapLibre
  useEffect(() => {
    if (!useVector) return;
    const map = mlMapRef.current;
    if (!map) return;

    // 1. Update route GeoJSON source when style loaded
    if (map.isStyleLoaded()) {
      const features: GeoJSON.Feature[] =
        selectedBooking && hasRealRoadRoute
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: routeCoordsLngLat },
              },
            ]
          : [];
      const data: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features };
      const existing = map.getSource(OPEN_ROUTE_SRC) as GeoJSONSource | undefined;
      if (existing) {
        existing.setData(data);
      } else {
        map.addSource(OPEN_ROUTE_SRC, { type: 'geojson', data });
        map.addLayer({
          id: OPEN_ROUTE_CASING,
          type: 'line',
          source: OPEN_ROUTE_SRC,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': isDark ? '#0B1210' : '#FFFFFF', 'line-width': 8, 'line-opacity': 0.8 },
        });
        map.addLayer({
          id: OPEN_ROUTE_LINE,
          type: 'line',
          source: OPEN_ROUTE_SRC,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': isDark ? '#34D399' : '#0E4D3A', 'line-width': 5, 'line-opacity': 0.95 },
        });
      }
    }

    // 2. Refresh fare markers
    mlMarkersRef.current.forEach((m) => m.remove());
    mlMarkersRef.current = [];

    const fitPtsLngLat: [number, number][] = [];
    if (selectedBooking && hasRealRoadRoute) {
      for (const pt of routeCoordsLngLat) fitPtsLngLat.push(pt);
    }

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

      const el = makeFarePinEl(fare, isSelected);
      el.title = `${b.pickupLocation} → ${b.destination} (${b.passengerCount} pax · ${km} km${!isSelected && !b.distanceKm ? ' est.' : ''})`;
      el.style.zIndex = isSelected ? '50' : '15';
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onSelectRef.current(b);
      });

      const marker = new Marker({ element: el, anchor: 'center' })
        .setLngLat([b.pickupLng, b.pickupLat])
        .addTo(map);
      mlMarkersRef.current.push(marker);
      fitPtsLngLat.push([b.pickupLng, b.pickupLat]);
    }

    if (selectedBooking && isValidGpsCoord(selectedBooking.destLat, selectedBooking.destLng)) {
      const m = new Marker({ element: makeDestDotEl(), anchor: 'center' })
        .setLngLat([selectedBooking.destLng, selectedBooking.destLat])
        .setPopup(new Popup({ offset: 14 }).setText(selectedBooking.destination))
        .addTo(map);
      m.getElement().style.zIndex = '45';
      mlMarkersRef.current.push(m);
      fitPtsLngLat.push([selectedBooking.destLng, selectedBooking.destLat]);
    }

    const fitKey = `${bookings.map((b) => b.id).join(',')}|${selectedId || ''}|${hasRealRoadRoute ? `r${routeCoordsLngLat.length}` : 'nr'}`;
    if (fitPtsLngLat.length > 0 && fitKey !== lastFitKeyRef.current) {
      lastFitKeyRef.current = fitKey;
      const bounds = new LngLatBounds(fitPtsLngLat[0], fitPtsLngLat[0]);
      for (const p of fitPtsLngLat) bounds.extend(p);
      map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 400 });
    }
  }, [useVector, mlStyleVersion, bookings, selectedId, selectedBooking, hasRealRoadRoute, routeCoordsLngLat, selectedRoute, isDark]);

  // NON-WEBGL FALLBACK: Leaflet + CARTO @2x Retina
  useEffect(() => {
    if (useVector) return;
    const el = containerRef.current;
    if (!el || lfMapRef.current) return;
    const map = L.map(el, { center: [NOWSHERA_CENTER.lat, NOWSHERA_CENTER.lng], zoom: 13, zoomControl: true });
    lfLayerRef.current = L.layerGroup().addTo(map);
    lfMapRef.current = map;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => map.invalidateSize({ animate: false })) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      map.remove();
      lfMapRef.current = null;
      lfBaseLayerRef.current = null;
      lfLayerRef.current = null;
      lastFitKeyRef.current = '';
    };
  }, [useVector]);

  useEffect(() => {
    if (useVector) return;
    const map = lfMapRef.current;
    if (!map) return;
    if (lfBaseLayerRef.current) { map.removeLayer(lfBaseLayerRef.current); lfBaseLayerRef.current = null; }
    const cfg = MAP_TILE_LAYERS[activeLayer];
    const layer = L.tileLayer(isDark ? cfg.rasterDarkUrl : cfg.rasterLightUrl, {
      attribution: cfg.rasterAttribution,
      maxZoom: cfg.maxZoom,
      ...(cfg.rasterSubdomains ? { subdomains: cfg.rasterSubdomains } : {}),
    });
    layer.addTo(map);
    layer.bringToBack();
    lfBaseLayerRef.current = layer;
  }, [useVector, activeLayer, isDark]);

  useEffect(() => {
    if (useVector) return;
    const map = lfMapRef.current;
    const group = lfLayerRef.current;
    if (!map || !group) return;
    group.clearLayers();
    const fitPoints: [number, number][] = [];
    if (selectedBooking && hasRealRoadRoute) {
      L.polyline(routeLatLngs, { color: isDark ? '#0B1210' : '#FFFFFF', weight: 8, opacity: 0.78 }).addTo(group);
      L.polyline(routeLatLngs, { color: isDark ? '#34D399' : '#0E4D3A', weight: 5, opacity: 0.94 }).addTo(group);
      for (const pt of routeLatLngs) fitPoints.push(pt);
    }
    for (const b of bookings) {
      if (!isValidGpsCoord(b.pickupLat, b.pickupLng)) continue;
      const fare = b.finalFare > 0 ? b.finalFare : b.suggestedFare;
      const isSelected = b.id === selectedId;
      const marker = L.marker([b.pickupLat, b.pickupLng], { icon: makeLeafletFarePinIcon(fare, isSelected), zIndexOffset: isSelected ? 500 : 100 }).addTo(group);
      marker.on('click', () => onSelectRef.current(b));
      fitPoints.push([b.pickupLat, b.pickupLng]);
    }
    if (selectedBooking && isValidGpsCoord(selectedBooking.destLat, selectedBooking.destLng)) {
      L.marker([selectedBooking.destLat, selectedBooking.destLng], { icon: makeLeafletDestIcon(), zIndexOffset: 450 })
        .bindPopup(selectedBooking.destination)
        .addTo(group);
      fitPoints.push([selectedBooking.destLat, selectedBooking.destLng]);
    }
    const fitKey = `${bookings.map((b) => b.id).join(',')}|${selectedId || ''}|${hasRealRoadRoute ? `r${routeLatLngs.length}` : 'nr'}`;
    if (fitPoints.length > 0 && fitKey !== lastFitKeyRef.current) {
      lastFitKeyRef.current = fitKey;
      map.fitBounds(L.latLngBounds(fitPoints), { padding: [46, 46], maxZoom: 15 });
    }
  }, [useVector, bookings, selectedId, selectedBooking, hasRealRoadRoute, routeLatLngs, isDark]);

  const fallbackKm = selectedBooking
    ? selectedBooking.distanceKm && selectedBooking.distanceKm > 0
      ? selectedBooking.distanceKm
      : calculateDistanceKm(selectedBooking.pickupLat, selectedBooking.pickupLng, selectedBooking.destLat, selectedBooking.destLng)
    : 0;

  return (
    <div className="space-y-2">
      <div className={`relative w-full ${heightClass} rounded-2xl overflow-hidden border border-[#DCE3DF] bg-[#E7ECE9]`}>
        <div ref={containerRef} className="h-full w-full" />

        <div className="absolute top-2.5 end-2.5 z-[400] flex items-center gap-0.5 rounded-xl border border-[#DCE3DF] bg-white/95 p-0.5 shadow-sm backdrop-blur-sm">
          {(['map', 'streets', 'satellite'] as MapLayerId[]).map((layerId) => {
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
          className="absolute bottom-7 end-2.5 z-[400] w-9 h-9 rounded-xl border border-[#DCE3DF] bg-white/95 shadow-sm flex items-center justify-center text-[#14201B] hover:bg-[#F6F8F6]"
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
