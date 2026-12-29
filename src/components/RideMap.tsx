import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AttributionControl,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  type GeoJSONSource,
  type MapMouseEvent,
} from 'maplibre-gl';
import L from 'leaflet';
import {
  AlertTriangle,
  Crosshair,
  LocateFixed,
  MapPin,
  Navigation,
  RefreshCw,
  Route,
  SlidersHorizontal,
} from 'lucide-react';
import { NOWSHERA_CENTER, calculateDistanceKm } from '../lib/constants';
import { formatTimeAgo, toMillis } from '../lib/firestoreService';
import {
  DEFAULT_MAP_LAYER_ID,
  ensureMapLibreWorker,
  isValidGpsCoord,
  isWebGLSupported,
  MAP_TILE_LAYERS,
  PAKISTAN_MAP_HUBS,
  parseManualCoordinates,
  resolveMapLibreStyle,
  useIsDarkMode,
  type MapLayerId,
} from '../lib/mapConfig';
import {
  CARWAAN_LOCALITIES,
  LOCALITY_ZONES,
  isVerifiedLocality,
  type CoverageLocality,
} from '../lib/localities';
import {
  fetchRoadDistance,
  geoJsonLineToLatLngs,
  type RoadDistanceResult,
} from '../lib/roadDistance';
import type { DriverLocationRecord, Language, PassengerLocationRecord } from '../lib/types';

interface Props {
  pickupLat: number;
  pickupLng: number;
  pickupLabel: string;
  destLat: number;
  destLng: number;
  destLabel: string;
  driverLocation?: DriverLocationRecord | null;
  passengerLocation?: PassengerLocationRecord | null;
  /** Optional pre-fetched road route from the parent (avoids duplicate OSRM calls). */
  roadRoute?: RoadDistanceResult | null;
  onRetryRoute?: () => void;
  heightClass?: string;
  language: Language;
  interactivePick?: boolean;
  onMapClick?: (lat: number, lng: number) => void;
  draggablePins?: boolean;
  onPickupDragEnd?: (lat: number, lng: number) => void;
  onDestDragEnd?: (lat: number, lng: number) => void;
  showDistance?: boolean;
  /** Show interactive CARwaan verified locality labels scaled by zoom level. Defaults to true. */
  showLocalityLabels?: boolean;
  /** Called when user picks a locality label popup's "Set as Pickup" button. */
  onSelectLocalityPickup?: (locality: CoverageLocality) => void;
  /** Called when user picks a locality label popup's "Set as Destination" button. */
  onSelectLocalityDest?: (locality: CoverageLocality) => void;
  /** Smoothly pan/zoom to a newly selected/searched locality without forcing recenter on GPS ticks. */
  focusPoint?: { lat: number; lng: number; zoom?: number; token: number } | null;
  /** Cleaner consumer-facing chrome for the passenger booking screen. */
  compactMode?: boolean;
  /** Optional class on the outermost wrapper (e.g. for mobile full-bleed / rounded edges). */
  wrapperClassName?: string;
  /** Additional admin-managed verified localities loaded from Firestore. */
  extraLocalities?: CoverageLocality[];
}

function makePinElement(color: string, label: string, pulse = false): HTMLDivElement {
  const el = document.createElement('div');
  const ring = pulse
    ? `box-shadow:0 0 0 6px ${color}33, 0 3px 10px rgba(0,0,0,0.34);`
    : 'box-shadow:0 3px 10px rgba(0,0,0,0.32);';
  el.style.cssText = `display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px;background:${color};color:#fff;font-weight:800;font-size:13px;border:3px solid #fff;cursor:pointer;${ring}`;
  el.textContent = label;
  return el;
}

function makeLeafletPinIcon(color: string, label: string, pulse = false) {
  const ring = pulse
    ? `box-shadow:0 0 0 6px ${color}33, 0 3px 10px rgba(0,0,0,0.32);`
    : 'box-shadow:0 3px 10px rgba(0,0,0,0.3);';
  return L.divIcon({
    className: 'carwaan-map-pin',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px;background:${color};color:#fff;font-weight:800;font-size:13px;border:3px solid #fff;${ring}">${label}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

function animateMlMarkerTo(
  marker: Marker,
  targetLat: number,
  targetLng: number,
  rafRef: React.MutableRefObject<number | null>,
  durationMs = 600,
) {
  if (rafRef.current !== null) {
    window.cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }
  const start = marker.getLngLat();
  const dLat = targetLat - start.lat;
  const dLng = targetLng - start.lng;
  if (Math.abs(dLat) < 0.00001 && Math.abs(dLng) < 0.00001) {
    marker.setLngLat([targetLng, targetLat]);
    return;
  }
  if (Math.abs(dLat) > 0.2 || Math.abs(dLng) > 0.2) {
    marker.setLngLat([targetLng, targetLat]);
    return;
  }
  const t0 = performance.now();
  const step = (now: number) => {
    const progress = Math.min(1, (now - t0) / durationMs);
    const eased = 1 - Math.pow(1 - progress, 3);
    marker.setLngLat([start.lng + dLng * eased, start.lat + dLat * eased]);
    if (progress < 1) {
      rafRef.current = window.requestAnimationFrame(step);
    } else {
      rafRef.current = null;
    }
  };
  rafRef.current = window.requestAnimationFrame(step);
}

function animateLeafletMarkerTo(
  marker: L.Marker,
  targetLat: number,
  targetLng: number,
  rafRef: React.MutableRefObject<number | null>,
  durationMs = 600,
) {
  if (rafRef.current !== null) {
    window.cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }
  const start = marker.getLatLng();
  const dLat = targetLat - start.lat;
  const dLng = targetLng - start.lng;
  if (Math.abs(dLat) < 0.00001 && Math.abs(dLng) < 0.00001) {
    marker.setLatLng([targetLat, targetLng]);
    return;
  }
  if (Math.abs(dLat) > 0.2 || Math.abs(dLng) > 0.2) {
    marker.setLatLng([targetLat, targetLng]);
    return;
  }
  const t0 = performance.now();
  const step = (now: number) => {
    const progress = Math.min(1, (now - t0) / durationMs);
    const eased = 1 - Math.pow(1 - progress, 3);
    marker.setLatLng([start.lat + dLat * eased, start.lng + dLng * eased]);
    if (progress < 1) {
      rafRef.current = window.requestAnimationFrame(step);
    } else {
      rafRef.current = null;
    }
  };
  rafRef.current = window.requestAnimationFrame(step);
}

function buildLocalityChipEl(
  loc: CoverageLocality,
  isUrdu: boolean,
  isPickupMatch: boolean,
  isDestMatch: boolean,
  forMapLibre: boolean,
): HTMLDivElement {
  const labelText = isUrdu ? loc.nameUr : loc.name;
  const shortLabel = isUrdu
    ? labelText
    : loc.name
        .replace(', Hakim Abad', '')
        .replace('Cooperative Housing Society', 'CHS')
        .replace('Housing Society', 'HS')
        .replace('Commercial Market', 'Market')
        .replace('Nowshera Cantonment residential area', 'Cantt Residential');

  const chip = document.createElement('div');
  chip.className = [
    'carwaan-locality-chip',
    loc.approx ? 'carwaan-locality-chip--minor' : '',
    isUrdu ? 'carwaan-locality-chip--urdu' : '',
    isPickupMatch ? 'carwaan-locality-chip--active' : isDestMatch ? 'carwaan-locality-chip--dest' : '',
  ]
    .filter(Boolean)
    .join(' ');
  if (forMapLibre) {
    chip.style.transform = 'none';
  }
  const dot = document.createElement('span');
  dot.className = 'carwaan-locality-dot';
  chip.appendChild(dot);
  const textSpan = document.createElement('span');
  textSpan.textContent = shortLabel;
  chip.appendChild(textSpan);
  chip.title = labelText;
  return chip;
}

const ROUTE_SRC_ID = 'carwaan-osrm-routes';
const ROUTE_ALT_LAYER_ID = 'carwaan-route-alt';
const ROUTE_CASING_LAYER_ID = 'carwaan-route-casing';
const ROUTE_MAIN_LAYER_ID = 'carwaan-route-main';
const BOUNDARY_SRC_ID = 'carwaan-locality-boundaries';
const BOUNDARY_FILL_LAYER_ID = 'carwaan-boundary-fill';
const BOUNDARY_LINE_LAYER_ID = 'carwaan-boundary-line';

function getVerificationPopupLabel(loc: CoverageLocality, isUrdu: boolean): { text: string; pending: boolean } {
  if (loc.verificationStatus === 'verified_osm') {
    const isRoughOutline = Boolean(loc.boundary && /rough outline/i.test(loc.auditNote || loc.verificationSource || ''));
    const hasReliableBoundary = Boolean(loc.boundary && !isRoughOutline);
    return {
      text: isUrdu
        ? `OSM سورس${hasReliableBoundary ? ' · حدود' : ''} (فیلڈ تصدیق زیرِ التواء)`
        : `OSM source${hasReliableBoundary ? ' · outline' : ''} (pending field check)`,
      pending: true,
    };
  }
  if (loc.verificationStatus === 'verified_google_ref') {
    return {
      text: isUrdu ? 'تصدیق شدہ (گوگل میپس حوالہ)' : 'Verified (Google Maps ref)',
      pending: false,
    };
  }
  if (loc.verificationStatus === 'needs_admin_verification') {
    return {
      text: isUrdu ? 'ایڈمن پن تصدیق درکار' : 'Needs admin pin verification',
      pending: true,
    };
  }
  return {
    text: isUrdu ? 'کاروان ایڈمن لوکیلٹی' : 'CARwaan managed locality',
    pending: false,
  };
}

function getEffectiveLabelTier(loc: CoverageLocality): 'district' | 'city' | 'street' {
  if (loc.labelTier) return loc.labelTier;
  if (loc.id === 'loc-aman-garh') return 'district';
  if (loc.approx) return 'street';
  return 'city';
}

function boxesOverlap(
  a: { x1: number; y1: number; x2: number; y2: number },
  b: { x1: number; y1: number; x2: number; y2: number },
): boolean {
  return !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2);
}

function estimateChipSize(label: string, isUrdu: boolean, isMinor: boolean): { w: number; h: number } {
  const charW = isUrdu ? 7.2 : 6.4;
  const w = Math.max(54, Math.min(185, label.length * charW + 22));
  const h = isMinor ? 21 : 25;
  return { w, h };
}

function filterNonOverlappingLocalities<T extends { loc: CoverageLocality; px: number; py: number; isMatch: boolean; isMinor: boolean }>(
  candidates: T[],
  avoidPoints: Array<{ x: number; y: number }>,
  isUrdu: boolean,
): T[] {
  const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = avoidPoints.map((pt) => ({
    x1: pt.x - 20,
    y1: pt.y - 20,
    x2: pt.x + 20,
    y2: pt.y + 20,
  }));
  const sorted = [...candidates].sort((a, b) => {
    if (a.isMatch !== b.isMatch) return a.isMatch ? -1 : 1;
    const rank = (loc: CoverageLocality) => {
      const t = getEffectiveLabelTier(loc);
      return t === 'district' ? 0 : t === 'city' ? 1 : 2;
    };
    return rank(a.loc) - rank(b.loc);
  });
  const kept: T[] = [];
  for (const item of sorted) {
    const label = isUrdu ? item.loc.nameUr : item.loc.name;
    const { w, h } = estimateChipSize(label, isUrdu, item.isMinor);
    const pad = 4;
    const box = {
      x1: item.px - w / 2 - pad,
      y1: item.py - h / 2 - pad,
      x2: item.px + w / 2 + pad,
      y2: item.py + h / 2 + pad,
    };
    if (!item.isMatch && placed.some((p) => boxesOverlap(box, p))) continue;
    placed.push(box);
    kept.push(item);
  }
  return kept;
}

export const RideMap: React.FC<Props> = ({
  pickupLat,
  pickupLng,
  pickupLabel,
  destLat,
  destLng,
  destLabel,
  driverLocation,
  passengerLocation,
  roadRoute,
  onRetryRoute,
  heightClass = 'h-64 md:h-80',
  language,
  interactivePick = false,
  onMapClick,
  draggablePins = false,
  onPickupDragEnd,
  onDestDragEnd,
  showDistance = false,
  showLocalityLabels = true,
  onSelectLocalityPickup,
  onSelectLocalityDest,
  focusPoint = null,
  compactMode = false,
  wrapperClassName = '',
  extraLocalities,
}) => {
  const isDark = useIsDarkMode();
  const isUrdu = language === 'ur';
  const [useVector, setUseVector] = useState<boolean>(() => isWebGLSupported());

  const containerRef = useRef<HTMLDivElement | null>(null);
  // MapLibre refs
  const mlMapRef = useRef<MapLibreMap | null>(null);
  const mlPickupMarkerRef = useRef<Marker | null>(null);
  const mlDestMarkerRef = useRef<Marker | null>(null);
  const mlDriverMarkerRef = useRef<Marker | null>(null);
  const mlPaxMarkerRef = useRef<Marker | null>(null);
  const mlLocalityMarkersRef = useRef<Marker[]>([]);
  const mlAppliedStyleKeyRef = useRef('');
  // Leaflet fallback refs (used only on non-WebGL devices)
  const lfMapRef = useRef<L.Map | null>(null);
  const lfBaseLayerRef = useRef<L.TileLayer | null>(null);
  const lfRouteLayerRef = useRef<L.LayerGroup | null>(null);
  const lfLocalityLayerRef = useRef<L.LayerGroup | null>(null);
  const lfStaticPinLayerRef = useRef<L.LayerGroup | null>(null);
  const lfDriverMarkerRef = useRef<L.Marker | null>(null);
  const lfPaxMarkerRef = useRef<L.Marker | null>(null);

  const driverRafRef = useRef<number | null>(null);
  const paxRafRef = useRef<number | null>(null);
  const lastEndpointBoundsKeyRef = useRef<string>('');
  const lastFocusTokenRef = useRef<number>(0);
  const userPannedRef = useRef<boolean>(false);

  const onMapClickRef = useRef(onMapClick);
  const onPickupDragRef = useRef(onPickupDragEnd);
  const onDestDragRef = useRef(onDestDragEnd);
  const onSelectLocPickupRef = useRef(onSelectLocalityPickup);
  const onSelectLocDestRef = useRef(onSelectLocalityDest);
  const interactivePickRef = useRef(interactivePick);
  const routeClickRef = useRef<(idx: number) => void>(() => {});

  const [activeLayer, setActiveLayer] = useState<MapLayerId>(DEFAULT_MAP_LAYER_ID);
  const [mapZoom, setMapZoom] = useState<number>(13);
  const [labelRefreshTick, setLabelRefreshTick] = useState<number>(0);
  const [mlStyleVersion, setMlStyleVersion] = useState<number>(0);
  const [fetchedRoute, setFetchedRoute] = useState<RoadDistanceResult | null>(null);
  const [fetchingRoute, setFetchingRoute] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [locatingMe, setLocatingMe] = useState(false);
  const [mapNotice, setMapNotice] = useState('');
  const [showTools, setShowTools] = useState(false);
  const [manualCoordInput, setManualCoordInput] = useState('');
  const [manualCoordTarget, setManualCoordTarget] = useState<'pickup' | 'dest'>('pickup');
  const [manualCoordError, setManualCoordError] = useState('');

  onMapClickRef.current = onMapClick;
  onPickupDragRef.current = onPickupDragEnd;
  onDestDragRef.current = onDestDragEnd;
  onSelectLocPickupRef.current = onSelectLocalityPickup;
  onSelectLocDestRef.current = onSelectLocalityDest;
  interactivePickRef.current = interactivePick;
  routeClickRef.current = (idx: number) => setSelectedRouteIndex(idx);

  const hasValidEndpoints = isValidGpsCoord(pickupLat, pickupLng) && isValidGpsCoord(destLat, destLng);

  // Fetch road geometry via shared OSRM service only when parent didn't pass roadRoute
  useEffect(() => {
    if (roadRoute !== undefined) return;
    if (!hasValidEndpoints) {
      setFetchedRoute(null);
      return;
    }
    let cancelled = false;
    setFetchingRoute(true);
    void fetchRoadDistance(pickupLat, pickupLng, destLat, destLng, {
      skipCache: retryToken > 0,
      retries: 1,
    }).then((res) => {
      if (!cancelled) {
        setFetchedRoute(res);
        setFetchingRoute(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [roadRoute, hasValidEndpoints, pickupLat, pickupLng, destLat, destLng, retryToken]);

  const activeRoute = roadRoute !== undefined ? roadRoute : fetchedRoute;

  const routeOptions = useMemo(() => {
    const list: Array<{
      index: number;
      distanceKm: number;
      durationMin: number;
      latLngs: [number, number][];
      coordsLngLat: [number, number][];
    }> = [];
    if (activeRoute?.source === 'osrm') {
      const primaryPts = geoJsonLineToLatLngs(activeRoute.geometry);
      if (primaryPts.length >= 2 && activeRoute.geometry) {
        list.push({
          index: 0,
          distanceKm: activeRoute.distanceKm,
          durationMin: activeRoute.durationMin,
          latLngs: primaryPts,
          coordsLngLat: activeRoute.geometry.coordinates as [number, number][],
        });
      }
      if (Array.isArray(activeRoute.alternatives)) {
        activeRoute.alternatives.forEach((alt, idx) => {
          const pts = geoJsonLineToLatLngs(alt.geometry);
          if (pts.length >= 2 && alt.geometry) {
            list.push({
              index: idx + 1,
              distanceKm: alt.distanceKm,
              durationMin: alt.durationMin,
              latLngs: pts,
              coordsLngLat: alt.geometry.coordinates as [number, number][],
            });
          }
        });
      }
    }
    return list;
  }, [activeRoute]);

  useEffect(() => {
    if (selectedRouteIndex >= routeOptions.length) setSelectedRouteIndex(0);
  }, [routeOptions.length, selectedRouteIndex]);

  const chosenRoute = routeOptions[selectedRouteIndex] || routeOptions[0] || null;
  const hasRealRoadRoute = Boolean(chosenRoute && chosenRoute.latLngs.length >= 2);
  const routeUnavailable =
    hasValidEndpoints &&
    !fetchingRoute &&
    Boolean(activeRoute?.routeUnavailable || (activeRoute && activeRoute.source !== 'osrm' && !hasRealRoadRoute));

  const displayLocalities = useMemo<CoverageLocality[]>(() => {
    const builtInById = new Map(CARWAAN_LOCALITIES.map((l) => [l.id, l]));
    const customActive = (extraLocalities ?? [])
      .filter(
        (l) =>
          l.isActive !== false &&
          isVerifiedLocality(l) &&
          !/paradise\s*city/i.test(l.name),
      )
      .map((l) => {
        const base = builtInById.get(l.id);
        return base && !l.boundary && base.boundary
          ? {
              ...l,
              boundary: base.boundary,
              verificationSource: l.verificationSource || base.verificationSource,
              lastVerifiedDate: l.lastVerifiedDate || base.lastVerifiedDate,
            }
          : l;
      });
    const seenIds = new Set(customActive.map((l) => l.id));
    return [
      ...customActive,
      ...CARWAAN_LOCALITIES.filter((l) => !seenIds.has(l.id) && isVerifiedLocality(l)),
    ];
  }, [extraLocalities]);

  const handleRetry = useCallback(() => {
    setMapNotice('');
    if (onRetryRoute) onRetryRoute();
    else setRetryToken((n) => n + 1);
  }, [onRetryRoute]);

  const fitAllPoints = useCallback(() => {
    const ptsLngLat: [number, number][] = [];
    if (chosenRoute) {
      for (const pt of chosenRoute.coordsLngLat) ptsLngLat.push(pt);
    }
    if (isValidGpsCoord(pickupLat, pickupLng)) ptsLngLat.push([pickupLng, pickupLat]);
    if (isValidGpsCoord(destLat, destLng)) ptsLngLat.push([destLng, destLat]);
    if (driverLocation?.sharingActive && isValidGpsCoord(driverLocation.latitude, driverLocation.longitude)) {
      ptsLngLat.push([driverLocation.longitude, driverLocation.latitude]);
    }
    if (passengerLocation?.sharingActive && isValidGpsCoord(passengerLocation.latitude, passengerLocation.longitude)) {
      ptsLngLat.push([passengerLocation.longitude, passengerLocation.latitude]);
    }
    if (ptsLngLat.length === 0) return;

    userPannedRef.current = false;
    if (mlMapRef.current) {
      const bounds = new LngLatBounds(ptsLngLat[0], ptsLngLat[0]);
      for (const p of ptsLngLat) bounds.extend(p);
      mlMapRef.current.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 500 });
    } else if (lfMapRef.current) {
      lfMapRef.current.fitBounds(
        L.latLngBounds(ptsLngLat.map(([lng, lat]) => [lat, lng] as [number, number])),
        { padding: [42, 42], maxZoom: 15 },
      );
    }
  }, [chosenRoute, pickupLat, pickupLng, destLat, destLng, driverLocation, passengerLocation]);

  // ===========================================================================
  // PRIMARY ENGINE: MapLibre GL JS + OpenFreeMap Weekly Vector Tiles
  // (self-hosted worker + automatic fallback to Leaflet raster tiles on error)
  // ===========================================================================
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
      console.warn(`[CARwaan Map] Falling back to raster tiles (${reason}).`);
      setUseVector(false);
    };

    const initialCenter: [number, number] = [
      isValidGpsCoord(pickupLat, pickupLng) ? pickupLng : NOWSHERA_CENTER.lng,
      isValidGpsCoord(pickupLat, pickupLng) ? pickupLat : NOWSHERA_CENTER.lat,
    ];

    void resolveMapLibreStyle(activeLayer, isDark)
      .then((initialStyle) => {
        if (cancelled || !containerRef.current || mlMapRef.current) return;
        mlAppliedStyleKeyRef.current = `${activeLayer}|${isDark ? 'dark' : 'light'}`;

        let map: MapLibreMap;
        try {
          map = new MapLibreMap({
            container: containerRef.current,
            style: initialStyle,
            center: initialCenter,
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

        map.on('dragstart', () => {
          userPannedRef.current = true;
        });
        map.on('moveend', () => {
          setMapZoom(map.getZoom());
          setLabelRefreshTick((t) => t + 1);
        });
        map.on('zoomend', () => {
          setMapZoom(map.getZoom());
          setLabelRefreshTick((t) => t + 1);
        });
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
          // Ignore harmless aborted requests during rapid pans/style swaps
          if (/abort|cancel/i.test(msg)) return;
          if (/worker|webgl|failed to fetch|shader|style/i.test(msg)) {
            fatalErrorCount += 1;
            if (fatalErrorCount >= 2 || !styleReady) {
              triggerRasterFallback(msg || 'MapLibre render error');
            }
          }
        });
        map.on('click', (e: MapMouseEvent) => {
          if (interactivePickRef.current && onMapClickRef.current) {
            onMapClickRef.current(e.lngLat.lat, e.lngLat.lng);
          }
        });

        map.on('click', ROUTE_ALT_LAYER_ID, (e) => {
          const idx = Number(e.features?.[0]?.properties?.routeIndex);
          if (Number.isFinite(idx)) routeClickRef.current(idx);
        });
        map.on('mouseenter', ROUTE_ALT_LAYER_ID, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', ROUTE_ALT_LAYER_ID, () => {
          map.getCanvas().style.cursor = interactivePickRef.current ? 'crosshair' : '';
        });

        mlMapRef.current = map;

        // If vector style fails to load within 8s (e.g. blocked worker or CDN), switch cleanly to raster tiles
        watchdogTimer = window.setTimeout(() => {
          if (!styleReady) triggerRasterFallback('vector style load timeout');
        }, 8000);

        const ro =
          typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(() => map.resize())
            : null;
        if (ro && containerRef.current) ro.observe(containerRef.current);

        const t1 = window.setTimeout(() => map.resize(), 120);
        const t2 = window.setTimeout(() => map.resize(), 450);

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
      if (driverRafRef.current !== null) window.cancelAnimationFrame(driverRafRef.current);
      if (paxRafRef.current !== null) window.cancelAnimationFrame(paxRafRef.current);
      mlLocalityMarkersRef.current.forEach((m) => m.remove());
      mlLocalityMarkersRef.current = [];
      mlPickupMarkerRef.current?.remove();
      mlPickupMarkerRef.current = null;
      mlDestMarkerRef.current?.remove();
      mlDestMarkerRef.current = null;
      mlDriverMarkerRef.current?.remove();
      mlDriverMarkerRef.current = null;
      mlPaxMarkerRef.current?.remove();
      mlPaxMarkerRef.current = null;
      if (mlMapRef.current) {
        (mlMapRef.current as unknown as { __cwCleanup?: () => void }).__cwCleanup?.();
        mlMapRef.current.remove();
        mlMapRef.current = null;
      }
      lastEndpointBoundsKeyRef.current = '';
      mlAppliedStyleKeyRef.current = '';
    };
  }, [useVector]);

  // Swap vector / dark / satellite styles cleanly when theme or layer changes
  useEffect(() => {
    if (!useVector) return;
    const map = mlMapRef.current;
    if (!map) return;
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

  // Render real OSRM planned road routes in MapLibre (re-runs after style reload)
  useEffect(() => {
    if (!useVector) return;
    const map = mlMapRef.current;
    if (!map || !map.isStyleLoaded()) return;

    const features: GeoJSON.Feature[] = [];
    if (hasRealRoadRoute && chosenRoute) {
      for (const opt of routeOptions) {
        features.push({
          type: 'Feature',
          properties: {
            routeIndex: opt.index,
            isSelected: opt.index === chosenRoute.index ? 1 : 0,
          },
          geometry: {
            type: 'LineString',
            coordinates: opt.coordsLngLat,
          },
        });
      }
    }
    const data: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features };

    const existing = map.getSource(ROUTE_SRC_ID) as GeoJSONSource | undefined;
    if (existing) {
      existing.setData(data);
      return;
    }

    map.addSource(ROUTE_SRC_ID, { type: 'geojson', data });
    map.addLayer({
      id: ROUTE_ALT_LAYER_ID,
      type: 'line',
      source: ROUTE_SRC_ID,
      filter: ['==', ['get', 'isSelected'], 0],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': isDark ? '#94A3B8' : '#64748B',
        'line-width': 5,
        'line-opacity': 0.65,
        'line-dasharray': [2, 2],
      },
    });
    map.addLayer({
      id: ROUTE_CASING_LAYER_ID,
      type: 'line',
      source: ROUTE_SRC_ID,
      filter: ['==', ['get', 'isSelected'], 1],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': isDark ? '#0B1210' : '#FFFFFF',
        'line-width': 9,
        'line-opacity': 0.85,
      },
    });
    map.addLayer({
      id: ROUTE_MAIN_LAYER_ID,
      type: 'line',
      source: ROUTE_SRC_ID,
      filter: ['==', ['get', 'isSelected'], 1],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': isDark ? '#34D399' : '#0E4D3A',
        'line-width': 5,
        'line-opacity': 0.96,
      },
    });
  }, [useVector, mlStyleVersion, routeOptions, chosenRoute, hasRealRoadRoute, isDark]);

  // Render verified OSM locality boundary polygons ONLY where real geometry exists (never invented)
  useEffect(() => {
    if (!useVector) return;
    const map = mlMapRef.current;
    if (!map || !map.isStyleLoaded()) return;

    const features: GeoJSON.Feature[] = [];
    if (showLocalityLabels && mapZoom >= 12) {
      for (const loc of displayLocalities) {
        const isRoughOutline = /rough outline/i.test(loc.auditNote || loc.verificationSource || '');
        if (isRoughOutline) continue;
        const ring = loc.boundary?.coordinates?.[0];
        if (!ring || ring.length < 4) continue;
        features.push({
          type: 'Feature',
          properties: {
            id: loc.id,
            name: isUrdu ? loc.nameUr : loc.name,
          },
          geometry: loc.boundary!,
        });
      }
    }
    const data: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features };

    const existing = map.getSource(BOUNDARY_SRC_ID) as GeoJSONSource | undefined;
    if (existing) {
      existing.setData(data);
      return;
    }

    const beforeLayer = map.getLayer(ROUTE_ALT_LAYER_ID) ? ROUTE_ALT_LAYER_ID : undefined;
    map.addSource(BOUNDARY_SRC_ID, { type: 'geojson', data });
    map.addLayer(
      {
        id: BOUNDARY_FILL_LAYER_ID,
        type: 'fill',
        source: BOUNDARY_SRC_ID,
        paint: {
          'fill-color': isDark ? '#34D399' : '#0E4D3A',
          'fill-opacity': isDark ? 0.1 : 0.07,
        },
      },
      beforeLayer,
    );
    map.addLayer(
      {
        id: BOUNDARY_LINE_LAYER_ID,
        type: 'line',
        source: BOUNDARY_SRC_ID,
        paint: {
          'line-color': isDark ? '#34D399' : '#0E4D3A',
          'line-width': 1.5,
          'line-opacity': isDark ? 0.55 : 0.45,
          'line-dasharray': [3, 2],
        },
      },
      beforeLayer,
    );
  }, [useVector, mlStyleVersion, showLocalityLabels, mapZoom, displayLocalities, isUrdu, isDark]);

  // Render verified CARwaan locality labels with zoom-dependent tiers & collision avoidance
  useEffect(() => {
    if (!useVector) return;
    const map = mlMapRef.current;
    if (!map) return;

    mlLocalityMarkersRef.current.forEach((m) => m.remove());
    mlLocalityMarkersRef.current = [];
    if (!showLocalityLabels) return;

    const canPickLocality = Boolean(
      onSelectLocPickupRef.current ||
        onSelectLocDestRef.current ||
        onPickupDragRef.current ||
        onDestDragRef.current,
    );
    const isNear = (aLat: number, aLng: number, bLat: number, bLng: number) =>
      Math.abs(aLat - bLat) < 0.0008 && Math.abs(aLng - bLng) < 0.0008;

    const visibleTierCandidates = displayLocalities
      .map((loc) => {
        const isPickupMatch = isValidGpsCoord(pickupLat, pickupLng) && isNear(loc.lat, loc.lng, pickupLat, pickupLng);
        const isDestMatch = isValidGpsCoord(destLat, destLng) && isNear(loc.lat, loc.lng, destLat, destLng);
        const tier = getEffectiveLabelTier(loc);
        // District (<12): major hubs only · City (12–13.99): hubs + colonies · Street (>=14): all verified
        const tierVisible =
          isPickupMatch ||
          isDestMatch ||
          (mapZoom < 12 ? tier === 'district' : mapZoom < 14 ? tier !== 'street' : true);
        if (!tierVisible) return null;
        const pt = map.project([loc.lng, loc.lat]);
        return { loc, px: pt.x, py: pt.y, isPickupMatch, isDestMatch, isMatch: isPickupMatch || isDestMatch, isMinor: tier === 'street' };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const avoidPts: Array<{ x: number; y: number }> = [];
    if (isValidGpsCoord(pickupLat, pickupLng)) {
      const p = map.project([pickupLng, pickupLat]);
      avoidPts.push({ x: p.x, y: p.y });
    }
    if (isValidGpsCoord(destLat, destLng)) {
      const d = map.project([destLng, destLat]);
      avoidPts.push({ x: d.x, y: d.y });
    }

    const nonOverlapping = filterNonOverlappingLocalities(visibleTierCandidates, avoidPts, isUrdu);

    for (const { loc, isPickupMatch, isDestMatch } of nonOverlapping) {
      const el = buildLocalityChipEl(loc, isUrdu, isPickupMatch, isDestMatch, true);
      const marker = new Marker({ element: el, anchor: 'center' }).setLngLat([loc.lng, loc.lat]);

      if (canPickLocality) {
        const labelText = isUrdu ? loc.nameUr : loc.name;
        const wrap = document.createElement('div');
        wrap.className = 'carwaan-locality-popup';
        if (isUrdu) wrap.dir = 'rtl';

        const title = document.createElement('div');
        title.className = 'carwaan-locality-popup__title';
        title.textContent = labelText;
        wrap.appendChild(title);

        const sub = document.createElement('div');
        sub.className = 'carwaan-locality-popup__sub';
        const zoneInfo = LOCALITY_ZONES[loc.zone] || LOCALITY_ZONES.custom;
        sub.textContent = isUrdu ? zoneInfo.ur : zoneInfo.en;
        wrap.appendChild(sub);

        const ver = getVerificationPopupLabel(loc, isUrdu);
        const verEl = document.createElement('div');
        verEl.className = `carwaan-locality-popup__verify${ver.pending ? ' carwaan-locality-popup__verify--pending' : ''}`;
        verEl.textContent = ver.text;
        if (loc.verificationSource) verEl.title = loc.verificationSource;
        wrap.appendChild(verEl);

        const actions = document.createElement('div');
        actions.className = 'carwaan-locality-popup__actions';

        const popup = new Popup({ offset: 14, closeButton: false }).setDOMContent(wrap);

        const pBtn = document.createElement('button');
        pBtn.type = 'button';
        pBtn.className = 'carwaan-locality-popup__btn';
        pBtn.textContent = isUrdu ? 'پک اپ منتخب کریں' : 'Set as Pickup';
        pBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (onSelectLocPickupRef.current) onSelectLocPickupRef.current(loc);
          else if (onPickupDragRef.current) onPickupDragRef.current(loc.lat, loc.lng);
          popup.remove();
        });

        const dBtn = document.createElement('button');
        dBtn.type = 'button';
        dBtn.className = 'carwaan-locality-popup__btn carwaan-locality-popup__btn--dest';
        dBtn.textContent = isUrdu ? 'منزل منتخب کریں' : 'Set Destination';
        dBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (onSelectLocDestRef.current) onSelectLocDestRef.current(loc);
          else if (onDestDragRef.current) onDestDragRef.current(loc.lat, loc.lng);
          popup.remove();
        });

        actions.appendChild(pBtn);
        actions.appendChild(dBtn);
        wrap.appendChild(actions);

        marker.setPopup(popup);
      }

      marker.addTo(map);
      mlLocalityMarkersRef.current.push(marker);
    }
  }, [useVector, mlStyleVersion, labelRefreshTick, showLocalityLabels, mapZoom, displayLocalities, pickupLat, pickupLng, destLat, destLng, isUrdu]);

  // Pickup & Destination markers + smart fitBounds (never resets on GPS ticks!)
  useEffect(() => {
    if (!useVector) return;
    const map = mlMapRef.current;
    if (!map) return;

    const fitPtsLngLat: [number, number][] = [];
    if (chosenRoute) {
      for (const pt of chosenRoute.coordsLngLat) fitPtsLngLat.push(pt);
    }

    if (isValidGpsCoord(pickupLat, pickupLng)) {
      if (!mlPickupMarkerRef.current) {
        const m = new Marker({
          element: makePinElement('#0E4D3A', 'P'),
          draggable: draggablePins,
          anchor: 'center',
        })
          .setLngLat([pickupLng, pickupLat])
          .setPopup(new Popup({ offset: 18 }).setText(pickupLabel || (isUrdu ? 'پک اپ' : 'Pickup')))
          .addTo(map);
        m.getElement().style.zIndex = '20';
        m.on('dragend', () => {
          const ll = m.getLngLat();
          onPickupDragRef.current?.(ll.lat, ll.lng);
        });
        mlPickupMarkerRef.current = m;
      } else {
        mlPickupMarkerRef.current.setLngLat([pickupLng, pickupLat]);
        mlPickupMarkerRef.current.setDraggable(draggablePins);
        mlPickupMarkerRef.current.getPopup()?.setText(pickupLabel || (isUrdu ? 'پک اپ' : 'Pickup'));
      }
      fitPtsLngLat.push([pickupLng, pickupLat]);
    } else if (mlPickupMarkerRef.current) {
      mlPickupMarkerRef.current.remove();
      mlPickupMarkerRef.current = null;
    }

    if (isValidGpsCoord(destLat, destLng)) {
      if (!mlDestMarkerRef.current) {
        const m = new Marker({
          element: makePinElement('#C26E08', 'D'),
          draggable: draggablePins,
          anchor: 'center',
        })
          .setLngLat([destLng, destLat])
          .setPopup(new Popup({ offset: 18 }).setText(destLabel || (isUrdu ? 'منزل' : 'Destination')))
          .addTo(map);
        m.getElement().style.zIndex = '20';
        m.on('dragend', () => {
          const ll = m.getLngLat();
          onDestDragRef.current?.(ll.lat, ll.lng);
        });
        mlDestMarkerRef.current = m;
      } else {
        mlDestMarkerRef.current.setLngLat([destLng, destLat]);
        mlDestMarkerRef.current.setDraggable(draggablePins);
        mlDestMarkerRef.current.getPopup()?.setText(destLabel || (isUrdu ? 'منزل' : 'Destination'));
      }
      fitPtsLngLat.push([destLng, destLat]);
    } else if (mlDestMarkerRef.current) {
      mlDestMarkerRef.current.remove();
      mlDestMarkerRef.current = null;
    }

    const endpointKey = [
      pickupLat.toFixed(4),
      pickupLng.toFixed(4),
      destLat.toFixed(4),
      destLng.toFixed(4),
      chosenRoute ? `r${chosenRoute.index}_${chosenRoute.coordsLngLat.length}` : 'nr',
    ].join('|');

    if (fitPtsLngLat.length > 0 && endpointKey !== lastEndpointBoundsKeyRef.current) {
      lastEndpointBoundsKeyRef.current = endpointKey;
      userPannedRef.current = false;
      const bounds = new LngLatBounds(fitPtsLngLat[0], fitPtsLngLat[0]);
      for (const p of fitPtsLngLat) bounds.extend(p);
      map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 400 });
    }
  }, [useVector, mlStyleVersion, pickupLat, pickupLng, pickupLabel, destLat, destLng, destLabel, draggablePins, isUrdu, chosenRoute]);

  // Smoothly animate independent Driver (R) marker
  useEffect(() => {
    if (!useVector) return;
    const map = mlMapRef.current;
    if (!map) return;

    const validDriver =
      Boolean(driverLocation?.sharingActive) &&
      driverLocation != null &&
      isValidGpsCoord(driverLocation.latitude, driverLocation.longitude);

    if (!validDriver || !driverLocation) {
      mlDriverMarkerRef.current?.remove();
      mlDriverMarkerRef.current = null;
      return;
    }

    const accLabel = driverLocation.accuracy > 0 ? ` (±${Math.round(driverLocation.accuracy)}m)` : '';
    const popupText = isUrdu ? `ڈرائیور کی موجودہ لوکیشن${accLabel}` : `Driver live location${accLabel}`;

    if (!mlDriverMarkerRef.current) {
      const m = new Marker({ element: makePinElement('#14201B', 'R', true), anchor: 'center' })
        .setLngLat([driverLocation.longitude, driverLocation.latitude])
        .setPopup(new Popup({ offset: 18 }).setText(popupText))
        .addTo(map);
      m.getElement().style.zIndex = '42';
      mlDriverMarkerRef.current = m;
    } else {
      mlDriverMarkerRef.current.getPopup()?.setText(popupText);
      animateMlMarkerTo(mlDriverMarkerRef.current, driverLocation.latitude, driverLocation.longitude, driverRafRef);
    }
  }, [useVector, mlStyleVersion, driverLocation, isUrdu]);

  // Smoothly animate independent Passenger (U) marker
  useEffect(() => {
    if (!useVector) return;
    const map = mlMapRef.current;
    if (!map) return;

    const validPax =
      Boolean(passengerLocation?.sharingActive) &&
      passengerLocation != null &&
      isValidGpsCoord(passengerLocation.latitude, passengerLocation.longitude);

    if (!validPax || !passengerLocation) {
      mlPaxMarkerRef.current?.remove();
      mlPaxMarkerRef.current = null;
      return;
    }

    const accLabel = passengerLocation.accuracy > 0 ? ` (±${Math.round(passengerLocation.accuracy)}m)` : '';
    const popupText = isUrdu ? `مسافر کی لائیو لوکیشن${accLabel}` : `Passenger live location${accLabel}`;

    if (!mlPaxMarkerRef.current) {
      const m = new Marker({ element: makePinElement('#1D4ED8', 'U', true), anchor: 'center' })
        .setLngLat([passengerLocation.longitude, passengerLocation.latitude])
        .setPopup(new Popup({ offset: 18 }).setText(popupText))
        .addTo(map);
      m.getElement().style.zIndex = '41';
      mlPaxMarkerRef.current = m;
    } else {
      mlPaxMarkerRef.current.getPopup()?.setText(popupText);
      animateMlMarkerTo(mlPaxMarkerRef.current, passengerLocation.latitude, passengerLocation.longitude, paxRafRef);
    }
  }, [useVector, mlStyleVersion, passengerLocation, isUrdu]);

  // Smoothly focus camera when user selects a search result
  useEffect(() => {
    if (!focusPoint || focusPoint.token === lastFocusTokenRef.current) return;
    if (!isValidGpsCoord(focusPoint.lat, focusPoint.lng)) return;
    lastFocusTokenRef.current = focusPoint.token;
    userPannedRef.current = true;
    if (mlMapRef.current) {
      mlMapRef.current.easeTo({
        center: [focusPoint.lng, focusPoint.lat],
        zoom: focusPoint.zoom ?? 15,
        duration: 500,
      });
    } else if (lfMapRef.current) {
      lfMapRef.current.setView([focusPoint.lat, focusPoint.lng], focusPoint.zoom ?? 15, { animate: true });
    }
  }, [focusPoint]);

  // ===========================================================================
  // NON-WEBGL FALLBACK: Leaflet + CARTO Voyager/DarkMatter @2x Retina
  // (never uses tile.openstreetmap.org as default commercial tile server!)
  // ===========================================================================
  useEffect(() => {
    if (useVector) return;
    const el = containerRef.current;
    if (!el || lfMapRef.current) return;

    const map = L.map(el, {
      center: [
        isValidGpsCoord(pickupLat, pickupLng) ? pickupLat : NOWSHERA_CENTER.lat,
        isValidGpsCoord(pickupLat, pickupLng) ? pickupLng : NOWSHERA_CENTER.lng,
      ],
      zoom: 13,
      zoomControl: true,
      tapTolerance: 15,
    });

    map.on('dragstart', () => {
      userPannedRef.current = true;
    });
    map.on('moveend', () => {
      setMapZoom(map.getZoom());
      setLabelRefreshTick((t) => t + 1);
    });
    map.on('zoomend', () => {
      setMapZoom(map.getZoom());
      setLabelRefreshTick((t) => t + 1);
    });

    lfRouteLayerRef.current = L.layerGroup().addTo(map);
    lfLocalityLayerRef.current = L.layerGroup().addTo(map);
    lfStaticPinLayerRef.current = L.layerGroup().addTo(map);
    lfMapRef.current = map;

    const invalidate = () => lfMapRef.current?.invalidateSize({ animate: false });
    const t1 = window.setTimeout(invalidate, 100);
    const t2 = window.setTimeout(invalidate, 400);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(invalidate) : null;
    ro?.observe(el);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      if (driverRafRef.current !== null) window.cancelAnimationFrame(driverRafRef.current);
      if (paxRafRef.current !== null) window.cancelAnimationFrame(paxRafRef.current);
      ro?.disconnect();
      map.remove();
      lfMapRef.current = null;
      lfBaseLayerRef.current = null;
      lfRouteLayerRef.current = null;
      lfLocalityLayerRef.current = null;
      lfStaticPinLayerRef.current = null;
      lfDriverMarkerRef.current = null;
      lfPaxMarkerRef.current = null;
      lastEndpointBoundsKeyRef.current = '';
    };
  }, [useVector]);

  useEffect(() => {
    if (useVector) return;
    const map = lfMapRef.current;
    if (!map) return;
    if (lfBaseLayerRef.current) {
      map.removeLayer(lfBaseLayerRef.current);
      lfBaseLayerRef.current = null;
    }
    const cfg = MAP_TILE_LAYERS[activeLayer];
    const url = isDark ? cfg.rasterDarkUrl : cfg.rasterLightUrl;
    const layer = L.tileLayer(url, {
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
    if (!map || !interactivePick) return;
    const handler = (e: L.LeafletMouseEvent) => onMapClickRef.current?.(e.latlng.lat, e.latlng.lng);
    map.on('click', handler);
    return () => {
      map.off('click', handler);
    };
  }, [useVector, interactivePick]);

  useEffect(() => {
    if (useVector) return;
    const group = lfRouteLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!hasRealRoadRoute || !chosenRoute) return;
    for (const opt of routeOptions) {
      if (opt.index === chosenRoute.index) continue;
      const alt = L.polyline(opt.latLngs, { color: '#64748B', weight: 5, opacity: 0.6, dashArray: '8 8' }).addTo(group);
      alt.on('click', () => setSelectedRouteIndex(opt.index));
    }
    L.polyline(chosenRoute.latLngs, { color: isDark ? '#0B1210' : '#FFFFFF', weight: 8, opacity: 0.8 }).addTo(group);
    L.polyline(chosenRoute.latLngs, { color: isDark ? '#34D399' : '#0E4D3A', weight: 5, opacity: 0.95 }).addTo(group);
  }, [useVector, routeOptions, chosenRoute, hasRealRoadRoute, isDark]);

  useEffect(() => {
    if (useVector) return;
    const map = lfMapRef.current;
    const group = lfLocalityLayerRef.current;
    if (!map || !group) return;
    group.clearLayers();
    if (!showLocalityLabels) return;

    const candidates = displayLocalities
      .map((loc) => {
        const isRoughOutline = /rough outline/i.test(loc.auditNote || loc.verificationSource || '');
        const ring = loc.boundary?.coordinates?.[0];
        if (!isRoughOutline && ring && ring.length >= 4 && mapZoom >= 12) {
          const latLngRing = ring.map(([lng, lat]) => [lat, lng] as [number, number]);
          L.polygon(latLngRing, {
            color: isDark ? '#34D399' : '#0E4D3A',
            weight: 1.5,
            opacity: isDark ? 0.55 : 0.45,
            dashArray: '5 4',
            fillColor: isDark ? '#34D399' : '#0E4D3A',
            fillOpacity: isDark ? 0.1 : 0.07,
            interactive: false,
          }).addTo(group);
        }
        const isPickupMatch = isValidGpsCoord(pickupLat, pickupLng) && Math.abs(loc.lat - pickupLat) < 0.0008 && Math.abs(loc.lng - pickupLng) < 0.0008;
        const isDestMatch = isValidGpsCoord(destLat, destLng) && Math.abs(loc.lat - destLat) < 0.0008 && Math.abs(loc.lng - destLng) < 0.0008;
        const tier = getEffectiveLabelTier(loc);
        const tierVisible =
          isPickupMatch ||
          isDestMatch ||
          (mapZoom < 12 ? tier === 'district' : mapZoom < 14 ? tier !== 'street' : true);
        if (!tierVisible) return null;
        const pt = map.latLngToContainerPoint([loc.lat, loc.lng]);
        return { loc, px: pt.x, py: pt.y, isPickupMatch, isDestMatch, isMatch: isPickupMatch || isDestMatch, isMinor: tier === 'street' };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const avoidPts: Array<{ x: number; y: number }> = [];
    if (isValidGpsCoord(pickupLat, pickupLng)) {
      const p = map.latLngToContainerPoint([pickupLat, pickupLng]);
      avoidPts.push({ x: p.x, y: p.y });
    }
    if (isValidGpsCoord(destLat, destLng)) {
      const d = map.latLngToContainerPoint([destLat, destLng]);
      avoidPts.push({ x: d.x, y: d.y });
    }

    const nonOverlapping = filterNonOverlappingLocalities(candidates, avoidPts, isUrdu);
    for (const { loc, isPickupMatch, isDestMatch } of nonOverlapping) {
      const chip = buildLocalityChipEl(loc, isUrdu, isPickupMatch, isDestMatch, false);
      const ver = getVerificationPopupLabel(loc, isUrdu);
      L.marker([loc.lat, loc.lng], {
        icon: L.divIcon({ className: 'carwaan-locality-icon', html: chip.outerHTML, iconSize: [0, 0], iconAnchor: [0, 0] }),
      })
        .bindTooltip(`${isUrdu ? loc.nameUr : loc.name} — ${ver.text}`)
        .addTo(group);
    }
  }, [useVector, labelRefreshTick, showLocalityLabels, mapZoom, displayLocalities, pickupLat, pickupLng, destLat, destLng, isUrdu, isDark]);

  useEffect(() => {
    if (useVector) return;
    const map = lfMapRef.current;
    const group = lfStaticPinLayerRef.current;
    if (!map || !group) return;
    group.clearLayers();
    const fitPts: [number, number][] = chosenRoute ? [...chosenRoute.latLngs] : [];
    if (isValidGpsCoord(pickupLat, pickupLng)) {
      const m = L.marker([pickupLat, pickupLng], { icon: makeLeafletPinIcon('#0E4D3A', 'P'), draggable: draggablePins }).addTo(group);
      if (draggablePins) m.on('dragend', () => onPickupDragRef.current?.(m.getLatLng().lat, m.getLatLng().lng));
      fitPts.push([pickupLat, pickupLng]);
    }
    if (isValidGpsCoord(destLat, destLng)) {
      const m = L.marker([destLat, destLng], { icon: makeLeafletPinIcon('#C26E08', 'D'), draggable: draggablePins }).addTo(group);
      if (draggablePins) m.on('dragend', () => onDestDragRef.current?.(m.getLatLng().lat, m.getLatLng().lng));
      fitPts.push([destLat, destLng]);
    }
    const key = `${pickupLat.toFixed(4)}|${pickupLng.toFixed(4)}|${destLat.toFixed(4)}|${destLng.toFixed(4)}`;
    if (fitPts.length > 0 && key !== lastEndpointBoundsKeyRef.current) {
      lastEndpointBoundsKeyRef.current = key;
      map.fitBounds(L.latLngBounds(fitPts), { padding: [42, 42], maxZoom: 15 });
    }
  }, [useVector, pickupLat, pickupLng, destLat, destLng, draggablePins, chosenRoute]);

  useEffect(() => {
    if (useVector) return;
    const map = lfMapRef.current;
    if (!map) return;
    const validDriver = Boolean(driverLocation?.sharingActive) && driverLocation != null && isValidGpsCoord(driverLocation.latitude, driverLocation.longitude);
    if (!validDriver || !driverLocation) {
      if (lfDriverMarkerRef.current) { map.removeLayer(lfDriverMarkerRef.current); lfDriverMarkerRef.current = null; }
      return;
    }
    if (!lfDriverMarkerRef.current) {
      lfDriverMarkerRef.current = L.marker([driverLocation.latitude, driverLocation.longitude], { icon: makeLeafletPinIcon('#14201B', 'R', true), zIndexOffset: 420 }).addTo(map);
    } else {
      animateLeafletMarkerTo(lfDriverMarkerRef.current, driverLocation.latitude, driverLocation.longitude, driverRafRef);
    }
  }, [useVector, driverLocation]);

  useEffect(() => {
    if (useVector) return;
    const map = lfMapRef.current;
    if (!map) return;
    const validPax = Boolean(passengerLocation?.sharingActive) && passengerLocation != null && isValidGpsCoord(passengerLocation.latitude, passengerLocation.longitude);
    if (!validPax || !passengerLocation) {
      if (lfPaxMarkerRef.current) { map.removeLayer(lfPaxMarkerRef.current); lfPaxMarkerRef.current = null; }
      return;
    }
    if (!lfPaxMarkerRef.current) {
      lfPaxMarkerRef.current = L.marker([passengerLocation.latitude, passengerLocation.longitude], { icon: makeLeafletPinIcon('#1D4ED8', 'U', true), zIndexOffset: 410 }).addTo(map);
    } else {
      animateLeafletMarkerTo(lfPaxMarkerRef.current, passengerLocation.latitude, passengerLocation.longitude, paxRafRef);
    }
  }, [useVector, passengerLocation]);

  const handleLocateMe = () => {
    setMapNotice('');
    if (!navigator.geolocation) {
      setMapNotice(isUrdu ? 'اس ڈیوائس پر GPS دستیاب نہیں ہے۔' : 'GPS is not supported on this device.');
      return;
    }
    setLocatingMe(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingMe(false);
        const { latitude, longitude } = pos.coords;
        if (!isValidGpsCoord(latitude, longitude)) {
          setMapNotice(isUrdu ? 'درست لوکیشن نہیں ملی۔' : 'Could not obtain a valid GPS coordinate.');
          return;
        }
        userPannedRef.current = true;
        if (mlMapRef.current) mlMapRef.current.easeTo({ center: [longitude, latitude], zoom: 15, duration: 500 });
        else lfMapRef.current?.setView([latitude, longitude], 15, { animate: true });
        if (interactivePickRef.current && onMapClickRef.current) onMapClickRef.current(latitude, longitude);
      },
      () => {
        setLocatingMe(false);
        setMapNotice(
          isUrdu
            ? 'لوکیشن حاصل نہیں ہو سکی — براؤزر GPS اجازت چیک کریں۔'
            : 'Unable to fetch your location — check browser GPS permissions.',
        );
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 12000 },
    );
  };

  const handleJumpHub = (lat: number, lng: number, zoom: number) => {
    userPannedRef.current = true;
    if (mlMapRef.current) mlMapRef.current.easeTo({ center: [lng, lat], zoom, duration: 500 });
    else lfMapRef.current?.setView([lat, lng], zoom, { animate: true });
  };

  const handleApplyManualCoords = () => {
    setManualCoordError('');
    const parsed = parseManualCoordinates(manualCoordInput);
    if (!parsed) {
      setManualCoordError(
        isUrdu ? 'درست کوآرڈینیٹس درج کریں، مثلاً: 32.6416, 73.7204' : 'Enter valid coordinates like: 32.6416, 73.7204',
      );
      return;
    }
    userPannedRef.current = true;
    if (mlMapRef.current) mlMapRef.current.easeTo({ center: [parsed.lng, parsed.lat], zoom: 15, duration: 500 });
    else lfMapRef.current?.setView([parsed.lat, parsed.lng], 15, { animate: true });
    if (manualCoordTarget === 'pickup' && onPickupDragRef.current) onPickupDragRef.current(parsed.lat, parsed.lng);
    else if (manualCoordTarget === 'dest' && onDestDragRef.current) onDestDragRef.current(parsed.lat, parsed.lng);
    else if (onMapClickRef.current) onMapClickRef.current(parsed.lat, parsed.lng);
    setManualCoordInput('');
  };

  const locMs = driverLocation ? toMillis(driverLocation.updatedAt) : 0;
  const isStale = Boolean(locMs && Date.now() - locMs > 120_000);
  const paxMs = passengerLocation ? toMillis(passengerLocation.updatedAt) : 0;
  const isPaxStale = Boolean(paxMs && Date.now() - paxMs > 120_000);

  const displayedDistanceKm =
    hasRealRoadRoute && chosenRoute
      ? chosenRoute.distanceKm
      : calculateDistanceKm(pickupLat, pickupLng, destLat, destLng);

  const showPickerTools = interactivePick || draggablePins;

  return (
    <div className={`space-y-2 ${wrapperClassName}`}>
      <div
        className={`relative w-full ${heightClass} ${
          compactMode ? 'rounded-none sm:rounded-2xl border-y sm:border' : 'rounded-2xl border'
        } overflow-hidden bg-[#E7ECE9] ${
          interactivePick ? 'carwaan-picking border-[#0E4D3A] ring-2 ring-[#0E4D3A]/30' : 'border-[#DCE3DF]'
        }`}
      >
        <div ref={containerRef} className="h-full w-full" />

        {/* Layer Switcher (Map / Streets / Satellite) */}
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

        {/* Floating Map Controls (My Location, Recenter, Refresh Route) */}
        <div className="absolute bottom-7 end-2.5 z-[400] flex flex-col gap-1.5">
          <button
            type="button"
            onClick={handleLocateMe}
            title={isUrdu ? 'میری لوکیشن' : 'My Location'}
            aria-label={isUrdu ? 'میری لوکیشن' : 'My Location'}
            className="w-9 h-9 rounded-xl border border-[#DCE3DF] bg-white/95 shadow-sm flex items-center justify-center text-[#0E4D3A] hover:bg-[#E7F0EC] disabled:opacity-60"
            disabled={locatingMe}
          >
            <LocateFixed className={`w-4 h-4 ${locatingMe ? 'animate-pulse' : ''}`} />
          </button>
          <button
            type="button"
            onClick={fitAllPoints}
            title={isUrdu ? 'دوبارہ مرکز میں لائیں' : 'Recenter route'}
            aria-label={isUrdu ? 'دوبارہ مرکز میں لائیں' : 'Recenter route'}
            className="w-9 h-9 rounded-xl border border-[#DCE3DF] bg-white/95 shadow-sm flex items-center justify-center text-[#14201B] hover:bg-[#F6F8F6]"
          >
            <Crosshair className="w-4 h-4" />
          </button>
          {hasValidEndpoints && (
            <button
              type="button"
              onClick={handleRetry}
              title={isUrdu ? 'راستہ تازہ کریں' : 'Refresh route'}
              aria-label={isUrdu ? 'راستہ تازہ کریں' : 'Refresh route'}
              className="w-9 h-9 rounded-xl border border-[#DCE3DF] bg-white/95 shadow-sm flex items-center justify-center text-[#14201B] hover:bg-[#F6F8F6]"
            >
              <RefreshCw className={`w-4 h-4 ${fetchingRoute ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>

        {/* Loading indicator */}
        {fetchingRoute && (
          <div className="absolute top-2.5 start-12 z-[400] rounded-lg border border-[#DCE3DF] bg-white/95 px-2.5 py-1 text-[10px] font-semibold text-[#0E4D3A] shadow-sm">
            {isUrdu ? 'سڑک کا راستہ لوڈ ہو رہا ہے...' : 'Loading road route...'}
          </div>
        )}
      </div>

      {/* Pakistan Regional Quick-Jump & Manual GPS Coordinates Toggle */}
      {showPickerTools && !compactMode && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowTools((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0E4D3A] hover:underline"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>
              {showTools
                ? isUrdu
                  ? 'شہر / دستی GPS چھپائیں'
                  : 'Hide Pakistan hubs & manual GPS'
                : isUrdu
                  ? 'پاکستان شہر (ڈنگہ، گجرات، لاہور...) اور دستی GPS'
                  : 'Jump to city (Dinga, Gujrat, Lahore...) or paste GPS'}
            </span>
          </button>

          {showTools && (
            <div className="rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3 space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {PAKISTAN_MAP_HUBS.map((hub) => (
                  <button
                    key={hub.id}
                    type="button"
                    onClick={() => handleJumpHub(hub.lat, hub.lng, hub.zoom)}
                    className="px-2.5 py-1 rounded-lg border border-[#DCE3DF] bg-white text-[11px] font-semibold text-[#14201B] hover:border-[#0E4D3A] hover:text-[#0E4D3A]"
                  >
                    {isUrdu ? hub.nameUr : hub.nameEn}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(onPickupDragEnd || onDestDragEnd) && (
                  <select
                    value={manualCoordTarget}
                    onChange={(e) => setManualCoordTarget(e.target.value as 'pickup' | 'dest')}
                    aria-label={isUrdu ? 'پن منتخب کریں' : 'Coordinate target pin'}
                    className="min-h-[34px] rounded-lg border border-[#DCE3DF] bg-white px-2 text-[11px] font-semibold text-[#14201B]"
                  >
                    <option value="pickup">{isUrdu ? 'پک اپ (P)' : 'Pickup (P)'}</option>
                    <option value="dest">{isUrdu ? 'منزل (D)' : 'Dropoff (D)'}</option>
                  </select>
                )}
                <input
                  type="text"
                  value={manualCoordInput}
                  onChange={(e) => setManualCoordInput(e.target.value)}
                  placeholder="32.6416, 73.7204"
                  className="flex-1 min-w-[160px] min-h-[34px] rounded-lg border border-[#DCE3DF] bg-white px-2.5 text-[11px] font-mono text-[#14201B]"
                />
                <button
                  type="button"
                  onClick={handleApplyManualCoords}
                  className="min-h-[34px] px-3 rounded-lg bg-[#0E4D3A] text-white text-[11px] font-semibold"
                >
                  {isUrdu ? 'پن لگائیں' : 'Set Pin'}
                </button>
              </div>
              {manualCoordError && <p className="text-[11px] text-[#991B1B]">{manualCoordError}</p>}
            </div>
          )}
        </div>
      )}

      {mapNotice && (
        <p className="text-[11px] text-[#7C4A03] bg-[#FDF3E3] border border-[#F3D39B] rounded-xl px-3 py-1.5">
          {mapNotice}
        </p>
      )}

      {/* Alternative route chips when OSRM provides multiple routes */}
      {routeOptions.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-[#52635B]">{isUrdu ? 'راستے:' : 'Routes:'}</span>
          {routeOptions.map((opt) => {
            const active = chosenRoute?.index === opt.index;
            return (
              <button
                key={opt.index}
                type="button"
                onClick={() => setSelectedRouteIndex(opt.index)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border transition-colors ${
                  active
                    ? 'bg-[#0E4D3A] border-[#0E4D3A] text-white'
                    : 'bg-white border-[#DCE3DF] text-[#52635B] hover:border-[#0E4D3A]'
                }`}
              >
                {opt.index === 0 ? (isUrdu ? 'اہم' : 'Best') : `${isUrdu ? 'متبادل' : 'Alt'} ${opt.index}`} · {opt.distanceKm} km · ~{opt.durationMin}m
              </button>
            );
          })}
        </div>
      )}

      {routeUnavailable && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F3D39B] bg-[#FDF3E3] px-3 py-2 text-[11px] text-[#7C4A03]">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isUrdu
                ? `سڑک کا راستہ عارضی طور پر دستیاب نہیں ہے۔ فاصلہ صرف تخمینہ ہے (~${displayedDistanceKm} km)۔`
                : `Road route is temporarily unavailable — straight line omitted. Approx. distance (~${displayedDistanceKm} km) is an estimate.`}
            </span>
          </span>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex items-center gap-1 rounded-lg border border-[#D49A45] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#7C4A03] hover:bg-[#FFF9EE]"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{isUrdu ? 'دوبارہ کوشش' : 'Retry'}</span>
          </button>
        </div>
      )}

      {!compactMode ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#52635B]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-[#0E4D3A]" />
              <span>{isUrdu ? 'P = پک اپ' : 'P = Pickup'}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-[#C26E08]" />
              <span>{isUrdu ? 'D = منزل' : 'D = Dropoff'}</span>
            </span>
            {hasRealRoadRoute && (
              <span className="inline-flex items-center gap-1 font-medium text-[#0E4D3A]">
                <Route className="w-3.5 h-3.5" />
                <span>{isUrdu ? 'سڑک روٹ' : 'Road route'}</span>
              </span>
            )}
            {showDistance && displayedDistanceKm > 0 && (
              <span className={`font-mono font-semibold tabular-nums ${hasRealRoadRoute ? 'text-[#0E4D3A]' : 'text-[#9A5806]'}`}>
                {hasRealRoadRoute
                  ? `${displayedDistanceKm} km${chosenRoute?.durationMin ? ` · ~${chosenRoute.durationMin} min` : ''}`
                  : `~${displayedDistanceKm} km (${isUrdu ? 'تخمینہ' : 'est.'})`}
              </span>
            )}
            {driverLocation?.sharingActive && (
              <span className={`inline-flex items-center gap-1 font-medium ${isStale ? 'text-[#9A5806]' : 'text-[#14201B]'}`}>
                <Navigation className="w-3.5 h-3.5" />
                <span>
                  {isUrdu ? 'R = ڈرائیور' : 'R = Driver'} · {formatTimeAgo(driverLocation.updatedAt, isUrdu)}
                  {driverLocation.accuracy > 0 ? ` (±${Math.round(driverLocation.accuracy)}m)` : ''}
                  {isStale ? (isUrdu ? ' · سگنل پرانا' : ' · Stale') : isUrdu ? ' · لائیو' : ' · Live'}
                </span>
              </span>
            )}
            {passengerLocation?.sharingActive && (
              <span className={`inline-flex items-center gap-1 font-medium ${isPaxStale ? 'text-[#9A5806]' : 'text-[#1D4ED8]'}`}>
                <Navigation className="w-3.5 h-3.5" />
                <span>
                  {isUrdu ? 'U = مسافر' : 'U = Passenger'} · {formatTimeAgo(passengerLocation.updatedAt, isUrdu)}
                  {passengerLocation.accuracy > 0 ? ` (±${Math.round(passengerLocation.accuracy)}m)` : ''}
                  {isPaxStale ? (isUrdu ? ' · سگنل پرانا' : ' · Stale') : ''}
                </span>
              </span>
            )}
          </div>
          {draggablePins && !interactivePick && (
            <span className="text-[11px] text-[#52635B]">
              {isUrdu ? 'P یا D پن کو گھسیٹیں' : 'Drag P or D pins to adjust'}
            </span>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#52635B]">
          <div className="flex items-center gap-2.5">
            {showDistance && displayedDistanceKm > 0 && (
              <span className={`inline-flex items-center gap-1 font-medium tabular-nums ${hasRealRoadRoute ? 'text-[#0E4D3A]' : 'text-[#9A5806]'}`}>
                <Route className="w-3.5 h-3.5" />
                {hasRealRoadRoute
                  ? `${displayedDistanceKm} km${chosenRoute?.durationMin ? ` · ~${chosenRoute.durationMin} min` : ''}`
                  : `~${displayedDistanceKm} km`}
              </span>
            )}
            <span className="text-[#52635B]">
              {isUrdu
                ? mapZoom < 14
                  ? 'علاقوں کے لیے زوم ان کریں'
                  : 'پن لگانے کے لیے علاقے پر ٹیپ کریں'
                : mapZoom < 14
                  ? 'Zoom in for smaller colonies'
                  : 'Tap any locality label to set pin'}
            </span>
          </div>
          {showPickerTools && (
            <button
              type="button"
              onClick={() => setShowTools((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E4D3A] hover:underline"
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>{showTools ? (isUrdu ? 'چھپائیں' : 'Hide tools') : isUrdu ? 'ایڈوانسڈ نقشہ' : 'Map tools'}</span>
            </button>
          )}
        </div>
      )}

      {showPickerTools && compactMode && showTools && (
        <div className="rounded-xl border border-[#DCE3DF] bg-[#F6F8F6] p-3 space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            {PAKISTAN_MAP_HUBS.map((hub) => (
              <button
                key={hub.id}
                type="button"
                onClick={() => handleJumpHub(hub.lat, hub.lng, hub.zoom)}
                className="px-2.5 py-1 rounded-lg border border-[#DCE3DF] bg-white text-[11px] font-semibold text-[#14201B] hover:border-[#0E4D3A] hover:text-[#0E4D3A]"
              >
                {isUrdu ? hub.nameUr : hub.nameEn}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(onPickupDragEnd || onDestDragEnd) && (
              <select
                value={manualCoordTarget}
                onChange={(e) => setManualCoordTarget(e.target.value as 'pickup' | 'dest')}
                aria-label={isUrdu ? 'پن منتخب کریں' : 'Coordinate target pin'}
                className="min-h-[34px] rounded-lg border border-[#DCE3DF] bg-white px-2 text-[11px] font-semibold text-[#14201B]"
              >
                <option value="pickup">{isUrdu ? 'پک اپ (P)' : 'Pickup (P)'}</option>
                <option value="dest">{isUrdu ? 'منزل (D)' : 'Dropoff (D)'}</option>
              </select>
            )}
            <input
              type="text"
              value={manualCoordInput}
              onChange={(e) => setManualCoordInput(e.target.value)}
              placeholder="32.6416, 73.7204"
              className="flex-1 min-w-[160px] min-h-[34px] rounded-lg border border-[#DCE3DF] bg-white px-2.5 text-[11px] font-mono text-[#14201B]"
            />
            <button
              type="button"
              onClick={handleApplyManualCoords}
              className="min-h-[34px] px-3 rounded-lg bg-[#0E4D3A] text-white text-[11px] font-semibold"
            >
              {isUrdu ? 'پن لگائیں' : 'Set Pin'}
            </button>
          </div>
          {manualCoordError && <p className="text-[11px] text-[#991B1B]">{manualCoordError}</p>}
        </div>
      )}
    </div>
  );
};
