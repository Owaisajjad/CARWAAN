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
      geminiConfigured: Boolean(geminiClient),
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
