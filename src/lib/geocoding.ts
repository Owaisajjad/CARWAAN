import { PILOT_LANDMARKS } from './constants';
import { CARWAAN_LOCALITIES, LOCALITY_ZONES, type RolloutPhase } from './localities';

export interface PlaceSuggestion {
  id: string;
  label: string;
  subtitle?: string;
  lat: number;
  lng: number;
  source: 'landmark' | 'locality' | 'osm';
  phase?: RolloutPhase;
}

interface SearchablePlace {
  id: string;
  name: string;
  nameUr: string;
  searchText: string;
  subtitleEn: string;
  subtitleUr: string;
  lat: number;
  lng: number;
  source: 'landmark' | 'locality';
  phase: RolloutPhase;
}

const ALL_LOCAL_PLACES: SearchablePlace[] = [
  ...PILOT_LANDMARKS.map((lm) => ({
    id: `lm-${lm.id}`,
    name: lm.name,
    nameUr: lm.nameUr,
    searchText: `${lm.name} ${lm.nameUr} pilot stop nowshera`.toLowerCase(),
    subtitleEn: 'Key stop · Nowshera',
    subtitleUr: 'اہم اسٹاپ · نوشہرہ',
    lat: lm.lat,
    lng: lm.lng,
    source: 'landmark' as const,
    phase: 1 as RolloutPhase,
  })),
  ...CARWAAN_LOCALITIES.map((loc) => {
    const zoneMeta = LOCALITY_ZONES[loc.zone];
    return {
      id: loc.id,
      name: loc.name,
      nameUr: loc.nameUr,
      searchText: `${loc.name} ${loc.nameUr} ${zoneMeta.en} ${zoneMeta.ur} phase ${loc.phase}`.toLowerCase(),
      subtitleEn: `${zoneMeta.en} · Phase ${loc.phase}`,
      subtitleUr: `${zoneMeta.ur} · فیز ${loc.phase}`,
      lat: loc.lat,
      lng: loc.lng,
      source: 'locality' as const,
      phase: loc.phase,
    };
  }),
];

/**
 * Exact lookup against both key pilot stops and all 35 CARwaan coverage localities.
 */
export function findLocalPlaceByLabel(label: string): { lat: number; lng: number; name: string; nameUr: string } | null {
  const clean = label.trim().toLowerCase();
  if (!clean) return null;
  const hit = ALL_LOCAL_PLACES.find(
    (p) => p.name.toLowerCase() === clean || p.nameUr === label.trim(),
  );
  return hit ? { lat: hit.lat, lng: hit.lng, name: hit.name, nameUr: hit.nameUr } : null;
}

/**
 * Fuzzy prefix lookup used when pre-filling from the assistant draft.
 */
export function findLocalPlaceFuzzy(label: string): { lat: number; lng: number; name: string; nameUr: string } | null {
  const exact = findLocalPlaceByLabel(label);
  if (exact) return exact;
  const clean = label.trim().toLowerCase();
  if (clean.length < 3) return null;
  const hit = ALL_LOCAL_PLACES.find(
    (p) =>
      p.name.toLowerCase().includes(clean) ||
      clean.includes(p.name.toLowerCase()) ||
      p.nameUr.includes(label.trim()),
  );
  return hit ? { lat: hit.lat, lng: hit.lng, name: hit.name, nameUr: hit.nameUr } : null;
}

/**
 * Synchronous instant suggestions from the revised CARwaan locality list & pilot stops.
 * Supports multi-word matching (e.g. "labour 352", "armour p2", "hakim riaz").
 */
export function getLocalPlaceSuggestions(query: string, isUrdu = false): PlaceSuggestion[] {
  const raw = query.trim();
  const q = raw.toLowerCase();

  if (!q) {
    // Show Phase 1 & key pilot stops first, then all remaining coverage localities in order
    const ordered = [...ALL_LOCAL_PLACES].sort((a, b) => {
      if (a.source !== b.source && a.phase === 1 && b.phase === 1) {
        return a.source === 'landmark' ? -1 : 1;
      }
      return a.phase - b.phase;
    });
    return ordered.map((p) => ({
      id: p.id,
      label: isUrdu ? p.nameUr : p.name,
      subtitle: isUrdu ? p.subtitleUr : p.subtitleEn,
      lat: p.lat,
      lng: p.lng,
      source: p.source,
      phase: p.phase,
    }));
  }

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ place: SearchablePlace; score: number }> = [];

  for (const p of ALL_LOCAL_PLACES) {
    const nameLow = p.name.toLowerCase();
    const matchesAll = tokens.every((tok) => {
      if (p.searchText.includes(tok)) return true;
      // Handy shorthand: "p1"/"p2"/"p4" matches "phase 1"/"phase 2"/"phase 4"
      if (/^p\d$/.test(tok) && p.searchText.includes(`phase ${tok[1]}`)) return true;
      return false;
    });
    if (!matchesAll) continue;

    let score = 0;
    if (nameLow === q || p.nameUr === raw) score += 100;
    else if (nameLow.startsWith(q) || p.nameUr.startsWith(raw)) score += 60;
    else if (nameLow.includes(q) || p.nameUr.includes(raw)) score += 40;
    else if (nameLow.split(/[\s,–()-]+/).some((w) => w.startsWith(tokens[0]))) score += 25;
    else score += 10;

    // Slight priority boost for Phase 1 & core stops on ties
    score += (5 - p.phase) * 2;
    if (p.source === 'landmark') score += 1;

    scored.push({ place: p, score });
  }

  scored.sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name));

  return scored.slice(0, 15).map(({ place: p }) => ({
    id: p.id,
    label: isUrdu ? p.nameUr : p.name,
    subtitle: isUrdu ? p.subtitleUr : p.subtitleEn,
    lat: p.lat,
    lng: p.lng,
    source: p.source,
    phase: p.phase,
  }));
}

export async function searchPlacesNowshera(query: string, isUrdu = false): Promise<PlaceSuggestion[]> {
  const localMatches = getLocalPlaceSuggestions(query, isUrdu);
  const q = query.trim().toLowerCase();

  if (q.length < 2) {
    return localMatches;
  }

  try {
    // Scoped around Nowshera / Khyber Pakhtunkhwa with Pakistan country filter
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('q', q.includes('nowshera') ? query.trim() : `${query.trim()}, Nowshera`);
    url.searchParams.set('countrycodes', 'pk');
    url.searchParams.set('limit', '5');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('viewbox', '71.70,34.18,72.30,33.80');
    url.searchParams.set('bounded', '0');

    const res = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return localMatches;
    const data = (await res.json()) as Array<{
      place_id: number;
      display_name: string;
      name?: string;
      lat: string;
      lon: string;
    }>;

    const remoteMatches: PlaceSuggestion[] = [];
    for (const item of data) {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const parts = item.display_name.split(',').map((s) => s.trim()).filter(Boolean);
      const shortLabel = (item.name && item.name.trim()) || parts.slice(0, 2).join(', ');
      const subtitle = parts.slice(1, 4).join(', ');
      remoteMatches.push({
        id: `osm-${item.place_id}`,
        label: shortLabel.slice(0, 120),
        subtitle: subtitle ? subtitle.slice(0, 120) : undefined,
        lat,
        lng,
        source: 'osm',
      });
    }

    // Keep all matching local CARwaan localities first, then append unique OSM hits
    const combined = [...localMatches];
    for (const r of remoteMatches) {
      const dup = combined.some(
        (c) =>
          c.label.toLowerCase() === r.label.toLowerCase() ||
          (Math.abs(c.lat - r.lat) < 0.0005 && Math.abs(c.lng - r.lng) < 0.0005),
      );
      if (!dup) combined.push(r);
    }
    return combined.slice(0, 18);
  } catch {
    return localMatches;
  }
}

export async function reverseGeocodePoint(lat: number, lng: number, isUrdu = false): Promise<string> {
  // Check local landmarks and coverage localities first within 220m
  let best: { name: string; nameUr: string; dist: number } | null = null;
  for (const lm of ALL_LOCAL_PLACES) {
    const dist = Math.hypot((lm.lat - lat) * 111_000, (lm.lng - lng) * 92_000);
    if (!best || dist < best.dist) {
      best = { name: lm.name, nameUr: lm.nameUr, dist };
    }
  }
  if (best && best.dist <= 220) {
    return isUrdu ? best.nameUr : best.name;
  }

  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lng));
    url.searchParams.set('zoom', '17');
    const res = await fetch(url.toString(), { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const data = (await res.json()) as { name?: string; display_name?: string };
      const parts = (data.display_name || '').split(',').map((s) => s.trim()).filter(Boolean);
      const label = (data.name && data.name.trim()) || parts.slice(0, 2).join(', ');
      if (label) return label.slice(0, 120);
    }
  } catch {
    // Fallback below
  }

  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}
