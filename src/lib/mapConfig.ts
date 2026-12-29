import { useEffect, useState } from 'react';
import { setWorkerUrl, type StyleSpecification } from 'maplibre-gl';

export type MapLayerId = 'map' | 'streets' | 'satellite';

export const DEFAULT_MAP_LAYER_ID: MapLayerId = 'map';

export interface MapLayerConfig {
  id: MapLayerId;
  labelEn: string;
  labelUr: string;
  maxZoom: number;
  /** OpenFreeMap vector style URL (for vector layers) */
  vectorStyleUrl?: string;
  /** Raster fallback URL (used when WebGL is unavailable) */
  rasterLightUrl: string;
  rasterDarkUrl: string;
  rasterAttribution: string;
  rasterSubdomains?: string;
}

/**
 * OpenFreeMap vector styles:
 * - Free, no API key required, commercial use allowed.
 * - Powered by OpenMapTiles / Planetiler, rebuilt weekly from OpenStreetMap.
 * - TileJSON pointer uses Cache-Control: max-age=3600 so weekly builds roll out automatically.
 * - Versioned .pbf tiles are immutable and cached efficiently.
 */
export const OPENFREEMAP_STYLES = {
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
  bright: 'https://tiles.openfreemap.org/styles/bright',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;

export const ESRI_SATELLITE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

export const ESRI_SATELLITE_ATTRIBUTION =
  'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics';

export const OPENFREEMAP_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';

export const CARTO_POSITRON_URL =
  'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';
export const CARTO_VOYAGER_URL =
  'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
export const CARTO_DARK_MATTER_URL =
  'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
export const CARTO_ATTRIBUTION =
  '&copy; <a href="https://carto.com/attributions" target="_blank" rel="noreferrer">CARTO</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';

export const MAP_TILE_LAYERS: Record<MapLayerId, MapLayerConfig> = {
  map: {
    id: 'map',
    labelEn: 'Map',
    labelUr: 'نقشہ',
    maxZoom: 19,
    vectorStyleUrl: OPENFREEMAP_STYLES.liberty,
    rasterLightUrl: CARTO_VOYAGER_URL,
    rasterDarkUrl: CARTO_DARK_MATTER_URL,
    rasterAttribution: CARTO_ATTRIBUTION,
    rasterSubdomains: 'abcd',
  },
  streets: {
    id: 'streets',
    labelEn: 'Streets',
    labelUr: 'سڑکیں',
    maxZoom: 19,
    vectorStyleUrl: OPENFREEMAP_STYLES.bright,
    rasterLightUrl: CARTO_POSITRON_URL,
    rasterDarkUrl: CARTO_DARK_MATTER_URL,
    rasterAttribution: CARTO_ATTRIBUTION,
    rasterSubdomains: 'abcd',
  },
  satellite: {
    id: 'satellite',
    labelEn: 'Satellite',
    labelUr: 'سیٹلائٹ',
    maxZoom: 18,
    rasterLightUrl: ESRI_SATELLITE_URL,
    rasterDarkUrl: ESRI_SATELLITE_URL,
    rasterAttribution: ESRI_SATELLITE_ATTRIBUTION,
  },
};

export const CARTO_FALLBACK_TILE = {
  url: CARTO_VOYAGER_URL,
  darkUrl: CARTO_DARK_MATTER_URL,
  attribution: CARTO_ATTRIBUTION,
  maxZoom: 19,
  subdomains: 'abcd',
};

export const SATELLITE_MAPLIBRE_STYLE: StyleSpecification = {
  version: 8,
  name: 'CARwaan Satellite',
  sources: {
    esri_imagery: {
      type: 'raster',
      tiles: [ESRI_SATELLITE_URL],
      tileSize: 256,
      maxzoom: 18,
      attribution: ESRI_SATELLITE_ATTRIBUTION,
    },
  },
  layers: [
    {
      id: 'esri-imagery-layer',
      type: 'raster',
      source: 'esri_imagery',
      minzoom: 0,
      maxzoom: 22,
    },
  ],
};

// In-memory style cache (1-hour TTL aligned with OpenFreeMap TileJSON max-age=3600)
let cachedDarkStyle: { style: StyleSpecification; expiresAt: number } | null = null;
const STYLE_CACHE_TTL_MS = 60 * 60_000;

/**
 * Builds a high-readability CARwaan Forest-Dark vector style on top of OpenFreeMap's
 * dark style JSON:
 * - Lifts the near-black #0C0C0C background to #151D1A so blocks & parks remain distinct.
 * - Brightens minor/major roads and street/neighbourhood labels so nothing disappears in dark mode.
 * - Injects a POI label layer (hospitals, schools, universities, markets, transit) missing from base dark.
 */
export async function loadCarwaanDarkVectorStyle(): Promise<StyleSpecification | string> {
  if (cachedDarkStyle && cachedDarkStyle.expiresAt > Date.now()) {
    return cachedDarkStyle.style;
  }
  try {
    const res = await fetch(OPENFREEMAP_STYLES.dark, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return OPENFREEMAP_STYLES.dark;
    const raw = (await res.json()) as StyleSpecification;
    const layers = Array.isArray(raw.layers) ? [...raw.layers] : [];

    for (const layer of layers) {
      const id = layer.id;
      const paint = ((layer as { paint?: Record<string, unknown> }).paint ??= {});
      if (id === 'background') {
        paint['background-color'] = '#141D19';
      } else if (id === 'water') {
        paint['fill-color'] = '#102B33';
      } else if (id === 'waterway') {
        paint['line-color'] = '#1A4552';
      } else if (id === 'landuse_residential') {
        paint['fill-color'] = '#1B2621';
      } else if (id === 'landuse_park' || id === 'landcover_wood') {
        paint['fill-color'] = '#152C23';
      } else if (id === 'building') {
        paint['fill-color'] = '#222F29';
        paint['fill-outline-color'] = '#2C3D35';
      } else if (id === 'highway_path') {
        paint['line-color'] = '#31443C';
      } else if (id === 'highway_minor') {
        paint['line-color'] = '#364A42';
      } else if (id === 'highway_major_casing' || id === 'highway_motorway_casing') {
        paint['line-color'] = '#1C2823';
      } else if (id === 'highway_major_inner' || id === 'highway_major_subtle') {
        paint['line-color'] = '#4D6A5E';
      } else if (id === 'highway_motorway_inner' || id === 'highway_motorway_subtle') {
        paint['line-color'] = '#5E8575';
      } else if (id === 'boundary_state' || id === 'boundary_country_z5-' || id === 'boundary_country_z0-4') {
        paint['line-color'] = '#466155';
      } else if (id === 'highway_name_other' || id === 'highway_name_motorway') {
        paint['text-color'] = '#D5E3DC';
        paint['text-halo-color'] = 'rgba(15, 22, 19, 0.92)';
        paint['text-halo-width'] = 1.4;
      } else if (
        id === 'place_other' ||
        id === 'place_suburb' ||
        id === 'place_village' ||
        id === 'place_town'
      ) {
        paint['text-color'] = id === 'place_town' ? '#EFF6F2' : '#CBDCD4';
        paint['text-halo-color'] = 'rgba(12, 18, 15, 0.92)';
        paint['text-halo-width'] = 1.6;
      } else if (id === 'place_city' || id === 'place_city_large') {
        paint['text-color'] = '#FFFFFF';
        paint['text-halo-color'] = 'rgba(10, 16, 13, 0.95)';
        paint['text-halo-width'] = 1.8;
      }
    }

    // Add readable POI labels from OpenFreeMap's existing openmaptiles source (missing in base dark style)
    if (raw.sources && 'openmaptiles' in raw.sources && !layers.some((l) => l.id === 'carwaan-dark-poi')) {
      const poiLayer = {
        id: 'carwaan-dark-poi',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'poi',
        minzoom: 14,
        filter: [
          'in',
          ['get', 'class'],
          ['literal', ['hospital', 'school', 'college', 'university', 'bus', 'railway', 'shop', 'grocery', 'park', 'place_of_worship']],
        ],
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
          'text-max-width': 8,
          'text-optional': true,
        },
        paint: {
          'text-color': '#A8D8C3',
          'text-halo-color': 'rgba(14, 21, 18, 0.92)',
          'text-halo-width': 1.4,
        },
      } as StyleSpecification['layers'][number];
      layers.push(poiLayer);
    }

    const enhanced: StyleSpecification = {
      ...raw,
      name: 'CARwaan Forest Dark',
      layers,
    };
    cachedDarkStyle = { style: enhanced, expiresAt: Date.now() + STYLE_CACHE_TTL_MS };
    return enhanced;
  } catch {
    return OPENFREEMAP_STYLES.dark;
  }
}

let workerConfigured = false;
export function ensureMapLibreWorker(): void {
  if (workerConfigured || typeof window === 'undefined') return;
  workerConfigured = true;
  try {
    // Self-hosted MapLibre GL v6 module worker served at /maplibre/maplibre-gl-worker.js
    // (Vite bundling strips the relative worker URL derived from import.meta.url).
    setWorkerUrl(`${window.location.origin}/maplibre/maplibre-gl-worker.js`);
  } catch {
    // Fallback will engage automatically if worker initialization fails
  }
}

export async function resolveMapLibreStyle(
  layerId: MapLayerId,
  isDark: boolean,
): Promise<StyleSpecification | string> {
  if (layerId === 'satellite') return SATELLITE_MAPLIBRE_STYLE;
  if (isDark) return loadCarwaanDarkVectorStyle();
  return layerId === 'streets' ? OPENFREEMAP_STYLES.bright : OPENFREEMAP_STYLES.liberty;
}

export function isWebGLSupported(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl')),
    );
  } catch {
    return false;
  }
}

export function useIsDarkMode(): boolean {
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false,
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const sync = () => setIsDark(document.documentElement.classList.contains('dark'));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  return isDark;
}

export interface PakistanHub {
  id: string;
  nameEn: string;
  nameUr: string;
  lat: number;
  lng: number;
  zoom: number;
}

export const PAKISTAN_MAP_HUBS: PakistanHub[] = [
  { id: 'nowshera', nameEn: 'Nowshera', nameUr: 'نوشہرہ', lat: 34.0151, lng: 71.9747, zoom: 13 },
  { id: 'islamabad', nameEn: 'Islamabad / Rwp', nameUr: 'اسلام آباد / راولپنڈی', lat: 33.6844, lng: 73.0479, zoom: 12 },
  { id: 'lahore', nameEn: 'Lahore', nameUr: 'لاہور', lat: 31.5204, lng: 74.3587, zoom: 12 },
  { id: 'gujranwala', nameEn: 'Gujranwala', nameUr: 'گوجرانوالہ', lat: 32.1877, lng: 74.1945, zoom: 12 },
  { id: 'gujrat', nameEn: 'Gujrat', nameUr: 'گجرات', lat: 32.5731, lng: 74.075, zoom: 13 },
  { id: 'dinga', nameEn: 'Dinga', nameUr: 'ڈنگہ', lat: 32.6416, lng: 73.7204, zoom: 14 },
];

export function parseManualCoordinates(input: string): { lat: number; lng: number } | null {
  const cleaned = input.trim().replace(/[()]/g, '');
  const parts = cleaned.split(/[\s,;]+/).filter(Boolean);
  if (parts.length !== 2) return null;
  const lat = Number(parts[0]);
  const lng = Number(parts[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

export function isValidGpsCoord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}
