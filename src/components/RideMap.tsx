import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  CARTO_FALLBACK_TILE,
  isValidGpsCoord,
  MAP_TILE_LAYERS,
  PAKISTAN_MAP_HUBS,
  parseManualCoordinates,
  type MapLayerId,
} from '../lib/mapConfig';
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
}

function makePinIcon(color: string, label: string, pulse = false) {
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

function animateMarkerTo(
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
  // Snap immediately if barely moved or teleported > ~20km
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
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const staticPinLayerRef = useRef<L.LayerGroup | null>(null);
  const driverMarkerRef = useRef<L.Marker | null>(null);
  const paxMarkerRef = useRef<L.Marker | null>(null);
  const driverRafRef = useRef<number | null>(null);
  const paxRafRef = useRef<number | null>(null);
  const lastEndpointBoundsKeyRef = useRef<string>('');
  const userPannedRef = useRef<boolean>(false);
  const onMapClickRef = useRef(onMapClick);
  const onPickupDragRef = useRef(onPickupDragEnd);
  const onDestDragRef = useRef(onDestDragEnd);
  const isUrdu = language === 'ur';

  const [activeLayer, setActiveLayer] = useState<MapLayerId>('streets');
  const [fetchedRoute, setFetchedRoute] = useState<RoadDistanceResult | null>(null);
  const [fetchingRoute, setFetchingRoute] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0); // 0 = primary, 1.. = alternatives
  const [locatingMe, setLocatingMe] = useState(false);
  const [mapNotice, setMapNotice] = useState('');
  const [showTools, setShowTools] = useState(false);
  const [manualCoordInput, setManualCoordInput] = useState('');
  const [manualCoordTarget, setManualCoordTarget] = useState<'pickup' | 'dest'>('pickup');
  const [manualCoordError, setManualCoordError] = useState('');

  onMapClickRef.current = onMapClick;
  onPickupDragRef.current = onPickupDragEnd;
  onDestDragRef.current = onDestDragEnd;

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
    }> = [];
    if (activeRoute?.source === 'osrm') {
      const primaryPts = geoJsonLineToLatLngs(activeRoute.geometry);
      if (primaryPts.length >= 2) {
        list.push({
          index: 0,
          distanceKm: activeRoute.distanceKm,
          durationMin: activeRoute.durationMin,
          latLngs: primaryPts,
        });
      }
      if (Array.isArray(activeRoute.alternatives)) {
        activeRoute.alternatives.forEach((alt, idx) => {
          const pts = geoJsonLineToLatLngs(alt.geometry);
          if (pts.length >= 2) {
            list.push({
              index: idx + 1,
              distanceKm: alt.distanceKm,
              durationMin: alt.durationMin,
              latLngs: pts,
            });
          }
        });
      }
    }
    return list;
  }, [activeRoute]);

  useEffect(() => {
    if (selectedRouteIndex >= routeOptions.length) {
      setSelectedRouteIndex(0);
    }
  }, [routeOptions.length, selectedRouteIndex]);

  const chosenRoute = routeOptions[selectedRouteIndex] || routeOptions[0] || null;
  const hasRealRoadRoute = Boolean(chosenRoute && chosenRoute.latLngs.length >= 2);
  const routeUnavailable =
    hasValidEndpoints &&
    !fetchingRoute &&
    Boolean(activeRoute?.routeUnavailable || (activeRoute && activeRoute.source !== 'osrm' && !hasRealRoadRoute));

  const handleRetry = useCallback(() => {
    setMapNotice('');
    if (onRetryRoute) {
      onRetryRoute();
    } else {
      setRetryToken((n) => n + 1);
    }
  }, [onRetryRoute]);

  const fitAllPoints = useCallback(() => {
    const map = mapRef.current;
    if (!map || !containerRef.current || containerRef.current.offsetWidth === 0) return;
    const pts: [number, number][] = [];
    if (chosenRoute) {
      for (const pt of chosenRoute.latLngs) pts.push(pt);
    }
    if (isValidGpsCoord(pickupLat, pickupLng)) pts.push([pickupLat, pickupLng]);
    if (isValidGpsCoord(destLat, destLng)) pts.push([destLat, destLng]);
    if (
      driverLocation?.sharingActive &&
      isValidGpsCoord(driverLocation.latitude, driverLocation.longitude)
    ) {
      pts.push([driverLocation.latitude, driverLocation.longitude]);
    }
    if (
      passengerLocation?.sharingActive &&
      isValidGpsCoord(passengerLocation.latitude, passengerLocation.longitude)
    ) {
      pts.push([passengerLocation.latitude, passengerLocation.longitude]);
    }
    if (pts.length > 0) {
      userPannedRef.current = false;
      map.fitBounds(L.latLngBounds(pts), { padding: [42, 42], maxZoom: 15 });
    }
  }, [chosenRoute, pickupLat, pickupLng, destLat, destLng, driverLocation, passengerLocation]);

  // Initialize Leaflet map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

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

    routeLayerRef.current = L.layerGroup().addTo(map);
    staticPinLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const invalidate = () => {
      if (mapRef.current) {
        mapRef.current.invalidateSize({ animate: false });
      }
    };
    const t1 = window.setTimeout(invalidate, 100);
    const t2 = window.setTimeout(invalidate, 400);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(invalidate);
      ro.observe(el);
    }

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      if (driverRafRef.current !== null) window.cancelAnimationFrame(driverRafRef.current);
      if (paxRafRef.current !== null) window.cancelAnimationFrame(paxRafRef.current);
      if (ro) ro.disconnect();
      map.remove();
      mapRef.current = null;
      baseLayerRef.current = null;
      routeLayerRef.current = null;
      staticPinLayerRef.current = null;
      driverMarkerRef.current = null;
      paxMarkerRef.current = null;
      lastEndpointBoundsKeyRef.current = '';
      userPannedRef.current = false;
    };
  }, []);

  // Swap tile layer cleanly when user switches Streets / OSM / Satellite, with CARTO fallback
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
      baseLayerRef.current = null;
    }

    const cfg = MAP_TILE_LAYERS[activeLayer];
    const tileLayer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {}),
    });

    let errorCount = 0;
    let fallbackAdded = false;
    tileLayer.on('tileerror', () => {
      errorCount += 1;
      if (fallbackAdded || errorCount < 3) return;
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

    tileLayer.addTo(map);
    tileLayer.bringToBack();
    baseLayerRef.current = tileLayer;
  }, [activeLayer]);

  // Interactive click handler
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !interactivePick) return;
    const handler = (e: L.LeafletMouseEvent) => {
      if (onMapClickRef.current) {
        onMapClickRef.current(e.latlng.lat, e.latlng.lng);
      }
    };
    map.on('click', handler);
    return () => {
      map.off('click', handler);
    };
  }, [interactivePick]);

  // Render real OSRM road route(s) (never a straight-line fallback)
  useEffect(() => {
    const group = routeLayerRef.current;
    if (!group) return;
    group.clearLayers();

    if (!hasRealRoadRoute || !chosenRoute) return;

    // Render non-selected alternatives first as clickable muted dashed lines
    for (const opt of routeOptions) {
      if (opt.index === chosenRoute.index) continue;
      const altLine = L.polyline(opt.latLngs, {
        color: '#64748B',
        weight: 5,
        opacity: 0.58,
        dashArray: '8 8',
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);
      altLine.bindTooltip(
        `${opt.distanceKm} km · ~${opt.durationMin} min (${isUrdu ? 'متبادل راستہ' : 'Alt route'})`,
        { sticky: true },
      );
      altLine.on('click', () => setSelectedRouteIndex(opt.index));
    }

    // Selected route on top with crisp casing
    L.polyline(chosenRoute.latLngs, {
      color: '#FFFFFF',
      weight: 8,
      opacity: 0.78,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(group);
    L.polyline(chosenRoute.latLngs, {
      color: '#0E4D3A',
      weight: 5,
      opacity: 0.94,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(group);
  }, [routeOptions, chosenRoute, hasRealRoadRoute, isUrdu]);

  // Render pickup/destination pins and fit bounds ONLY when endpoints/route change (never on live GPS ticks!)
  useEffect(() => {
    const map = mapRef.current;
    const group = staticPinLayerRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const fitPoints: [number, number][] = [];
    if (chosenRoute) {
      for (const pt of chosenRoute.latLngs) fitPoints.push(pt);
    }

    if (isValidGpsCoord(pickupLat, pickupLng)) {
      const m = L.marker([pickupLat, pickupLng], {
        icon: makePinIcon('#0E4D3A', 'P'),
        draggable: draggablePins,
        zIndexOffset: 200,
      })
        .bindPopup(pickupLabel || (isUrdu ? 'پک اپ' : 'Pickup'))
        .addTo(group);
      if (draggablePins) {
        m.on('dragend', () => {
          const pos = m.getLatLng();
          if (onPickupDragRef.current) onPickupDragRef.current(pos.lat, pos.lng);
        });
      }
      fitPoints.push([pickupLat, pickupLng]);
    }

    if (isValidGpsCoord(destLat, destLng)) {
      const m = L.marker([destLat, destLng], {
        icon: makePinIcon('#C26E08', 'D'),
        draggable: draggablePins,
        zIndexOffset: 200,
      })
        .bindPopup(destLabel || (isUrdu ? 'منزل' : 'Destination'))
        .addTo(group);
      if (draggablePins) {
        m.on('dragend', () => {
          const pos = m.getLatLng();
          if (onDestDragRef.current) onDestDragRef.current(pos.lat, pos.lng);
        });
      }
      fitPoints.push([destLat, destLng]);
    }

    const endpointKey = [
      pickupLat.toFixed(4),
      pickupLng.toFixed(4),
      destLat.toFixed(4),
      destLng.toFixed(4),
      chosenRoute ? `r${chosenRoute.index}_${chosenRoute.latLngs.length}` : 'nr',
    ].join('|');

    if (fitPoints.length > 0 && endpointKey !== lastEndpointBoundsKeyRef.current) {
      lastEndpointBoundsKeyRef.current = endpointKey;
      userPannedRef.current = false;
      if (containerRef.current && containerRef.current.offsetWidth > 0) {
        map.fitBounds(L.latLngBounds(fitPoints), { padding: [42, 42], maxZoom: 15 });
      }
    }
  }, [pickupLat, pickupLng, pickupLabel, destLat, destLng, destLabel, draggablePins, isUrdu, chosenRoute]);

  // Smoothly animate persistent Driver (R) marker without destroying/recreating or forcing recenter
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const validDriver =
      Boolean(driverLocation?.sharingActive) &&
      driverLocation != null &&
      isValidGpsCoord(driverLocation.latitude, driverLocation.longitude);

    if (!validDriver || !driverLocation) {
      if (driverMarkerRef.current) {
        map.removeLayer(driverMarkerRef.current);
        driverMarkerRef.current = null;
      }
      return;
    }

    const accLabel = driverLocation.accuracy > 0 ? ` (±${Math.round(driverLocation.accuracy)}m)` : '';
    const popupText = isUrdu
      ? `ڈرائیور کی موجودہ لوکیشن${accLabel}`
      : `Driver live location${accLabel}`;

    if (!driverMarkerRef.current) {
      driverMarkerRef.current = L.marker([driverLocation.latitude, driverLocation.longitude], {
        icon: makePinIcon('#14201B', 'R', true),
        zIndexOffset: 420,
      })
        .bindPopup(popupText)
        .addTo(map);
    } else {
      driverMarkerRef.current.setPopupContent(popupText);
      animateMarkerTo(driverMarkerRef.current, driverLocation.latitude, driverLocation.longitude, driverRafRef);
    }
  }, [driverLocation, isUrdu]);

  // Smoothly animate persistent Passenger (U) marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const validPax =
      Boolean(passengerLocation?.sharingActive) &&
      passengerLocation != null &&
      isValidGpsCoord(passengerLocation.latitude, passengerLocation.longitude);

    if (!validPax || !passengerLocation) {
      if (paxMarkerRef.current) {
        map.removeLayer(paxMarkerRef.current);
        paxMarkerRef.current = null;
      }
      return;
    }

    const accLabel = passengerLocation.accuracy > 0 ? ` (±${Math.round(passengerLocation.accuracy)}m)` : '';
    const popupText = isUrdu
      ? `مسافر کی لائیو لوکیشن${accLabel}`
      : `Passenger live location${accLabel}`;

    if (!paxMarkerRef.current) {
      paxMarkerRef.current = L.marker([passengerLocation.latitude, passengerLocation.longitude], {
        icon: makePinIcon('#1D4ED8', 'U', true),
        zIndexOffset: 410,
      })
        .bindPopup(popupText)
        .addTo(map);
    } else {
      paxMarkerRef.current.setPopupContent(popupText);
      animateMarkerTo(paxMarkerRef.current, passengerLocation.latitude, passengerLocation.longitude, paxRafRef);
    }
  }, [passengerLocation, isUrdu]);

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
        mapRef.current?.setView([latitude, longitude], 15, { animate: true });
        if (interactivePick && onMapClickRef.current) {
          onMapClickRef.current(latitude, longitude);
        }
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
    mapRef.current?.setView([lat, lng], zoom, { animate: true });
  };

  const handleApplyManualCoords = () => {
    setManualCoordError('');
    const parsed = parseManualCoordinates(manualCoordInput);
    if (!parsed) {
      setManualCoordError(
        isUrdu
          ? 'درست کوآرڈینیٹس درج کریں، مثلاً: 32.6416, 73.7204'
          : 'Enter valid coordinates like: 32.6416, 73.7204',
      );
      return;
    }
    userPannedRef.current = true;
    mapRef.current?.setView([parsed.lat, parsed.lng], 15, { animate: true });
    if (manualCoordTarget === 'pickup' && onPickupDragRef.current) {
      onPickupDragRef.current(parsed.lat, parsed.lng);
    } else if (manualCoordTarget === 'dest' && onDestDragRef.current) {
      onDestDragRef.current(parsed.lat, parsed.lng);
    } else if (onMapClickRef.current) {
      onMapClickRef.current(parsed.lat, parsed.lng);
    }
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
    <div className="space-y-2.5">
      <div
        className={`relative w-full ${heightClass} rounded-2xl overflow-hidden border bg-[#E7ECE9] ${
          interactivePick ? 'carwaan-picking border-[#0E4D3A] ring-2 ring-[#0E4D3A]/30' : 'border-[#DCE3DF]'
        }`}
      >
        <div ref={containerRef} className="h-full w-full" />

        {/* Layer Switcher (Streets / OSM / Satellite) */}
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
                  active
                    ? 'bg-[#0E4D3A] text-white'
                    : 'text-[#52635B] hover:bg-[#F6F8F6]'
                }`}
              >
                {isUrdu ? cfg.labelUr : cfg.labelEn}
              </button>
            );
          })}
        </div>

        {/* Floating Map Controls (My Location, Recenter, Refresh Route) */}
        <div className="absolute bottom-3 end-2.5 z-[400] flex flex-col gap-1.5">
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
      {showPickerTools && (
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
              {manualCoordError && (
                <p className="text-[11px] text-[#991B1B]">{manualCoordError}</p>
              )}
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
          <span className="text-[11px] font-medium text-[#52635B]">
            {isUrdu ? 'راستے:' : 'Routes:'}
          </span>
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
            <span
              className={`font-mono font-semibold tabular-nums ${
                hasRealRoadRoute ? 'text-[#0E4D3A]' : 'text-[#9A5806]'
              }`}
            >
              {hasRealRoadRoute
                ? `${displayedDistanceKm} km${chosenRoute?.durationMin ? ` · ~${chosenRoute.durationMin} min` : ''}`
                : `~${displayedDistanceKm} km (${isUrdu ? 'تخمینہ' : 'est.'})`}
            </span>
          )}
          {driverLocation?.sharingActive && (
            <span
              className={`inline-flex items-center gap-1 font-medium ${
                isStale ? 'text-[#9A5806]' : 'text-[#14201B]'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>
                {isUrdu ? 'R = ڈرائیور' : 'R = Driver'} · {formatTimeAgo(driverLocation.updatedAt, isUrdu)}
                {driverLocation.accuracy > 0 ? ` (±${Math.round(driverLocation.accuracy)}m)` : ''}
                {isStale ? (isUrdu ? ' · سگنل پرانا' : ' · Stale') : isUrdu ? ' · لائیو' : ' · Live'}
              </span>
            </span>
          )}
          {passengerLocation?.sharingActive && (
            <span
              className={`inline-flex items-center gap-1 font-medium ${
                isPaxStale ? 'text-[#9A5806]' : 'text-[#1D4ED8]'
              }`}
            >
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
    </div>
  );
};
