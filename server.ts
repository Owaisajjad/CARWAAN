import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '128kb' }));

// Simple per-IP sliding window rate limiter for AI chat endpoint
const aiHits = new Map<string, number[]>();
const AI_WINDOW_MS = 60_000;
const AI_MAX_PER_WINDOW = 25;

function allowAiRequest(ip: string): boolean {
  const now = Date.now();
  const timestamps = (aiHits.get(ip) ?? []).filter((t) => now - t < AI_WINDOW_MS);
  if (timestamps.length >= AI_MAX_PER_WINDOW) {
    aiHits.set(ip, timestamps);
    return false;
  }
  timestamps.push(now);
  aiHits.set(ip, timestamps);
  return true;
}

const geminiKey = process.env.GEMINI_API_KEY?.trim() || '';
const groqKey = process.env.GROQ_API_KEY?.trim() || '';
const groqModel = process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile';

const geminiClient = geminiKey
  ? new GoogleGenAI({
      apiKey: geminiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const ChatRequestSchema = z.object({
  message: z.string().trim().min(1).max(1000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(1000),
      }),
    )
    .max(12)
    .default([]),
  currentDraft: z
    .object({
      pickupLocation: z.string().max(200).optional(),
      destination: z.string().max(200).optional(),
      passengerCount: z.number().int().min(1).max(8).optional(),
      seatingGroup: z.enum(['women', 'men', 'family']).optional(),
      rideType: z.enum(['shared', 'private', 'scheduled']).optional(),
      scheduledTime: z.string().max(64).optional(),
      notes: z.string().max(500).optional(),
    })
    .optional(),
  language: z.enum(['en', 'ur']).default('en'),
  routes: z
    .array(
      z.object({
        routeName: z.string().max(140),
        pickupArea: z.string().max(120),
        destinationArea: z.string().max(120),
      }),
    )
    .max(15)
    .default([]),
});

interface ParsedAiPayload {
  reply: string;
  extracted: {
    pickupLocation?: string;
    destination?: string;
    passengerCount?: number;
    seatingGroup?: 'women' | 'men' | 'family';
    rideType?: 'shared' | 'private' | 'scheduled';
    scheduledTime?: string;
    notes?: string;
    language?: 'en' | 'ur';
    summary?: string;
  };
}

const SYSTEM_INSTRUCTION = `You are the friendly booking assistant for CARwaan, a local multi-vehicle ride-booking and dispatch service (bikes, cars, and rickshaws) in Nowshera, Khyber Pakhtunkhwa, Pakistan.
Pilot route: ASC Housing Society, Nowshera -> Shobra Chowk, Nowshera (and nearby Cantonment / Bazaar landmarks).

Languages:
- Fluently understand Urdu script, Roman Urdu (e.g. "Mujhe ASC se Shobra Chowk jana hai", "2 log hain", "khawateen", "abhi jana hai"), and English.
- Reply politely and naturally in the SAME language/style the user used. Keep replies concise (1 to 3 short sentences) and easy for ordinary local passengers to read.

Critical local seating rule:
- Men and women MUST NEVER be placed together in the same seating section.
- Allowed seatingGroup values: "women", "men", "family".
- Ask for seating group politely if passenger count/seating group is unclear.

Strict boundaries (NEVER violate):
- You must NOT approve bookings.
- You must NOT confirm rides.
- You must NOT assign drivers or promise driver availability.
- You must NOT invent fares or quote made-up rupee prices. Always explain that the dispatch admin approves the final fare before confirmation.
- Only gather and extract structured booking details so the passenger can submit a ride request form for admin approval.

Return ONLY valid JSON matching this structure:
{
  "reply": "polite message to the passenger",
  "extracted": {
    "pickupLocation": "optional string",
    "destination": "optional string",
    "passengerCount": 1,
    "seatingGroup": "women | men | family (omit if unknown)",
    "rideType": "shared | private | scheduled (omit if unknown)",
    "scheduledTime": "optional string e.g. Today 5:30 PM",
    "notes": "optional string",
    "language": "en or ur",
    "summary": "short 1-line summary of what was understood"
  }
}
Omit any field inside "extracted" that the user has not provided or confirmed yet.`;

function computeMissingFields(draft: ParsedAiPayload['extracted']): string[] {
  const missing: string[] = [];
  if (!draft.pickupLocation) missing.push('pickupLocation');
  if (!draft.destination) missing.push('destination');
  if (!draft.passengerCount) missing.push('passengerCount');
  if (!draft.seatingGroup) missing.push('seatingGroup');
  if (!draft.rideType) missing.push('rideType');
  return missing;
}

function sanitizeExtracted(raw: unknown): ParsedAiPayload['extracted'] {
  const safe: ParsedAiPayload['extracted'] = {};
  if (!raw || typeof raw !== 'object') return safe;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.pickupLocation === 'string' && obj.pickupLocation.trim()) {
    safe.pickupLocation = obj.pickupLocation.trim().slice(0, 200);
  }
  if (typeof obj.destination === 'string' && obj.destination.trim()) {
    safe.destination = obj.destination.trim().slice(0, 200);
  }
  if (typeof obj.passengerCount === 'number' && Number.isFinite(obj.passengerCount)) {
    const n = Math.round(obj.passengerCount);
    if (n >= 1 && n <= 8) safe.passengerCount = n;
  }
  if (obj.seatingGroup === 'women' || obj.seatingGroup === 'men' || obj.seatingGroup === 'family') {
    safe.seatingGroup = obj.seatingGroup;
  }
  if (obj.rideType === 'shared' || obj.rideType === 'private' || obj.rideType === 'scheduled') {
    safe.rideType = obj.rideType;
  }
  if (typeof obj.scheduledTime === 'string' && obj.scheduledTime.trim()) {
    safe.scheduledTime = obj.scheduledTime.trim().slice(0, 64);
  }
  if (typeof obj.notes === 'string' && obj.notes.trim()) {
    safe.notes = obj.notes.trim().slice(0, 500);
  }
  if (obj.language === 'en' || obj.language === 'ur') {
    safe.language = obj.language;
  }
  if (typeof obj.summary === 'string' && obj.summary.trim()) {
    safe.summary = obj.summary.trim().slice(0, 300);
  }
  return safe;
}

function deterministicFallback(
  message: string,
  currentDraft: ParsedAiPayload['extracted'],
  language: 'en' | 'ur',
): ParsedAiPayload {
  const lower = message.toLowerCase();
  const extracted: ParsedAiPayload['extracted'] = { ...currentDraft };

  if (lower.includes('asc') || message.includes('اے ایس سی')) {
    if (lower.includes('se ') || lower.includes('from asc') || message.includes('سے')) {
      extracted.pickupLocation = 'ASC Housing Society (Main Gate)';
    } else if (!extracted.pickupLocation) {
      extracted.pickupLocation = 'ASC Housing Society (Main Gate)';
    }
  }
  if (lower.includes('shobra') || message.includes('شوبرا')) {
    if (lower.includes('shobra se') || lower.includes('from shobra')) {
      extracted.pickupLocation = 'Shobra Chowk (G.T. Road)';
    } else {
      extracted.destination = 'Shobra Chowk (G.T. Road)';
    }
  }
  if (lower.includes('cantt') || message.includes('کینٹ')) {
    if (!extracted.destination) extracted.destination = 'Nowshera Cantt Station Road';
  }
  if (lower.includes('bus') || lower.includes('adda') || message.includes('ٹرمینل')) {
    if (!extracted.destination) extracted.destination = 'Nowshera Bus Terminal';
  }

  const countMatch = lower.match(/\b([1-6])\s*(log|afraad|person|people|passenger|seat|seats|banday|bande|خواتین|مرد|افراد)?\b/);
  if (countMatch) {
    extracted.passengerCount = Number(countMatch[1]);
  }
  if (lower.includes('family') || message.includes('فیملی')) {
    extracted.seatingGroup = 'family';
  } else if (
    lower.includes('woman') ||
    lower.includes('women') ||
    lower.includes('lady') ||
    lower.includes('ladies') ||
    lower.includes('khawateen') ||
    lower.includes('aurat') ||
    lower.includes('sister') ||
    message.includes('خواتین')
  ) {
    extracted.seatingGroup = 'women';
  } else if (
    lower.includes('men') ||
    lower.includes('man') ||
    lower.includes('mard') ||
    lower.includes('gents') ||
    lower.includes('bhai') ||
    message.includes('مرد')
  ) {
    extracted.seatingGroup = 'men';
  }

  if (lower.includes('private') || lower.includes('urgent') || lower.includes('akela') || lower.includes('full rickshaw') || lower.includes('full car') || lower.includes('full vehicle') || lower.includes('full van') || message.includes('پرائیویٹ')) {
    extracted.rideType = 'private';
  } else if (lower.includes('tomorrow') || lower.includes('kal') || lower.includes('schedule') || lower.includes('baad') || message.includes('کل')) {
    extracted.rideType = 'scheduled';
  } else if (lower.includes('shared') || lower.includes('seat') || lower.includes('abhi') || message.includes('ابھی')) {
    extracted.rideType = 'shared';
  }

  const missing = computeMissingFields(extracted);
  const isUrduText = /[\u0600-\u06FF]/.test(message) || language === 'ur';
  const hasRomanUrdu = /\b(mujhe|jana|hai|abhi|log|afraad|kitne|shukriya|salam|aap)\b/i.test(message);

  let reply: string;
  if (isUrduText) {
    reply =
      missing.length === 0
        ? 'آپ کی تمام معلومات محفوظ کر لی گئی ہیں۔ براہِ کرم نیچے موجود فارم سے درخواست جمع کروائیں تاکہ ایڈمن منظوری اور حتمی کرایہ طے کر سکیں۔'
        : 'میں نے آپ کا پیغام محفوظ کر لیا ہے۔ براہِ کرم پک اپ، منزل، مسافروں کی تعداد، سیٹنگ گروپ اور سواری کی قسم فارم میں مکمل کریں۔';
  } else if (hasRomanUrdu) {
    reply =
      missing.length === 0
        ? 'Shukriya! Aap ki maloomat form mein bhar di gayi hain. Ab request submit karein taake dispatch admin manzoori aur final kiraya tay kar sake.'
        : 'Aap ka paigham mehfooz kar liya gaya hai. AI service filhaal dastiyab nahi hai, barah-e-karam neechay form mein baaqi tafseel mukammal karein.';
  } else {
    reply =
      missing.length === 0
        ? 'Your details have been added to the booking form. Please review and submit so dispatch admin can approve and finalize the fare.'
        : 'Your message has been preserved. Please finish the remaining details in the manual booking form below — no request is lost.';
  }

  return { reply, extracted };
}

async function callGroq(promptContext: string): Promise<ParsedAiPayload | null> {
  if (!groqKey) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${groqKey}`,
      },
      body: JSON.stringify({
        model: groqModel,
        response_format: { type: 'json_object' },
        temperature: 0.3,
        max_tokens: 450,
        messages: [
          { role: 'system', content: SYSTEM_INSTRUCTION },
          { role: 'user', content: promptContext },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Groq HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) return null;
    const parsed = JSON.parse(text) as { reply?: string; extracted?: unknown };
    if (!parsed.reply || typeof parsed.reply !== 'string') return null;
    return {
      reply: parsed.reply.slice(0, 700),
      extracted: sanitizeExtracted(parsed.extracted),
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function callGemini(promptContext: string): Promise<ParsedAiPayload | null> {
  if (!geminiClient) return null;
  const interaction = await geminiClient.interactions.create({
    model: 'gemini-helium',
    input: promptContext,
    system_instruction: SYSTEM_INSTRUCTION,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          reply: { type: 'string' },
          extracted: {
            type: 'object',
            properties: {
              pickupLocation: { type: 'string' },
              destination: { type: 'string' },
              passengerCount: { type: 'integer' },
              seatingGroup: { type: 'string', enum: ['women', 'men', 'family'] },
              rideType: { type: 'string', enum: ['shared', 'private', 'scheduled'] },
              scheduledTime: { type: 'string' },
              notes: { type: 'string' },
              language: { type: 'string', enum: ['en', 'ur'] },
              summary: { type: 'string' },
            },
          },
        },
        required: ['reply', 'extracted'],
      },
    },
    generation_config: { thinking_level: 'low' },
  });
  const text = interaction.output_text?.trim();
  if (!text) return null;
  const parsed = JSON.parse(text) as { reply?: string; extracted?: unknown };
  if (!parsed.reply || typeof parsed.reply !== 'string') return null;
  return {
    reply: parsed.reply.slice(0, 700),
    extracted: sanitizeExtracted(parsed.extracted),
  };
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    ai: {
      groqConfigured: Boolean(groqKey),
      groqSearchEnabled: Boolean(groqKey),
      groqModel,
      groqLastErrorCategory: lastGroqErrorCategory,
      geminiConfigured: Boolean(geminiClient),
    },
    geocoding: {
      providers: ['photon', 'nominatim_bounded', 'nominatim_regional'],
      photonStatus: Date.now() < photonCooldownUntil ? 'cooldown' : 'ready',
      regionBias: 'Nowshera, Khyber Pakhtunkhwa, Pakistan',
    },
  });
});

app.post('/api/ai/chat', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!allowAiRequest(ip)) {
    res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    return;
  }

  const parsedInput = ChatRequestSchema.safeParse(req.body);
  if (!parsedInput.success) {
    res.status(400).json({ error: 'Invalid chat message payload.' });
    return;
  }

  const { message, history, currentDraft, language, routes } = parsedInput.data;
  const promptContext = JSON.stringify({
    activeRoutes: routes,
    preferredLanguage: language,
    currentBookingDraft: currentDraft ?? {},
    recentConversation: history.slice(-8),
    latestPassengerMessage: message,
  });

  // 1. Primary: Groq API
  if (groqKey) {
    try {
      const result = await callGroq(promptContext);
      if (result) {
        const merged = { ...(currentDraft ?? {}), ...result.extracted };
        res.json({
          reply: result.reply,
          provider: 'groq',
          extracted: merged,
          missingFields: computeMissingFields(merged),
        });
        return;
      }
    } catch (error) {
      console.error('Groq AI error (falling back):', error instanceof Error ? error.message : String(error));
    }
  }

  // 2. Fallback: Google Gemini API
  if (geminiClient) {
    try {
      const result = await callGemini(promptContext);
      if (result) {
        const merged = { ...(currentDraft ?? {}), ...result.extracted };
        res.json({
          reply: result.reply,
          provider: 'gemini',
          extracted: merged,
          missingFields: computeMissingFields(merged),
        });
        return;
      }
    } catch (error) {
      console.error('Gemini fallback error:', error instanceof Error ? error.message : String(error));
    }
  }

  // 3. Deterministic manual-form preservation fallback
  const fallback = deterministicFallback(message, currentDraft ?? {}, language);
  res.json({
    reply: fallback.reply,
    provider: 'fallback',
    extracted: fallback.extracted,
    missingFields: computeMissingFields(fallback.extracted),
    fallbackNotice:
      language === 'ur'
        ? 'AI اسسٹنٹ عارضی طور پر دستیاب نہیں ہے؛ آپ کی معلومات محفوظ کر لی گئی ہیں۔'
        : 'AI assistant is currently unavailable; your details have been saved for the manual booking form.',
  });
});

// Cached OSRM driving road-route proxy returning real road geometry, distance & duration
interface GeoJsonLineString {
  type: 'LineString';
  coordinates: [number, number][];
}

function normalizeGeometry(raw: unknown): GeoJsonLineString | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as { type?: unknown; coordinates?: unknown };
  if (g.type !== 'LineString' || !Array.isArray(g.coordinates)) return null;
  const valid: [number, number][] = [];
  for (const pt of g.coordinates) {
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
      valid.push([Math.round(pt[0] * 1e5) / 1e5, Math.round(pt[1] * 1e5) / 1e5]);
    }
  }
  if (valid.length < 2) return null;
  const MAX_POINTS = 1500;
  if (valid.length <= MAX_POINTS) {
    return { type: 'LineString', coordinates: valid };
  }
  const sampled: [number, number][] = [valid[0]];
  const step = (valid.length - 1) / (MAX_POINTS - 1);
  for (let i = 1; i < MAX_POINTS - 1; i += 1) {
    sampled.push(valid[Math.round(i * step)]);
  }
  sampled.push(valid[valid.length - 1]);
  return { type: 'LineString', coordinates: sampled };
}

const roadDistanceCache = new Map<
  string,
  { distanceKm: number; durationMin: number; geometry: GeoJsonLineString; expiresAt: number }
>();
const ROAD_CACHE_TTL_MS = 15 * 60_000;

const RoadQuerySchema = z.object({
  fromLat: z.coerce.number().min(-90).max(90),
  fromLng: z.coerce.number().min(-180).max(180),
  toLat: z.coerce.number().min(-90).max(90),
  toLng: z.coerce.number().min(-180).max(180),
  nocache: z.string().optional(),
});

app.get('/api/road-distance', async (req, res) => {
  const parsed = RoadQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid coordinates' });
    return;
  }
  const { fromLat, fromLng, toLat, toLng, nocache } = parsed.data;
  const skipCache = nocache === '1' || nocache === 'true';
  const cacheKey = `${fromLat.toFixed(4)},${fromLng.toFixed(4)}->${toLat.toFixed(4)},${toLng.toFixed(4)}`;
  const cached = !skipCache ? roadDistanceCache.get(cacheKey) : undefined;
  if (cached && cached.expiresAt > Date.now()) {
    res.json({
      source: 'osrm',
      distanceKm: cached.distanceKm,
      durationMin: cached.durationMin,
      geometry: cached.geometry,
      isEstimate: false,
    });
    return;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson&alternatives=true`;
    const upstream = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'CARwaan-Pakistan/1.1' },
    });
    clearTimeout(timer);
    if (!upstream.ok) {
      res.json({
        source: 'unavailable',
        distanceKm: null,
        durationMin: null,
        geometry: null,
        alternatives: [],
        isEstimate: true,
      });
      return;
    }
    const data = (await upstream.json()) as {
      code?: string;
      routes?: Array<{ distance?: number; duration?: number; geometry?: unknown }>;
    };
    const allRoutes = (data.routes ?? [])
      .map((r) => {
        const g = normalizeGeometry(r?.geometry);
        if (!g || typeof r.distance !== 'number' || !Number.isFinite(r.distance) || r.distance <= 0) {
          return null;
        }
        const distanceKm = Math.max(0.5, Math.round((r.distance / 1000) * 10) / 10);
        const durationMin =
          typeof r.duration === 'number' && Number.isFinite(r.duration)
            ? Math.max(2, Math.round(r.duration / 60))
            : Math.max(3, Math.round((distanceKm / 22) * 60 + 2));
        return { distanceKm, durationMin, geometry: g };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    const route = allRoutes[0];
    if (data.code === 'Ok' && route) {
      const alternatives = allRoutes.slice(1, 3);

      if (roadDistanceCache.size > 200) {
        const oldestKey = roadDistanceCache.keys().next().value;
        if (oldestKey) roadDistanceCache.delete(oldestKey);
      }
      roadDistanceCache.set(cacheKey, {
        distanceKm: route.distanceKm,
        durationMin: route.durationMin,
        geometry: route.geometry,
        expiresAt: Date.now() + ROAD_CACHE_TTL_MS,
      });

      res.json({
        source: 'osrm',
        distanceKm: route.distanceKm,
        durationMin: route.durationMin,
        geometry: route.geometry,
        alternatives,
        isEstimate: false,
      });
      return;
    }
  } catch {
    // Upstream unreachable/timeout: clearly signal unavailable/estimate mode
  }

  res.json({
    source: 'unavailable',
    distanceKm: null,
    durationMin: null,
    geometry: null,
    alternatives: [],
    isEstimate: true,
  });
});

// ─── AI-Powered Query Understanding (Groq) + Pluggable Geocoding Proxy ───────
const geocodeHits = new Map<string, number[]>();
const GEOCODE_WINDOW_MS = 60_000;
const GEOCODE_MAX_PER_WINDOW = 60;

const groqSearchHits = new Map<string, number[]>();
const GROQ_SEARCH_WINDOW_MS = 60_000;
const GROQ_SEARCH_MAX_PER_WINDOW = 30;

function allowGeocodeRequest(ip: string): boolean {
  const now = Date.now();
  const timestamps = (geocodeHits.get(ip) ?? []).filter((t) => now - t < GEOCODE_WINDOW_MS);
  if (timestamps.length >= GEOCODE_MAX_PER_WINDOW) {
    geocodeHits.set(ip, timestamps);
    return false;
  }
  timestamps.push(now);
  geocodeHits.set(ip, timestamps);
  return true;
}

function allowGroqSearchRequest(ip: string): boolean {
  const now = Date.now();
  const timestamps = (groqSearchHits.get(ip) ?? []).filter((t) => now - t < GROQ_SEARCH_WINDOW_MS);
  if (timestamps.length >= GROQ_SEARCH_MAX_PER_WINDOW) {
    groqSearchHits.set(ip, timestamps);
    return false;
  }
  timestamps.push(now);
  groqSearchHits.set(ip, timestamps);
  return true;
}

let lastGroqErrorCategory = 'none';
let photonCooldownUntil = 0;

interface SearchIntentResult {
  used: boolean;
  provider: 'groq' | 'local-rules' | 'none';
  status: 'ok' | 'unavailable' | 'rate_limited' | 'disabled';
  originalQuery: string;
  correctedQuery: string;
  locationType: string;
  localityContext: string;
  script: 'en' | 'ur' | 'roman_ur' | 'ps';
  searchTerms: string[];
  ambiguousHint: boolean;
  notes: string;
}

const intentCache = new Map<string, { data: SearchIntentResult; expiresAt: number }>();
const INTENT_CACHE_TTL_MS = 30 * 60_000;

const SEARCH_INTENT_SYSTEM_PROMPT = `You are a universal geographic query-understanding assistant for CARwaan, a ride-booking app in Nowshera, Khyber Pakhtunkhwa, Pakistan.

Your job is to interpret ANY passenger location query — colonies, housing societies, neighbourhoods, villages, chowks, roads, streets, markets, malls, shopping centres, schools, colleges, universities, hospitals, clinics, mosques, shops, businesses, and landmarks — in English, Urdu, Roman Urdu, or Pashto, including typos, abbreviations, incomplete names, and local nicknames.

Return clean text search alternatives for real geocoding engines (OpenStreetMap/Nominatim/Photon).

STRICT ACCURACY RULES:
1. NEVER invent, guess, or output latitude, longitude, or coordinates.
2. NEVER merge similarly named distinct places (e.g. "ASC Colony", "ASC Housing Society", and "A.C. Colony" are strictly separate).
3. ALWAYS preserve original local terms (like "Masjid", "Bazaar", "Chowk", "Mandi", "Killi") alongside English equivalents — never replace them destructively.
4. Expand common abbreviations (e.g. CMH, DHQ, APS, CSD, GT Rd, HS) into useful alternative search terms alongside the abbreviation itself.
5. Preserve the user's explicit city if they clearly ask for another Pakistani city; otherwise default localityContext to "Nowshera".
6. Keep searchTerms concise (1 to 4 items, each <= 80 chars).
7. Set ambiguousHint to true for generic queries (e.g. just "Chowk", "Colony", "Main Bazaar", "Mosque", "Hospital", "School", "College").

Return ONLY valid JSON:
{
  "correctedQuery": "string",
  "locationType": "city|town|suburb|neighbourhood|housing_society|colony|village|station|chowk|road|market|education|hospital|mosque|shop|landmark|other|unknown",
  "localityContext": "string",
  "script": "en|ur|roman_ur|ps",
  "searchTerms": ["string"],
  "ambiguousHint": false,
  "notes": "short optional clarification note (no coordinates)"
}`;

const GroqIntentOutputSchema = z.object({
  correctedQuery: z.string().trim().min(1).max(140),
  locationType: z.string().trim().max(40).default('unknown'),
  localityContext: z.string().trim().max(80).default('Nowshera'),
  script: z.enum(['en', 'ur', 'roman_ur', 'ps']).default('en'),
  searchTerms: z.array(z.string().trim().min(2).max(90)).min(1).max(4),
  ambiguousHint: z.boolean().default(false),
  notes: z.string().trim().max(180).default(''),
});

const OTHER_CITY_REGEX =
  /\b(peshawar|islamabad|rawalpindi|lahore|karachi|mardan|swabi|attock|multan|faisalabad|quetta|hyderabad|abbottabad|haripur|kohat|bannu|charsadda)\b/i;

function detectLocationCategory(text: string): string {
  const low = text.toLowerCase();
  if (/\bchowk\b|\bchok\b|\bshowk\b|\bchawk\b/.test(low)) return 'chowk';
  if (/\bhousing\s+society\b|\bchs\b/.test(low)) return 'housing_society';
  if (/\bcolony\b|\bcoloney\b|\bcalony\b/.test(low)) return 'colony';
  if (/\b(road|rd|street|st|highway|gt\s*rd|n-?5)\b/.test(low)) return 'road';
  if (/\b(school|college|university|academy|campus|aps|f\.?\s*g\.?\s*public|nmc)\b/.test(low)) return 'education';
  if (/\b(hospital|clinic|cmh|dhq|medical|dispensary|pharmacy|health)\b/.test(low)) return 'hospital';
  if (/\b(mosque|masjid|jamia|imambargah|jomat)\b/.test(low)) return 'mosque';
  if (/\b(bazaar|bazar|market|mandi|plaza|mall|mart|super\s*store|canteen|store|shop|csd)\b/.test(low)) return 'market';
  if (/\b(station|junction|terminal|adda|bus\s*stand)\b/.test(low)) return 'station';
  if (/\b(bank|park|hotel|restaurant|cafe|office|court|police|cantt|cantonment)\b/.test(low)) return 'landmark';
  return 'unknown';
}

function getCategoryFallbackTerms(locationType: string): string[] {
  switch (locationType) {
    case 'hospital': return ['hospital', 'clinic'];
    case 'education': return ['college', 'school'];
    case 'mosque': return ['masjid', 'mosque'];
    case 'market': return ['market', 'bazaar'];
    case 'chowk': return ['chowk'];
    case 'colony':
    case 'housing_society': return ['colony'];
    case 'station': return ['station'];
    default: return [];
  }
}

const ABBREVIATION_EXPANSIONS: Array<[RegExp, string]> = [
  [/\baps\b/gi, 'Army Public School'],
  [/\bcmh\b/gi, 'Combined Military Hospital'],
  [/\bdhq\b/gi, 'DHQ Hospital'],
  [/\bgt\s*rd\b|\bgt\s*road\b/gi, 'Grand Trunk Road'],
  [/\bhs\b/gi, 'Housing Society'],
  [/\bchs\b/gi, 'Cooperative Housing Society'],
  [/\bghs\b/gi, 'Govt High School'],
  [/\bgps\b/gi, 'Govt Primary School'],
  [/\bgdc\b/gi, 'Govt Degree College'],
];

function applyDeterministicSpellingFixes(raw: string): {
  corrected: string;
  changed: boolean;
  locationType: string;
  terms: string[];
  script: 'en' | 'ur' | 'roman_ur' | 'ps';
  ambiguousHint: boolean;
  localityContext: string;
} {
  const original = raw.trim();
  const hasArabicScript = /[\u0600-\u06FF]/.test(original);
  const hasPashtoChars = /[\u067C\u0685\u0689\u0693\u0696\u069A\u06AB\u06BC\u06CD\u06D0]/.test(original);
  let fixed = original;

  // Non-destructive Urdu & Pashto geographic script transliteration (keeps original terms too)
  if (hasArabicScript) {
    const scriptMap: Array<[string, string]> = [
      // Pashto / Urdu place vocabulary
      ['نوښار کینټ', 'Nowshera Cantt'],
      ['نوښار', 'Nowshera'],
      ['نوشہرہ کینٹ', 'Nowshera Cantt'],
      ['نوشہرہ سٹی', 'Nowshera City'],
      ['نوشہرہ', 'Nowshera'],
      ['شوبرا چوک', 'Shobra Chowk'],
      ['شمع چوک', 'Shama Chowk'],
      ['جامع مسجد', 'Jamia Masjid'],
      ['روغتون', 'Hospital'],
      ['ښوونځی', 'School'],
      ['پوهنتون', 'University'],
      ['جومات', 'Masjid'],
      ['مسجد', 'Masjid'],
      ['سړک', 'Road'],
      ['څوک', 'Chowk'],
      ['کلي', 'Village'],
      ['ریلوے اسٹیشن', 'Railway Station'],
      ['بس ٹرمینل', 'Bus Terminal'],
      ['مین بازار', 'Main Bazaar'],
      ['ہسپتال', 'Hospital'],
      ['اسکول', 'School'],
      ['کالج', 'College'],
      ['یونیورسٹی', 'University'],
      ['کالونی', 'Colony'],
      ['ہاؤسنگ سوسائٹی', 'Housing Society'],
      ['چوک', 'Chowk'],
      ['روڈ', 'Road'],
      ['بازار', 'Bazaar'],
      ['مارکیٹ', 'Market'],
      ['پارک', 'Park'],
      ['کینٹ', 'Cantt'],
      ['شہر', 'City'],
    ];
    for (const [src, en] of scriptMap) {
      if (fixed.includes(src)) {
        fixed = fixed.split(src).join(en);
      }
    }
  }

  // Spelling typo normalization (NEVER destructively converts "masjid" -> "mosque"!)
  const typoFixes: Array<[RegExp, string]> = [
    [/\bcoloney\b/gi, 'Colony'],
    [/\bcalony\b/gi, 'Colony'],
    [/\bcoloni\b/gi, 'Colony'],
    [/\bshowk\b/gi, 'Chowk'],
    [/\bshok\b/gi, 'Chowk'],
    [/\bchok\b/gi, 'Chowk'],
    [/\bchawk\b/gi, 'Chowk'],
    [/\bchouk\b/gi, 'Chowk'],
    [/\bmadeena\b/gi, 'Madina'],
    [/\bmadinah\b/gi, 'Madina'],
    [/\bnaushera\b/gi, 'Nowshera'],
    [/\bnoshera\b/gi, 'Nowshera'],
    [/\bkant\b/gi, 'Cantt'],
    [/\bchawni\b/gi, 'Cantt'],
    [/\bsocity\b/gi, 'Society'],
    [/\bhousng\b/gi, 'Housing'],
    [/\br[od]{1,2}d\b/gi, 'Road'],
    [/\bhakeemabad\b/gi, 'Hakim Abad'],
    [/\bhakeem\s*abad\b/gi, 'Hakim Abad'],
    [/\bakram\s*abaad\b/gi, 'Akramabad'],
    [/\baman\s*gar\b/gi, 'Aman Garh'],
    [/\bkhushal\b/gi, 'Khushhal'],
    [/\bsaib\b/gi, 'Sahib'],
    [/\badda\b/gi, 'Bus Terminal'],
    [/\bada\b/gi, 'Bus Terminal'],
    [/\bsadar\b/gi, 'Saddar'],
    [/\bmarkaz\b/gi, 'Market'],
    [/\bmasjeed\b/gi, 'Masjid'],
    [/\bmusjid\b/gi, 'Masjid'],
  ];
  for (const [pattern, replacement] of typoFixes) {
    fixed = fixed.replace(pattern, replacement);
  }
  fixed = fixed.replace(/\s{2,}/g, ' ').trim();

  const terms = new Set<string>();
  const addTerm = (t: string) => {
    const clean = t.replace(/\s{2,}/g, ' ').trim();
    if (clean.length >= 2) terms.add(clean);
  };

  // Preserve original query first if non-Arabic script, then corrected form
  if (!hasArabicScript) addTerm(original);
  addTerm(fixed);

  // Add non-destructive synonym variants
  if (/\bmasjid\b/i.test(fixed)) addTerm(fixed.replace(/\bmasjid\b/gi, 'Mosque'));
  if (/\bmosque\b/i.test(fixed)) addTerm(fixed.replace(/\bmosque\b/gi, 'Masjid'));
  if (/\bbazar\b/i.test(fixed)) addTerm(fixed.replace(/\bbazar\b/gi, 'Bazaar'));
  if (/\bbazaar\b/i.test(fixed)) addTerm(fixed.replace(/\bbazaar\b/gi, 'Bazar'));
  if (/\bsahib\b/i.test(fixed)) addTerm(fixed.replace(/\bsahib\b/gi, 'Saib'));
  if (/\bsaib\b/i.test(original)) addTerm(original);
  for (const [abbrRe, expanded] of ABBREVIATION_EXPANSIONS) {
    if (abbrRe.test(fixed)) {
      addTerm(fixed.replace(abbrRe, expanded));
      addTerm(expanded);
    }
  }

  // Strip "Nowshera" when querying bounded so POIs tagged under Cantt/Badrashi/Nowkhar match
  const withoutCity = fixed.replace(/\bnowshera\b/gi, '').replace(/\s{2,}/g, ' ').trim();
  if (withoutCity.length >= 2 && withoutCity.toLowerCase() !== fixed.toLowerCase()) {
    addTerm(withoutCity);
  }

  // Parent locality hint
  let localityContext = OTHER_CITY_REGEX.test(original) ? '' : 'Nowshera';
  const low = fixed.toLowerCase();
  if (/\brish?alpur\b/.test(low)) localityContext = 'Risalpur';
  else if (/\bakora\b/.test(low)) localityContext = 'Akora Khattak';
  else if (/\bpabbi\b/.test(low)) localityContext = 'Pabbi';
  else if (/\bcantt|cantonment\b/.test(low)) localityContext = 'Nowshera Cantt';
  else if (/\bhakim\s*abad\b/.test(low)) localityContext = 'Hakim Abad';
  else if (/\baman\s*garh\b/.test(low)) localityContext = 'Aman Garh';
  else if (/\bakramabad\b/.test(low)) localityContext = 'Akramabad';
  else if (/\bbadrashi\b/.test(low)) localityContext = 'Badrashi';

  const locationType = detectLocationCategory(fixed);
  const genericOnly =
    /^(chowk|colony|road|bazaar|bazar|market|main bazaar|mosque|masjid|jamia masjid|hospital|school|college|university|park|bank|station|society|cantt)(\s+nowshera)?$/i.test(
      low,
    );

  const romanHint =
    !hasArabicScript &&
    /\b(showk|chok|coloney|calony|saib|naushera|kant|chawni|bazar|masjid|adda|purani|nayi|gali|mohalla|killi|chaman)\b/i.test(
      original,
    );

  return {
    corrected: fixed || original,
    changed: (fixed || original).toLowerCase() !== original.toLowerCase(),
    locationType,
    terms: Array.from(terms).slice(0, 5),
    script: hasPashtoChars ? 'ps' : hasArabicScript ? 'ur' : romanHint ? 'roman_ur' : 'en',
    ambiguousHint: genericOnly,
    localityContext,
  };
}

async function understandLocationQueryWithGroq(
  rawQuery: string,
  lang: 'en' | 'ur',
  ip: string,
): Promise<SearchIntentResult> {
  const cleanQuery = rawQuery.trim().slice(0, 160);
  const localRules = applyDeterministicSpellingFixes(cleanQuery);
  const cacheKey = `${lang}|${cleanQuery.toLowerCase()}`;

  const cached = intentCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const buildLocalFallback = (status: SearchIntentResult['status']): SearchIntentResult => ({
    used: localRules.changed,
    provider: localRules.changed ? 'local-rules' : 'none',
    status,
    originalQuery: cleanQuery,
    correctedQuery: localRules.corrected,
    locationType: localRules.locationType,
    localityContext: localRules.localityContext,
    script: localRules.script,
    searchTerms: localRules.terms.length > 0 ? localRules.terms : [cleanQuery],
    ambiguousHint: localRules.ambiguousHint,
    notes: '',
  });

  if (!groqKey) {
    return buildLocalFallback('disabled');
  }

  if (!allowGroqSearchRequest(ip)) {
    return buildLocalFallback('rate_limited');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  const candidateModels = Array.from(
    new Set([groqModel, 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'].filter(Boolean)),
  );
  try {
    let rawContent = '';
    let lastStatus = 0;
    for (const modelName of candidateModels) {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqKey}`,
        },
        body: JSON.stringify({
          model: modelName,
          response_format: { type: 'json_object' },
          temperature: 0.1,
          max_tokens: 260,
          messages: [
            { role: 'system', content: SEARCH_INTENT_SYSTEM_PROMPT },
            {
              role: 'user',
              content: JSON.stringify({
                query: cleanQuery,
                uiLanguage: lang,
                defaultRegion: 'Nowshera, Khyber Pakhtunkhwa, Pakistan',
              }),
            },
          ],
        }),
        signal: controller.signal,
      });
      lastStatus = res.status;
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: { message?: { content?: string } }[];
        };
        rawContent = data.choices?.[0]?.message?.content?.trim() || '';
        if (rawContent) break;
      }
      if (res.status !== 400 && res.status !== 404) {
        break;
      }
    }
    if (!rawContent) {
      throw new Error(lastStatus ? `http_${lastStatus}` : 'empty_response');
    }

    const json = JSON.parse(rawContent) as Record<string, unknown>;
    // Explicitly strip any coordinate fields if an LLM ever emits them
    delete json.lat;
    delete json.lng;
    delete json.lon;
    delete json.latitude;
    delete json.longitude;
    delete json.coordinates;

    const validated = GroqIntentOutputSchema.safeParse(json);
    if (!validated.success) throw new Error('invalid_schema');

    const outTerms = new Set<string>();
    const corrected = validated.data.correctedQuery.slice(0, 140);
    const hasExplicitOtherCity = OTHER_CITY_REGEX.test(cleanQuery) || OTHER_CITY_REGEX.test(corrected);

    for (const term of validated.data.searchTerms) {
      const cleanTerm = term.trim().slice(0, 90);
      if (cleanTerm.length >= 2) outTerms.add(cleanTerm);
    }
    if (corrected.length >= 2) {
      outTerms.add(corrected);
      if (!hasExplicitOtherCity && !/\bnowshera\b/i.test(corrected)) {
        outTerms.add(`${corrected} Nowshera`);
      }
    }
    // Always include OSM alternate spellings when Kaka Sahib/Saib appears
    if (/kaka\s+sahib/i.test(corrected)) {
      outTerms.add(corrected.replace(/kaka\s+sahib/gi, 'Kaka Saib'));
    }

    const intent: SearchIntentResult = {
      used: true,
      provider: 'groq',
      status: 'ok',
      originalQuery: cleanQuery,
      correctedQuery: corrected,
      locationType: validated.data.locationType || localRules.locationType,
      localityContext: validated.data.localityContext || (hasExplicitOtherCity ? '' : 'Nowshera'),
      script: validated.data.script,
      searchTerms: Array.from(outTerms).slice(0, 3),
      ambiguousHint: validated.data.ambiguousHint || localRules.ambiguousHint,
      notes: validated.data.notes.replace(/[-+]?\d{1,3}\.\d{3,}/g, '').trim(),
    };

    if (intentCache.size > 400) {
      const oldest = intentCache.keys().next().value;
      if (oldest) intentCache.delete(oldest);
    }
    intentCache.set(cacheKey, { data: intent, expiresAt: Date.now() + INTENT_CACHE_TTL_MS });
    lastGroqErrorCategory = 'none';
    return intent;
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'error';
    if (/abort/i.test(rawMsg)) lastGroqErrorCategory = 'timeout';
    else if (/^http_\d+$/i.test(rawMsg)) lastGroqErrorCategory = rawMsg.toLowerCase();
    else if (/invalid_schema/i.test(rawMsg)) lastGroqErrorCategory = 'schema';
    else lastGroqErrorCategory = 'network';
    console.error('Groq search intent fallback:', lastGroqErrorCategory);
    return buildLocalFallback('unavailable');
  } finally {
    clearTimeout(timer);
  }
}

interface GeocodeCandidate {
  id: string;
  label: string;
  subtitle: string;
  fullAddress: string;
  city: string;
  tehsil: string;
  district: string;
  state: string;
  country: string;
  category: string;
  locationType: string;
  lat: number;
  lng: number;
  source: 'photon' | 'nominatim';
  distanceFromNowsheraKm?: number;
  uncertain?: boolean;
  fallbackStage?: string;
}

// Pluggable geocoding provider interface so additional providers can be added later cleanly
interface GeocodingProvider {
  name: 'photon' | 'nominatim';
  search(query: string, ctx: { lang: 'en' | 'ur'; biasLat: number; biasLng: number }): Promise<GeocodeCandidate[]>;
}

const geocodeCache = new Map<
  string,
  {
    results: GeocodeCandidate[];
    providersUsed: string[];
    searchStagesUsed: string[];
    fallbackStage: string;
    ai: SearchIntentResult;
    ambiguous: boolean;
    expiresAt: number;
  }
>();
const reverseCache = new Map<
  string,
  { label: string; subtitle: string; source: string; lat: number; lng: number; expiresAt: number }
>();
const GEOCODE_CACHE_TTL_MS = 10 * 60_000;
const NOWSHERA_REF = { lat: 34.001, lng: 71.984 };
const GEOCODE_UA = 'CARwaan-Pakistan/1.2 (local ride-booking app; Nowshera)';
// OSM erroneously tags node 3248777068 (at ASC Colony, 33.97533, 71.98299) as "A C colony".
// Exclude that mis-tagged label and Paradise City Nowshera server-side as well.
const MISTAGGED_AC_COLONY_ANCHOR = { lat: 33.97533, lng: 71.98299 };

function roughDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isBlockedGeoResult(label: string, lat: number, lng: number): boolean {
  const clean = label.trim().toLowerCase();
  if (/paradise\s*city/i.test(clean)) return true;
  if (/^a\.?\s*c\.?\s*colony\b/i.test(clean)) {
    const distKm = roughDistanceKm(lat, lng, MISTAGGED_AC_COLONY_ANCHOR.lat, MISTAGGED_AC_COLONY_ANCHOR.lng);
    if (distKm < 0.65) return true;
  }
  return false;
}

function buildSubtitle(parts: Array<string | undefined | null>, excludeLabel: string): string {
  const seen = new Set<string>([excludeLabel.trim().toLowerCase()]);
  const out: string[] = [];
  for (const raw of parts) {
    const clean = (raw || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out.slice(0, 4).join(', ').slice(0, 140);
}

const GeocodeQuerySchema = z.object({
  q: z.string().trim().min(2).max(160),
  lang: z.enum(['en', 'ur']).default('en'),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  ai: z.enum(['0', '1']).default('1'),
});

const SearchIntentRequestSchema = z.object({
  query: z.string().trim().min(2).max(160),
  lang: z.enum(['en', 'ur']).default('en'),
});

app.post('/api/search-intent', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!allowGeocodeRequest(ip)) {
    res.status(429).json({ error: 'Too many search requests. Please pause briefly.' });
    return;
  }
  const parsed = SearchIntentRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid search query.' });
    return;
  }
  const intent = await understandLocationQueryWithGroq(parsed.data.query, parsed.data.lang, ip);
  res.json(intent);
});

function normalizeLocationType(rawValue: string, label: string): string {
  const v = (rawValue || '').toLowerCase();
  const l = (label || '').toLowerCase();
  if (/\bchowk\b/.test(l) || v === 'junction') return 'chowk';
  if (/\bhousing\s+society\b/.test(l)) return 'housing_society';
  if (/\bcolony\b/.test(l)) return 'colony';
  if (['hospital', 'clinic', 'doctors', 'pharmacy', 'healthcare'].includes(v) || /\b(hospital|clinic|cmh|dhq|medical)\b/.test(l)) {
    return 'hospital';
  }
  if (['school', 'college', 'university', 'kindergarten', 'library'].includes(v) || /\b(school|college|university|academy|campus)\b/.test(l)) {
    return 'education';
  }
  if (v === 'place_of_worship' || /\b(masjid|mosque|jamia|imambargah)\b/.test(l)) return 'mosque';
  if (['marketplace', 'mall', 'supermarket', 'department_store'].includes(v) || /\b(bazaar|bazar|market|mandi|mall|plaza|mart)\b/.test(l)) {
    return 'market';
  }
  if (['shop', 'convenience', 'clothes', 'bakery', 'pharmacy', 'electronics', 'hardware', 'bank', 'restaurant', 'cafe', 'fast_food'].includes(v)) {
    return 'shop';
  }
  if (['primary', 'secondary', 'tertiary', 'residential', 'trunk', 'unclassified', 'road', 'living_street'].includes(v) || /\b(road|rd|street)\b/.test(l)) {
    return 'road';
  }
  if (['station', 'halt', 'bus_station'].includes(v) || /\b(station|terminal|junction)\b/.test(l)) return 'station';
  if (['city', 'town', 'village', 'suburb', 'neighbourhood', 'quarter'].includes(v)) return v;
  if (['park', 'fuel', 'courthouse', 'police', 'post_office', 'community_centre', 'attraction'].includes(v)) return 'landmark';
  return v && v !== 'yes' ? v : 'landmark';
}

async function fetchPhotonResults(
  q: string,
  biasLat: number,
  biasLng: number,
  bounded = true,
): Promise<GeocodeCandidate[]> {
  if (Date.now() < photonCooldownUntil) {
    throw new Error('photon_cooldown');
  }
  const url = new URL('https://photon.komoot.io/api/');
  url.searchParams.set('q', q);
  url.searchParams.set('limit', '10');
  url.searchParams.set('lat', String(biasLat));
  url.searchParams.set('lon', String(biasLng));
  if (bounded) {
    url.searchParams.set('bbox', '71.75,33.85,72.25,34.18');
  }
  url.searchParams.set('lang', 'en');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3800);
  try {
    const upstream = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': GEOCODE_UA },
    });
    if (!upstream.ok) {
      if (upstream.status >= 500 || upstream.status === 429) {
        photonCooldownUntil = Date.now() + 60_000;
      }
      throw new Error(`photon_http_${upstream.status}`);
    }
    const data = (await upstream.json()) as {
      features?: Array<{
        geometry?: { coordinates?: [number, number] };
        properties?: {
          osm_id?: number | string;
          osm_type?: string;
          name?: string;
          street?: string;
          district?: string;
          locality?: string;
          city?: string;
          county?: string;
          state?: string;
          country?: string;
          countrycode?: string;
          osm_value?: string;
          osm_key?: string;
        };
      }>;
    };
    const out: GeocodeCandidate[] = [];
    for (const f of data.features ?? []) {
      const coords = f.geometry?.coordinates;
      const p = f.properties;
      if (!coords || !p) continue;
      // Focus on Pakistan results (allow missing countrycode just in case)
      if (p.countrycode && p.countrycode.toUpperCase() !== 'PK') continue;
      const lng = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;
      const label = (p.name || p.street || p.locality || p.district || p.city || '').trim();
      if (!label) continue;
      const city = (p.city || p.locality || '').trim();
      const tehsil = (p.district || '').trim();
      const district = (p.county || '').trim();
      const state = (p.state || '').trim();
      const country = (p.country || 'Pakistan').trim();
      const subtitle = buildSubtitle(
        [p.street && p.street !== label ? p.street : '', p.district, p.city, p.county, p.state],
        label,
      );
      const fullAddress = buildSubtitle(
        [label, p.street, p.locality, p.district, p.city, p.county, p.state, country],
        '',
      );
      const rawCat = (p.osm_value || p.osm_key || '').trim();
      out.push({
        id: `photon-${p.osm_type || 'x'}-${p.osm_id || `${lat.toFixed(5)}_${lng.toFixed(5)}`}`,
        label: label.slice(0, 120),
        subtitle,
        fullAddress,
        city,
        tehsil,
        district,
        state,
        country,
        category: rawCat,
        locationType: normalizeLocationType(rawCat, label),
        lat,
        lng,
        source: 'photon',
        distanceFromNowsheraKm: Math.round(roughDistanceKm(lat, lng, NOWSHERA_REF.lat, NOWSHERA_REF.lng) * 10) / 10,
      });
    }
    return out;
  } catch (err) {
    photonCooldownUntil = Date.now() + 60_000;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchNominatimResults(
  q: string,
  lang: 'en' | 'ur',
  bounded = true,
): Promise<GeocodeCandidate[]> {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('q', q);
  url.searchParams.set('countrycodes', 'pk');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('limit', '10');
  url.searchParams.set('accept-language', lang === 'ur' ? 'ur,en' : 'en');
  url.searchParams.set('viewbox', bounded ? '71.82,34.14,72.18,33.86' : '71.70,34.18,72.30,33.80');
  url.searchParams.set('bounded', bounded ? '1' : '0');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const upstream = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': GEOCODE_UA },
    });
    if (!upstream.ok) return [];
    const data = (await upstream.json()) as Array<{
      place_id: number;
      name?: string;
      display_name?: string;
      lat: string;
      lon: string;
      type?: string;
      class?: string;
      address?: Record<string, string | undefined>;
    }>;
    const out: GeocodeCandidate[] = [];
    for (const item of data) {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;
      const addr = item.address || {};
      const parts = (item.display_name || '').split(',').map((s) => s.trim()).filter(Boolean);
      const label = (
        item.name ||
        addr.neighbourhood ||
        addr.suburb ||
        addr.quarter ||
        addr.village ||
        addr.town ||
        addr.road ||
        parts[0] ||
        ''
      ).trim();
      if (!label) continue;
      const city = (addr.city || addr.town || addr.village || addr.municipality || '').trim();
      const tehsil = (addr.county || addr.subdistrict || addr.city_district || '').trim();
      const district = (addr.state_district || addr.district || addr.county || '').trim();
      const state = (addr.state || '').trim();
      const subtitle = buildSubtitle(
        [
          addr.suburb,
          addr.neighbourhood,
          addr.road && addr.road !== label ? addr.road : '',
          city,
          tehsil,
          district,
          state,
        ],
        label,
      );
      const rawCat = (item.type || item.class || '').trim();
      out.push({
        id: `nominatim-${item.place_id}`,
        label: label.slice(0, 120),
        subtitle,
        fullAddress: (item.display_name || subtitle).slice(0, 220),
        city,
        tehsil,
        district,
        state,
        country: (addr.country || 'Pakistan').trim(),
        category: rawCat,
        locationType: normalizeLocationType(rawCat, label),
        lat,
        lng,
        source: 'nominatim',
        distanceFromNowsheraKm: Math.round(roughDistanceKm(lat, lng, NOWSHERA_REF.lat, NOWSHERA_REF.lng) * 10) / 10,
      });
    }
    return out;
  } finally {
    clearTimeout(timer);
  }
}

const GEOCODING_PROVIDERS: GeocodingProvider[] = [
  {
    name: 'photon',
    search: (query, ctx) => fetchPhotonResults(query, ctx.biasLat, ctx.biasLng),
  },
  {
    name: 'nominatim',
    search: (query, ctx) => fetchNominatimResults(query, ctx.lang),
  },
];

const STOP_WORDS = new Set(['nowshera', 'pakistan', 'kpk', 'khyber', 'pakhtunkhwa', 'district', 'tehsil', 'the', 'of', 'in', 'near', 'and']);

function tokenizeForMatch(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

const GENERIC_PLACE_WORDS = new Set([
  'colony', 'housing', 'society', 'chowk', 'road', 'rd', 'street', 'st', 'bazaar', 'market',
  'area', 'town', 'city', 'village', 'mohalla', 'block', 'phase', 'sector', 'park', 'station',
  'junction', 'terminal', 'cantt', 'cantonment', 'mosque', 'masjid', 'hospital', 'school',
  'college', 'main', 'new', 'old', 'upper', 'lower', 'gate', 'center', 'centre',
]);

function tokenOverlapScore(
  candidate: GeocodeCandidate,
  queries: string[],
): { bestRatio: number; exactHit: boolean; prefixHit: boolean; includesHit: boolean; distinctiveMatched: boolean } {
  const lbl = candidate.label.toLowerCase();
  const hay = `${candidate.label} ${candidate.subtitle} ${candidate.city}`.toLowerCase();
  let bestRatio = 0;
  let exactHit = false;
  let prefixHit = false;
  let includesHit = false;
  let distinctiveMatched = false;

  for (const rawQ of queries) {
    const qClean = rawQ
      .toLowerCase()
      .replace(/\bnowshera\b/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (!qClean) continue;
    if (lbl === qClean) {
      exactHit = true;
      distinctiveMatched = true;
    } else if (lbl.startsWith(qClean)) {
      prefixHit = true;
      distinctiveMatched = true;
    } else if (lbl.includes(qClean)) {
      includesHit = true;
      distinctiveMatched = true;
    }

    const qTokens = tokenizeForMatch(rawQ);
    if (qTokens.length === 0) continue;
    const distinctiveTokens = qTokens.filter((t) => !GENERIC_PLACE_WORDS.has(t));
    let matched = 0;
    let distHits = 0;
    for (const tok of qTokens) {
      const hit =
        hay.includes(tok) ||
        (tok === 'sahib' && hay.includes('saib')) ||
        (tok === 'saib' && hay.includes('sahib'));
      if (hit) {
        matched += 1;
        if (distinctiveTokens.includes(tok)) distHits += 1;
      }
    }
    if (distinctiveTokens.length === 0 ? matched > 0 : distHits > 0) {
      distinctiveMatched = true;
    }
    bestRatio = Math.max(bestRatio, matched / qTokens.length);
  }
  return { bestRatio, exactHit, prefixHit, includesHit, distinctiveMatched };
}

app.get('/api/geocode', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!allowGeocodeRequest(ip)) {
    res.status(429).json({
      error: 'Too many search requests. Please pause briefly.',
      results: [],
      providersUsed: [],
      partialFailure: true,
    });
    return;
  }
  const parsed = GeocodeQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid search query', results: [], providersUsed: [] });
    return;
  }
  const { q, lang, ai: aiFlag } = parsed.data;
  const biasLat = parsed.data.lat ?? NOWSHERA_REF.lat;
  const biasLng = parsed.data.lng ?? NOWSHERA_REF.lng;
  const useAi = aiFlag === '1';
  const cacheKey = `${lang}|${useAi ? 'ai' : 'noai'}|${q.toLowerCase()}|${biasLat.toFixed(2)},${biasLng.toFixed(2)}`;
  const cached = geocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.json({
      results: cached.results,
      providersUsed: cached.providersUsed,
      searchStagesUsed: cached.searchStagesUsed,
      fallbackStage: cached.fallbackStage,
      ai: cached.ai,
      ambiguous: cached.ambiguous,
      partialFailure: false,
      cached: true,
    });
    return;
  }

  // Step 1: Groq AI query understanding (strictly text intent — NEVER coordinates)
  const aiIntent: SearchIntentResult = useAi
    ? await understandLocationQueryWithGroq(q, lang, ip)
    : {
        used: false,
        provider: 'none',
        status: 'disabled',
        originalQuery: q,
        correctedQuery: q,
        locationType: 'unknown',
        localityContext: OTHER_CITY_REGEX.test(q) ? '' : 'Nowshera',
        script: /[\u0600-\u06FF]/.test(q) ? 'ur' : 'en',
        searchTerms: [OTHER_CITY_REGEX.test(q) ? q : `${q} Nowshera`, q],
        ambiguousHint: false,
        notes: '',
      };

  const explicitOtherCity = OTHER_CITY_REGEX.test(q) || OTHER_CITY_REGEX.test(aiIntent.correctedQuery);
  const stripCity = (s: string) => s.replace(/\bnowshera\b/gi, '').replace(/\s{2,}/g, ' ').trim();
  const isArabic = /[\u0600-\u06FF]/.test(q);

  // Build ordered unique search terms WITHOUT destructively forcing "Nowshera" suffix
  const primaryTerms = Array.from(
    new Set(
      [
        ...(isArabic ? [] : [q]),
        aiIntent.correctedQuery,
        ...aiIntent.searchTerms,
        ...(isArabic ? [] : [stripCity(q)]),
        stripCity(aiIntent.correctedQuery),
        ...(isArabic ? [q] : []),
      ]
        .map((s) => s.trim())
        .filter((s) => s.length >= 2),
    ),
  ).slice(0, 5);

  const matchQueries = Array.from(
    new Set([q, aiIntent.correctedQuery, ...aiIntent.searchTerms, ...primaryTerms].filter((s) => s.trim().length >= 2)),
  );

  // Step 2: Universal multi-provider + multi-stage fallback search
  const providersUsed = new Set<string>();
  const searchStagesUsed: string[] = [];
  const collected: GeocodeCandidate[] = [];
  let anyUpstreamError = false;
  let allProvidersFailed = true;
  let fallbackStage: 'exact' | 'alternative_spelling' | 'core_term' | 'broader_category' | 'parent_locality' | 'none' = 'none';

  const runBoundedPair = async (term: string, bounded: boolean): Promise<GeocodeCandidate[]> => {
    const out: GeocodeCandidate[] = [];
    // Nominatim bounded=1 is reliable and fast for local Nowshera POIs, schools, hospitals, mosques, chowks
    try {
      const hits = await fetchNominatimResults(term, lang, bounded);
      providersUsed.add('nominatim');
      allProvidersFailed = false;
      out.push(...hits);
    } catch {
      anyUpstreamError = true;
    }
    // Photon bbox runs when healthy (automatically skips for 60s on proxy 502/timeout)
    if (Date.now() >= photonCooldownUntil && out.length < 3) {
      try {
        const hits = await fetchPhotonResults(term, biasLat, biasLng, bounded);
        providersUsed.add('photon');
        allProvidersFailed = false;
        out.push(...hits);
      } catch {
        anyUpstreamError = true;
      }
    }
    return out;
  };

  const filterAndRank = (
    items: GeocodeCandidate[],
    queriesForMatch: string[],
    stage: 'exact' | 'alternative_spelling' | 'core_term' | 'broader_category' | 'parent_locality',
    uncertain: boolean,
  ): Array<{ item: GeocodeCandidate; score: number }> => {
    const out: Array<{ item: GeocodeCandidate; score: number }> = [];
    const seenLocal: GeocodeCandidate[] = [];
    const qLower = `${q} ${aiIntent.correctedQuery}`.toLowerCase();
    const wantsHousingSociety = /\bhousing\s+society\b/.test(qLower);
    const wantsAcColony = /\ba\.?\s*c\.?\s*colony\b/.test(qLower);
    const wantsAscColony = /\basc\s+colony\b/.test(qLower) && !wantsHousingSociety;
    for (const rawItem of items) {
      if (isBlockedGeoResult(rawItem.label, rawItem.lat, rawItem.lng)) continue;
      const lblLow = rawItem.label.toLowerCase();
      // Never conflate distinct Nowshera localities during broad/core-term fallbacks
      if (wantsHousingSociety && (/\basc\s+colony\b/.test(lblLow) || /\ba\.?\s*c\.?\s*colony\b/.test(lblLow))) continue;
      if (wantsAcColony && (/\basc\s+colony\b/.test(lblLow) || /\bhousing\s+society\b/.test(lblLow))) continue;
      if (wantsAscColony && /\bhousing\s+society\b/.test(lblLow)) continue;
      const distKm = roughDistanceKm(rawItem.lat, rawItem.lng, NOWSHERA_REF.lat, NOWSHERA_REF.lng);
      if (!explicitOtherCity && distKm > 45) continue;

      if (!uncertain) {
        const overlap = tokenOverlapScore(rawItem, queriesForMatch);
        if (
          !overlap.distinctiveMatched ||
          (!overlap.exactHit && !overlap.prefixHit && !overlap.includesHit && overlap.bestRatio < 0.5)
        ) {
          continue;
        }
      }

      const dup = seenLocal.some((existing) => {
        const d = roughDistanceKm(existing.lat, existing.lng, rawItem.lat, rawItem.lng);
        const sameLabel = existing.label.toLowerCase() === rawItem.label.toLowerCase();
        return (sameLabel && d < 0.8) || d < 0.08;
      });
      if (dup) continue;
      seenLocal.push(rawItem);

      let score = uncertain ? 10 : 0;
      if (!uncertain) {
        const overlap = tokenOverlapScore(rawItem, queriesForMatch);
        if (overlap.exactHit) score += 95;
        else if (overlap.prefixHit) score += 70;
        else if (overlap.includesHit) score += 45;
        score += Math.round(overlap.bestRatio * 40);
      }
      if (distKm <= 10) score += 60;
      else if (distKm <= 25) score += 45;
      else if (distKm <= 45) score += 25;
      if (aiIntent.locationType !== 'unknown' && rawItem.locationType === aiIntent.locationType) {
        score += 12;
      }
      if (rawItem.source === 'nominatim') score += 4;
      out.push({
        item: {
          ...rawItem,
          uncertain,
          fallbackStage: stage,
        },
        score,
      });
    }
    out.sort((a, b) => b.score - a.score);
    return out;
  };

  // Stage 1 & 2: Exact + alternative spelling/script/abbreviation terms (bounded first inside Nowshera)
  let ranked: Array<{ item: GeocodeCandidate; score: number }> = [];
  const boundedFlag = !explicitOtherCity;

  for (let i = 0; i < primaryTerms.length; i += 1) {
    const term = primaryTerms[i];
    const stageLabel = i === 0 ? 'exact' : 'alternative_spelling';
    if (!searchStagesUsed.includes(stageLabel)) searchStagesUsed.push(stageLabel);
    const hits = await runBoundedPair(term, boundedFlag);
    collected.push(...hits);
    ranked = filterAndRank(collected, matchQueries, stageLabel, false);
    if (ranked.length >= 2) {
      fallbackStage = stageLabel;
      break;
    }
  }
  if (ranked.length > 0 && fallbackStage === 'none') {
    fallbackStage = searchStagesUsed.includes('exact') ? 'exact' : 'alternative_spelling';
  }

  // Stage 3: Core distinctive term (strip generic suffixes like "mall", "plaza", "road", "colony", "market")
  if (ranked.length === 0 && !explicitOtherCity) {
    const coreTerm = stripCity(aiIntent.correctedQuery)
      .replace(/\b(mall|plaza|centre|center|store|super|mart|shop|road|rd|street|st|chowk|colony|housing|society|bazaar|bazar|market|area|phase\s*\d*|block\s*[a-z\d]*)\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (coreTerm.length >= 3 && coreTerm.toLowerCase() !== stripCity(q).toLowerCase()) {
      searchStagesUsed.push('core_term');
      const hits = await runBoundedPair(coreTerm, true);
      collected.push(...hits);
      ranked = filterAndRank(hits, [coreTerm, ...matchQueries], 'core_term', true);
      if (ranked.length > 0) fallbackStage = 'core_term';
    }
  }

  // Stage 4: Broader regional search (unbounded within Pakistan, strictly capped to 45km unless explicit other city)
  if (ranked.length === 0 && explicitOtherCity) {
    searchStagesUsed.push('regional');
    const hits = await runBoundedPair(aiIntent.correctedQuery, false);
    collected.push(...hits);
    ranked = filterAndRank(collected, matchQueries, 'alternative_spelling', false);
    if (ranked.length > 0) fallbackStage = 'alternative_spelling';
  }

  // Stage 5: Broader category search inside Nowshera (clearly labeled uncertain!)
  if (ranked.length === 0 && !explicitOtherCity) {
    const catTerms = getCategoryFallbackTerms(aiIntent.locationType);
    for (const catTerm of catTerms.slice(0, 1)) {
      searchStagesUsed.push('broader_category');
      const hits = await fetchNominatimResults(catTerm, lang, true).catch(() => [] as GeocodeCandidate[]);
      if (hits.length > 0) {
        providersUsed.add('nominatim');
        allProvidersFailed = false;
        ranked = filterAndRank(hits, [catTerm], 'broader_category', true).slice(0, 6);
        if (ranked.length > 0) {
          fallbackStage = 'broader_category';
          break;
        }
      }
    }
  }

  // Stage 6: Parent locality anchor fallback (clearly labeled uncertain!)
  if (ranked.length === 0 && !explicitOtherCity && aiIntent.localityContext && aiIntent.localityContext.toLowerCase() !== 'nowshera') {
    searchStagesUsed.push('parent_locality');
    const hits = await fetchNominatimResults(aiIntent.localityContext, lang, true).catch(() => [] as GeocodeCandidate[]);
    if (hits.length > 0) {
      providersUsed.add('nominatim');
      allProvidersFailed = false;
      ranked = filterAndRank(hits, [aiIntent.localityContext], 'parent_locality', true).slice(0, 3);
      if (ranked.length > 0) fallbackStage = 'parent_locality';
    }
  }

  const finalResults = ranked.slice(0, 12).map((f) => f.item);

  // Detect ambiguity: multiple strong distinct candidates >= 0.4 km apart
  const ambiguous =
    aiIntent.ambiguousHint ||
    fallbackStage === 'broader_category' ||
    fallbackStage === 'parent_locality' ||
    (ranked.length >= 2 &&
      ranked[0].score - ranked[1].score <= 18 &&
      roughDistanceKm(
        ranked[0].item.lat,
        ranked[0].item.lng,
        ranked[1].item.lat,
        ranked[1].item.lng,
      ) >= 0.4);

  const partialFailure = anyUpstreamError && allProvidersFailed && finalResults.length === 0;

  if (geocodeCache.size > 400) {
    const oldest = geocodeCache.keys().next().value;
    if (oldest) geocodeCache.delete(oldest);
  }
  if (!partialFailure) {
    geocodeCache.set(cacheKey, {
      results: finalResults,
      providersUsed: Array.from(providersUsed),
      searchStagesUsed,
      fallbackStage,
      ai: aiIntent,
      ambiguous,
      expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS,
    });
  }

  res.json({
    results: finalResults,
    providersUsed: Array.from(providersUsed),
    searchStagesUsed,
    fallbackStage,
    ai: aiIntent,
    ambiguous,
    partialFailure,
  });
});

const ReverseGeocodeSchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  lang: z.enum(['en', 'ur']).default('en'),
});

app.get('/api/reverse-geocode', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!allowGeocodeRequest(ip)) {
    res.status(429).json({ error: 'Too many requests' });
    return;
  }
  const parsed = ReverseGeocodeSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid coordinates' });
    return;
  }
  const { lat, lng, lang } = parsed.data;
  const cacheKey = `${lang}|${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = reverseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.json({
      label: cached.label,
      subtitle: cached.subtitle,
      source: cached.source,
      lat,
      lng,
      cached: true,
    });
    return;
  }

  // 1. Nominatim reverse (gives cleanest road/neighbourhood/suburb hierarchy)
  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lng));
    url.searchParams.set('zoom', '18');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('accept-language', lang === 'ur' ? 'ur,en' : 'en');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    const upstream = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': GEOCODE_UA },
    });
    clearTimeout(timer);
    if (upstream.ok) {
      const data = (await upstream.json()) as {
        name?: string;
        display_name?: string;
        address?: Record<string, string | undefined>;
      };
      const addr = data.address || {};
      // Prefer honest nearest landmark/colony/neighbourhood/road; fall back to broad locality if street is missing
      const primary = (
        data.name ||
        addr.neighbourhood ||
        addr.residential ||
        addr.suburb ||
        addr.quarter ||
        addr.road ||
        addr.village ||
        addr.town ||
        addr.city ||
        ''
      ).trim();
      const parts = (data.display_name || '').split(',').map((s) => s.trim()).filter(Boolean);
      const label = (primary || parts.slice(0, 2).join(', ')).slice(0, 120);
      const subtitle = buildSubtitle(
        [addr.suburb, addr.village, addr.town, addr.city, addr.county, addr.state_district, addr.state],
        label,
      );
      if (label && !isBlockedGeoResult(label, lat, lng)) {
        if (reverseCache.size > 400) {
          const oldest = reverseCache.keys().next().value;
          if (oldest) reverseCache.delete(oldest);
        }
        reverseCache.set(cacheKey, {
          label,
          subtitle,
          source: 'nominatim',
          lat,
          lng,
          expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS,
        });
        res.json({ label, subtitle, source: 'nominatim', lat, lng });
        return;
      }
    }
  } catch {
    // Fall through to Photon reverse
  }

  // 2. Photon reverse fallback
  try {
    const url = new URL('https://photon.komoot.io/reverse');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lng));
    url.searchParams.set('lang', 'en');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const upstream = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': GEOCODE_UA },
    });
    clearTimeout(timer);
    if (upstream.ok) {
      const data = (await upstream.json()) as {
        features?: Array<{
          properties?: {
            name?: string;
            street?: string;
            district?: string;
            locality?: string;
            city?: string;
            county?: string;
            state?: string;
          };
        }>;
      };
      const p = data.features?.[0]?.properties;
      if (p) {
        const label = (p.name || p.street || p.locality || p.district || p.city || '').trim().slice(0, 120);
        const subtitle = buildSubtitle([p.district, p.city, p.county, p.state], label);
        if (label && !isBlockedGeoResult(label, lat, lng)) {
          reverseCache.set(cacheKey, {
            label,
            subtitle,
            source: 'photon',
            lat,
            lng,
            expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS,
          });
          res.json({ label, subtitle, source: 'photon', lat, lng });
          return;
        }
      }
    }
  } catch {
    // Coordinate fallback below
  }

  res.json({
    label: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    subtitle: '',
    source: 'coordinates',
    lat,
    lng,
  });
});

// Serve MapLibre GL v6 Web Worker explicitly with a strict JS MIME type so module workers
// never fall back to index.html under Vite dev or production SPA routing.
app.get('/maplibre/maplibre-gl-worker.js', (_req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.resolve(__dirname, 'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs'));
});

// Mount Vite in development or serve built dist in production
async function start() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT) || 3000;

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`CARwaan server listening on http://0.0.0.0:${port}`);
  });
}

start().catch((err) => {
  console.error('Failed to start CARwaan server:', err);
  process.exit(1);
});
