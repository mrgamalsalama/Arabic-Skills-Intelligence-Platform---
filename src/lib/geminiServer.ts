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

export const ARABIC_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

const ALLOWED_ORF_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/wav',
  'audio/x-wav',
  'audio/mp3',
  'audio/mpeg',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
]);

/**
 * Transcribes a student's recorded Arabic oral reading audio strictly verbatim
 * via Gemini 3.5 Transcribe on v1beta. Server-side only; never masks upstream errors.
 */
export async function transcribeArabicReadingAudio(params: {
  base64Audio: string;
  mimeType: string;
}): Promise<{ transcriptText: string; modelName: string }> {
  const normalizedMime = params.mimeType.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_ORF_AUDIO_MIMES.has(normalizedMime)) {
    throw new Error('صيغة التسجيل الصوتي غير مدعومة. يرجى استخدام الميكروفون أو ملف WAV/MP3/WebM.');
  }

  const cleanedBase64 = params.base64Audio.replace(/^data:[^;]+;base64,/, '').trim();
  if (cleanedBase64.length < 200) {
    throw new Error('التسجيل الصوتي قصير جدًا أو فارغ. يرجى القراءة بصوت واضح ثم إيقاف التسجيل.');
  }
  if (cleanedBase64.length > 5_500_000) {
    throw new Error('حجم التسجيل الصوتي يتجاوز الحد المسموح (4 ميغابايت). يرجى تسجيل فقرة لا تتجاوز 90 ثانية.');
  }

  const audioAi = getAudioGeminiClient();

  const interaction = await withGeminiRetry(() =>
    audioAi.interactions.create({
      model: ARABIC_TRANSCRIBE_MODEL,
      input: [
        {
          type: 'audio',
          data: cleanedBase64,
          mime_type: normalizedMime === 'audio/x-wav' ? 'audio/wav' : normalizedMime,
        },
        {
          type: 'text',
          text: 'استخرج النص العربي المنطوق في هذا التسجيل حرفيًا كما قرأه الطالب بالضبط دون تصحيح الأخطاء اللغوية ودون إضافة أي شرح أو علامات خارج النص المنطوق.',
        },
      ],
      store: false,
    })
  );

  const transcriptText = (interaction.output_text ?? '').trim();
  if (!transcriptText) {
    throw new Error('لم يتم التقاط كلام عربي واضح في التسجيل. يرجى التأكد من الميكروفون وإعادة القراءة بصوت واضح.');
  }

  return {
    transcriptText,
    modelName: ARABIC_TRANSCRIBE_MODEL,
  };
}


