import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Full Gemini TTS provides more natural, expressive play-by-play than browser system voices.
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const app = express();
app.use(express.json({ limit: '64kb' }));

type TtsTone = 'normal' | 'hype' | 'fault' | 'matchpoint' | 'referee' | 'warm';
type TtsSpeaker = 'commentator' | 'referee';

// Simple in-memory LRU cache so repeated calls play instantaneously
const MAX_CACHE = 180;
const audioCache = new Map<string, { data: string; mimeType: string }>();

function getStyleForTone(speaker: TtsSpeaker, tone: TtsTone): string {
  if (speaker === 'referee') {
    return 'A real chair umpire speaking courtside into a broadcast mic. Calm, grounded, conversational American English, measured pace, warm low-mid register. Clear but not over-enunciated. Read only the supplied words.';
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
  return `One experienced human pickleball broadcaster speaking live, close mic, natural breaths, relaxed American English, varied pitch and timing. ${delivery} Read only the supplied words, exactly. No extra ad-libs, no exaggerated announcer voice.`;
}

app.post('/api/commentary/tts', async (req, res) => {
  try {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const tone: TtsTone =
      req.body?.tone === 'hype' ||
      req.body?.tone === 'fault' ||
      req.body?.tone === 'matchpoint' ||
      req.body?.tone === 'referee' ||
      req.body?.tone === 'warm'
        ? req.body.tone
        : 'normal';
    const speaker: TtsSpeaker = req.body?.speaker === 'referee' ? 'referee' : 'commentator';

    if (!rawText || rawText.length > 260) {
      res.status(400).json({ error: 'Invalid commentary text' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'TTS voice service is unavailable right now.' });
      return;
    }

    const cacheKey = `${speaker}|${tone}|${rawText}`;
    const cached = audioCache.get(cacheKey);
    if (cached) {
      // Refresh LRU order
      audioCache.delete(cacheKey);
      audioCache.set(cacheKey, cached);
      res.json(cached);
      return;
    }

    const voice = speaker === 'referee' ? 'Charon' : 'Fenrir';
    const style = getStyleForTone(speaker, tone);

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-tts',
      input: [
        {
          type: 'text',
          text: rawText,
          annotations: [
            {
              type: 'speech_metadata',
              style,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'en-US',
            voice,
          },
        ],
      },
      store: false,
    });

    const outAudio = interaction.output_audio;
    if (!outAudio?.data) {
      res.status(502).json({ error: 'No audio returned from TTS model.' });
      return;
    }

    const payload = {
      data: outAudio.data,
      mimeType: outAudio.mime_type || 'audio/wav',
    };

    if (audioCache.size >= MAX_CACHE) {
      const oldestKey = audioCache.keys().next().value;
      if (oldestKey) audioCache.delete(oldestKey);
    }
    audioCache.set(cacheKey, payload);

    res.json(payload);
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status;
    const msg = err instanceof Error ? err.message : 'TTS generation failed';
    if (status === 429) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({ error: 'Commentary voice is rate limited. Local commentary will be used temporarily.' });
      return;
    }
    console.error('[TTS error]', status, msg);
    res.status(status && status >= 400 && status < 600 ? status : 500).json({ error: msg });
  }
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Courtline Pickleball server running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
