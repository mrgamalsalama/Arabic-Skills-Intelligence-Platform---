import { GoogleGenAI } from '@google/genai';
import { AI_TUTOR_MODEL } from '../shared/aiTutor.ts';

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | undefined;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

function isTransientGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? '').toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('unavailable') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('fetch failed')
  );
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts && isTransientGeminiError(err)) {
        await new Promise((resolve) => setTimeout(resolve, 450 * attempt));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

/**
 * Server-side text generation using Gemini Interactions API (gemini-helium).
 * Strictly server-only; never called from client bundles.
 */
export async function generateGeminiText(input: {
  prompt: string;
  systemInstruction: string;
  thinkingLevel?: 'minimal' | 'low' | 'medium';
}): Promise<{ text: string; modelName: string }> {
  const ai = getGeminiClient();

  const interaction = await withGeminiRetry(() =>
    ai.interactions.create({
      model: AI_TUTOR_MODEL,
      input: input.prompt,
      system_instruction: input.systemInstruction,
      generation_config: {
        thinking_level: input.thinkingLevel ?? 'low',
      },
      store: false,
    })
  );

  const text = (interaction.output_text ?? '').trim();
  if (!text) {
    throw new Error('لم تُرجع خدمة المرشد الذكي نصًا صالحًا. يرجى إعادة المحاولة.');
  }

  return {
    text,
    modelName: AI_TUTOR_MODEL,
  };
}

/**
 * Server-side structured JSON generation using Gemini Interactions API (gemini-helium).
 */
export async function generateGeminiJson<T = unknown>(input: {
  prompt: string;
  systemInstruction: string;
  schema: Record<string, unknown>;
}): Promise<{ data: T; modelName: string }> {
  const ai = getGeminiClient();

  const interaction = await withGeminiRetry(() =>
    ai.interactions.create({
      model: AI_TUTOR_MODEL,
      input: input.prompt,
      system_instruction: input.systemInstruction,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: input.schema,
      },
      store: false,
    })
  );

  const rawText = (interaction.output_text ?? '').trim();
  if (!rawText) {
    throw new Error('لم تُرجع خدمة الذكاء الاصطناعي بيانات مهيكلة صالحة.');
  }

  let parsed: T;
  try {
    parsed = JSON.parse(rawText) as T;
  } catch {
    // Strip markdown fences if any model wraps JSON unexpectedly
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    parsed = JSON.parse(cleaned) as T;
  }

  return {
    data: parsed,
    modelName: AI_TUTOR_MODEL,
  };
}

export const ARABIC_TTS_MODEL = 'gemini-3.8-flash-lite-tts';

let cachedAudioClient: GoogleGenAI | null = null;
let cachedAudioKey: string | undefined;

function getAudioGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  if (!cachedAudioClient || cachedAudioKey !== apiKey) {
    cachedAudioClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedAudioKey = apiKey;
  }
  return cachedAudioClient;
}

/**
 * Generates Modern Standard Arabic (Fusha) vocalized speech as a complete WAV file
 * via Gemini 3.8 Flash Lite TTS on v1beta. Strictly server-side.
 */
export async function generateArabicSpeechWav(text: string): Promise<{
  base64Wav: string;
  mimeType: string;
  modelName: string;
}> {
  const cleaned = text.trim();
  if (!cleaned) {
    throw new Error('النص المطلوب قراءته صوتيًا فارغ.');
  }

  const audioAi = getAudioGeminiClient();

  const interaction = await withGeminiRetry(() =>
    audioAi.interactions.create({
      model: ARABIC_TTS_MODEL,
      input: [
        {
          type: 'text',
          text: cleaned,
          annotations: [
            {
              type: 'speech_metadata',
              style:
                'Clear, articulate Modern Standard Arabic teacher reading calmly and distinctly with accurate classical diacritics for dictation and listening comprehension',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'ar-XA',
            voice: 'Kore',
          },
        ],
      },
      store: false,
    })
  );

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('لم تُرجع خدمة النطق الصوتي ملفًا صوتيًا صالحًا. يرجى إعادة المحاولة.');
  }

  return {
    base64Wav: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
    modelName: ARABIC_TTS_MODEL,
  };
}

