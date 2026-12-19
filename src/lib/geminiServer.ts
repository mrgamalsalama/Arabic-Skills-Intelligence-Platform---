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
