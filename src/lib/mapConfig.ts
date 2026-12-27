export type MapLayerId = 'streets' | 'osm' | 'satellite';

export interface MapLayerConfig {
  id: MapLayerId;
  labelEn: string;
  labelUr: string;
  url: string;
  attribution: string;
  maxZoom: number;
  subdomains?: string;
}

export const MAP_TILE_LAYERS: Record<MapLayerId, MapLayerConfig> = {
  streets: {
    id: 'streets',
    labelEn: 'Streets',
    labelUr: 'سڑکیں',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, TomTom, Garmin, OpenStreetMap contributors',
    maxZoom: 19,
  },
  osm: {
    id: 'osm',
    labelEn: 'OSM',
    labelUr: 'OSM',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  satellite: {
    id: 'satellite',
    labelEn: 'Satellite',
    labelUr: 'سیٹلائٹ',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
    maxZoom: 18,
  },
};

export const CARTO_FALLBACK_TILE: Omit<MapLayerConfig, 'id' | 'labelEn' | 'labelUr'> = {
  url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
  attribution: '&copy; CARTO &copy; OpenStreetMap contributors',
  maxZoom: 19,
  subdomains: 'abcd',
};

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
