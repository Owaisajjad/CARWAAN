import { calculateDistanceKm } from './constants';
import { estimateDurationMinutes } from './fareEngine';

export interface GeoJsonLineString {
  type: 'LineString';
  coordinates: [number, number][];
}

export interface AlternativeRoute {
  distanceKm: number;
  durationMin: number;
  geometry: GeoJsonLineString;
}

export interface RoadDistanceResult {
  distanceKm: number;
  durationMin: number;
  source: 'osrm' | 'estimate';
  isEstimate: boolean;
  geometry: GeoJsonLineString | null;
  alternatives?: AlternativeRoute[];
  routeUnavailable?: boolean;
}

export interface FetchRoadDistanceOptions {
  retries?: number;
  skipCache?: boolean;
}

const clientCache = new Map<string, { value: RoadDistanceResult; expiresAt: number }>();
const CACHE_TTL_MS = 10 * 60_000;

function makeKey(lat1: number, lng1: number, lat2: number, lng2: number): string {
  return `${lat1.toFixed(4)},${lng1.toFixed(4)}->${lat2.toFixed(4)},${lng2.toFixed(4)}`;
}

/**
 * Safely converts GeoJSON LineString coordinates ([lng, lat]) into Leaflet LatLng tuples ([lat, lng]).
 */
export function geoJsonLineToLatLngs(geometry?: GeoJsonLineString | null): [number, number][] {
  if (!geometry || geometry.type !== 'LineString' || !Array.isArray(geometry.coordinates)) {
    return [];
  }
  const out: [number, number][] = [];
  for (const pt of geometry.coordinates) {
    if (
      Array.isArray(pt) &&
      pt.length >= 2 &&
      typeof pt[0] === 'number' &&
      typeof pt[1] === 'number' &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1]) &&
      pt[0] >= -180 &&
      pt[0] <= 180 &&
      pt[1] >= -90 &&
      pt[1] <= 90
    ) {
      out.push([pt[1], pt[0]]);
    }
  }
  return out;
}

function normalizeClientGeometry(raw: unknown): GeoJsonLineString | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as { type?: unknown; coordinates?: unknown };
  if (g.type !== 'LineString' || !Array.isArray(g.coordinates)) return null;
  const coords: [number, number][] = [];
  for (const pt of g.coordinates) {
    if (
      Array.isArray(pt) &&
      pt.length >= 2 &&
      typeof pt[0] === 'number' &&
      typeof pt[1] === 'number' &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1])
    ) {
      coords.push([pt[0], pt[1]]);
    }
  }
  if (coords.length < 2) return null;
  return { type: 'LineString', coordinates: coords };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

/**
 * Fetches actual road route geometry (GeoJSON), road distance & travel time from
 * /api/road-distance (OSRM proxy). Retries transient failures once and never caches
 * unavailable results so callers can cleanly retry.
 * When OSRM is unavailable, geometry is null and routeUnavailable/isEstimate are true
 * so maps never draw a fake straight line pretending to be a road route.
 */
export async function fetchRoadDistance(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
  options?: FetchRoadDistanceOptions,
): Promise<RoadDistanceResult> {
  if (
    !Number.isFinite(fromLat) ||
    !Number.isFinite(fromLng) ||
    !Number.isFinite(toLat) ||
    !Number.isFinite(toLng)
  ) {
    return {
      distanceKm: 0,
      durationMin: 0,
      source: 'estimate',
      isEstimate: true,
      geometry: null,
      routeUnavailable: true,
    };
  }

  // Same point guard
  if (Math.abs(fromLat - toLat) < 0.0002 && Math.abs(fromLng - toLng) < 0.0002) {
    return {
      distanceKm: 0.5,
      durationMin: 3,
      source: 'estimate',
      isEstimate: true,
      geometry: null,
      routeUnavailable: false,
    };
  }

  const key = makeKey(fromLat, fromLng, toLat, toLng);
  if (!options?.skipCache) {
    const cached = clientCache.get(key);
    if (cached && cached.expiresAt > Date.now() && cached.value.geometry) {
      return cached.value;
    }
  }

  const fallbackKm = calculateDistanceKm(fromLat, fromLng, toLat, toLng);
  const fallbackResult: RoadDistanceResult = {
    distanceKm: fallbackKm,
    durationMin: estimateDurationMinutes(fallbackKm),
    source: 'estimate',
    isEstimate: true,
    geometry: null,
    routeUnavailable: true,
  };

  const maxAttempts = Math.max(1, 1 + (options?.retries ?? 1));
  const params = new URLSearchParams({
    fromLat: String(fromLat),
    fromLng: String(fromLng),
    toLat: String(toLat),
    toLng: String(toLng),
    ...(options?.skipCache ? { nocache: '1' } : {}),
  });

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 9000);
      const res = await fetch(`/api/road-distance?${params.toString()}`, {
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as {
          source?: string;
          distanceKm?: number | null;
          durationMin?: number | null;
          geometry?: unknown;
          alternatives?: Array<{ distanceKm?: number; durationMin?: number; geometry?: unknown }>;
          isEstimate?: boolean;
        };
        const geometry = normalizeClientGeometry(data.geometry);
        if (
          data.source === 'osrm' &&
          geometry &&
          typeof data.distanceKm === 'number' &&
          Number.isFinite(data.distanceKm) &&
          data.distanceKm > 0
        ) {
          const alternatives: AlternativeRoute[] = [];
          if (Array.isArray(data.alternatives)) {
            for (const alt of data.alternatives.slice(0, 2)) {
              const altGeom = normalizeClientGeometry(alt?.geometry);
              if (
                altGeom &&
                typeof alt?.distanceKm === 'number' &&
                Number.isFinite(alt.distanceKm) &&
                alt.distanceKm > 0
              ) {
                alternatives.push({
                  distanceKm: Math.max(0.5, Math.round(alt.distanceKm * 10) / 10),
                  durationMin: estimateDurationMinutes(alt.distanceKm, alt.durationMin),
                  geometry: altGeom,
                });
              }
            }
          }
          const verified: RoadDistanceResult = {
            distanceKm: Math.max(0.5, Math.round(data.distanceKm * 10) / 10),
            durationMin: estimateDurationMinutes(data.distanceKm, data.durationMin),
            source: 'osrm',
            isEstimate: false,
            geometry,
            alternatives,
            routeUnavailable: false,
          };
          clientCache.set(key, { value: verified, expiresAt: Date.now() + CACHE_TTL_MS });
          return verified;
        }
      }
    } catch {
      // Transient network/timeout error: retry once if attempts remain
    }
    if (attempt + 1 < maxAttempts) {
      await delay(600);
    }
  }

  return fallbackResult;
}
