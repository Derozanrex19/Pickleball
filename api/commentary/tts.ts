import process from 'node:process';
import { GoogleGenAI } from '@google/genai';

type Request = {
  method?: string;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
};

type Response = {
  status(code: number): Response;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
};

type Tone = 'normal' | 'hype' | 'fault' | 'matchpoint' | 'referee' | 'warm';
type Speaker = 'commentator' | 'referee';

const audioCache = new Map<string, { data: string; mimeType: string }>();
const requestWindows = new Map<string, { start: number; count: number }>();
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 40;
const MAX_CACHE = 180;

function responseStyle(speaker: Speaker, tone: Tone): string {
  if (speaker === 'referee') {
    return 'A real chair umpire speaking courtside into a broadcast mic. Calm, grounded, conversational American English, measured pace, warm low-mid register. Read only the supplied words.';
  }
  const delivery = tone === 'hype'
    ? 'Let the excitement lift briefly, like a real point just ended; do not shout.'
    : tone === 'matchpoint'
      ? 'Use a little tension and a restrained finish, like live match coverage.'
      : tone === 'fault'
        ? 'Sound sympathetic and matter-of-fact, not dramatic.'
        : tone === 'warm'
          ? 'Friendly and relaxed, like welcoming players courtside.'
          : 'Easy, spontaneous play-by-play with natural variation in pitch.';
  return `One experienced human pickleball broadcaster speaking live, close mic, natural breaths, relaxed American English, varied pitch and timing. ${delivery} Read only the supplied words, exactly.`;
}

export default async function handler(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const forwardedFor = req.headers['x-forwarded-for'];
  const clientKey = (Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor)?.split(',')[0]?.trim() || 'unknown';
  const now = Date.now();
  const window = requestWindows.get(clientKey);
  if (window && now - window.start < WINDOW_MS && window.count >= MAX_REQUESTS_PER_WINDOW) {
    res.status(429).json({ error: 'Commentary limit reached. Try again shortly.' });
    return;
  }
  if (!window || now - window.start >= WINDOW_MS) requestWindows.set(clientKey, { start: now, count: 1 });
  else window.count++;

  const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const tone: Tone = body.tone === 'hype' || body.tone === 'fault' || body.tone === 'matchpoint' || body.tone === 'referee' || body.tone === 'warm'
    ? body.tone : 'normal';
  const speaker: Speaker = body.speaker === 'referee' ? 'referee' : 'commentator';
  if (!text || text.length > 260) {
    res.status(400).json({ error: 'Invalid commentary text' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(503).json({ error: 'Commentary voice is unavailable.' });
    return;
  }

  const cacheKey = `${speaker}|${tone}|${text}`;
  const cached = audioCache.get(cacheKey);
  if (cached) {
    audioCache.delete(cacheKey);
    audioCache.set(cacheKey, cached);
    res.status(200).json(cached);
    return;
  }

  try {
    const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta', httpOptions: { headers: { 'User-Agent': 'courtline-vercel' } } });
    const interaction = await ai.interactions.create({
      model: 'gemini-3.8-flash-tts',
      input: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style: responseStyle(speaker, tone) }] }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ language: 'en-US', voice: speaker === 'referee' ? 'Charon' : 'Fenrir' }] },
      store: false,
    });
    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'No audio returned from voice service.' });
      return;
    }
    const payload = { data: audio.data, mimeType: audio.mime_type || 'audio/wav' };
    if (audioCache.size >= MAX_CACHE) {
      const firstKey = audioCache.keys().next().value;
      if (firstKey) audioCache.delete(firstKey);
    }
    audioCache.set(cacheKey, payload);
    res.status(200).json(payload);
  } catch (error: unknown) {
    const status = (error as { status?: number })?.status;
    if (status === 429) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({ error: 'Commentary voice is rate limited. Local commentary will be used temporarily.' });
      return;
    }
    console.error('[TTS error]', status, error instanceof Error ? error.message : 'Unknown error');
    res.status(502).json({ error: 'Commentary voice is unavailable.' });
  }
}
