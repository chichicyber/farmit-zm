/**
 * @fileOverview One entry point for Farmit's text + photo AI features.
 *
 * Provider is chosen by the AI_PROVIDER environment variable:
 *   - "gemini" (default): Google Gemini via the free tier of Google AI Studio.
 *     Needs GOOGLE_GENAI_API_KEY. Model can be changed with GEMINI_TEXT_MODEL.
 *   - "openrouter": free models on OpenRouter. Needs OPENROUTER_API_KEY.
 *     Model can be changed with OPENROUTER_MODEL (default: the free-model router).
 *   - "claude": Anthropic Claude (paid). Needs ANTHROPIC_API_KEY.
 *
 * Server-only (no 'use server'): only the auth-checked actions in ./flows call it.
 */

import { googleAI } from '@genkit-ai/google-genai';
import { googleAi } from './genkit';
import { askClaude } from './claude';

/** Free-tier Gemini model with the most generous daily quota that still reads photos. */
export const DEFAULT_GEMINI_TEXT_MODEL = 'gemini-3.5-flash-lite';

export type AskOptions = {
  system: string;
  text: string;
  /** Photo as a data URL ("data:image/jpeg;base64,..."). */
  imageDataUrl?: string;
  /** Only used by Claude: how hard it thinks. */
  effort?: 'low' | 'medium' | 'high';
};

const SUPPORTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

function imageContentType(dataUrl: string): string {
  const match = /^data:([^;,]+);base64,/.exec(dataUrl);
  if (!match) {
    throw new Error('The photo could not be read. Please try another image.');
  }
  const type = match[1].toLowerCase();
  if (!SUPPORTED_IMAGE_TYPES.includes(type)) {
    throw new Error('Please upload a JPEG, PNG, GIF or WebP photo.');
  }
  return type;
}

async function askGemini({ system, text, imageDataUrl }: AskOptions): Promise<string> {
  const prompt: ({ text: string } | { media: { url: string; contentType: string } })[] = [];
  if (imageDataUrl) {
    prompt.push({ media: { url: imageDataUrl, contentType: imageContentType(imageDataUrl) } });
  }
  prompt.push({ text });

  let answer: string;
  try {
    const response = await googleAi.generate({
      model: googleAI.model(process.env.GEMINI_TEXT_MODEL || DEFAULT_GEMINI_TEXT_MODEL),
      system,
      prompt,
    });
    answer = (response.text ?? '').trim();
  } catch (error) {
    console.error('[gemini] request failed:', error);
    const message = String((error as { status?: string; message?: string })?.status ?? '') +
      ' ' + String((error as Error)?.message ?? '');
    if (/RESOURCE_EXHAUSTED|429|quota/i.test(message)) {
      throw new Error("Today's free AI limit has been reached. Please try again later.");
    }
    if (/PERMISSION_DENIED|UNAUTHENTICATED|API key|403|401/i.test(message)) {
      throw new Error('The AI service is not configured correctly. Please contact support.');
    }
    if (/SAFETY|blocked/i.test(message)) {
      throw new Error("Sorry, I can't help with that request. Please rephrase your question about your farm.");
    }
    throw new Error('The AI service could not be reached. Please try again.');
  }

  if (!answer) {
    throw new Error('The AI returned an empty answer. Please try again.');
  }
  return answer;
}

/** OpenRouter's router that picks any available free model able to handle the request (photos included). */
export const DEFAULT_OPENROUTER_MODEL = 'openrouter/free';

/**
 * Backups tried in order when the first model is busy or unavailable. All free and all read photos
 * (checked against openrouter.ai/api/v1/models on 2026-12-07; free models come and go, so
 * OPENROUTER_FALLBACK_MODELS, comma-separated, can replace this list without a code change).
 */
const DEFAULT_OPENROUTER_FALLBACKS = [
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'google/gemma-4-26b-a4b-it:free',
];

type OpenRouterContent =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

/** A failure worth reporting to the farmer; `retry` says whether another model might succeed. */
class AIError extends Error {
  constructor(message: string, readonly retry: boolean) {
    super(message);
  }
}

const NOT_CONFIGURED = 'The AI service is not configured correctly. Please contact support.';

/** Keys pasted into a console often carry spaces, a newline or quotes; any of them makes OpenRouter answer 401. */
function cleanKey(raw: string | undefined): string {
  return (raw ?? '').trim().replace(/^["']|["']$/g, '').trim();
}

function openRouterModels(): string[] {
  const primary = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL;
  const fallbacks = process.env.OPENROUTER_FALLBACK_MODELS
    ? process.env.OPENROUTER_FALLBACK_MODELS.split(',').map((m) => m.trim()).filter(Boolean)
    : DEFAULT_OPENROUTER_FALLBACKS;
  return [primary, ...fallbacks.filter((m) => m !== primary)];
}

async function askOpenRouterModel(
  apiKey: string,
  model: string,
  system: string,
  content: OpenRouterContent[]
): Promise<string> {
  let response: Response;
  try {
    response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        // Optional: shows the app's name on the OpenRouter dashboard
        'X-Title': 'Farmit-ZM',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    console.error(`[openrouter] ${model}: request failed:`, error);
    throw new AIError('The AI service could not be reached. Please try again.', true);
  }

  const data = (await response.json().catch(() => null)) as {
    choices?: { message?: { content?: string | null }; error?: { message?: string; code?: number } }[];
    error?: { message?: string; code?: number };
  } | null;

  const error = data?.error ?? data?.choices?.[0]?.error;
  if (!response.ok || error) {
    const status = Number(error?.code ?? response.status);
    const detail = error?.message ?? '';
    console.error(`[openrouter] ${model}: error ${status}: ${detail}`);
    if (status === 401 || status === 403) {
      console.error('[openrouter] The API key was rejected. Check OPENROUTER_API_KEY (no spaces or quotes) and roll out again.');
      throw new AIError(NOT_CONFIGURED, false);
    }
    if (status === 402) {
      console.error('[openrouter] Payment required: only ":free" models work without credit.');
      throw new AIError(NOT_CONFIGURED, true);
    }
    if (/data policy|privacy/i.test(detail)) {
      console.error('[openrouter] Turn on free model endpoints at openrouter.ai/settings/privacy.');
      throw new AIError(NOT_CONFIGURED, false);
    }
    if (status === 429) {
      throw new AIError("Today's free AI limit has been reached. Please try again later.", true);
    }
    // 400 (model can't take this input), 404 (model gone), 5xx (provider down): another model may work
    throw new AIError('The AI service could not be reached. Please try again.', true);
  }

  const answer = (data?.choices?.[0]?.message?.content ?? '').trim();
  if (!answer) {
    console.error(`[openrouter] ${model}: empty answer`);
    throw new AIError('The AI returned an empty answer. Please try again.', true);
  }
  return answer;
}

/** Tries the configured free model, then the backups, stopping at the first answer. */
async function askOpenRouter({ system, text, imageDataUrl }: AskOptions): Promise<string> {
  const apiKey = cleanKey(process.env.OPENROUTER_API_KEY);
  if (!apiKey) {
    console.error('[openrouter] OPENROUTER_API_KEY is not set (or the backend has no access to the secret)');
    throw new AIError(NOT_CONFIGURED, false);
  }

  const content: OpenRouterContent[] = [];
  if (imageDataUrl) {
    imageContentType(imageDataUrl); // rejects unsupported photo types
    content.push({ type: 'image_url', image_url: { url: imageDataUrl } });
  }
  content.push({ type: 'text', text });

  let lastError: unknown;
  for (const model of openRouterModels()) {
    try {
      return await askOpenRouterModel(apiKey, model, system, content);
    } catch (error) {
      lastError = error;
      if (error instanceof AIError && !error.retry) break;
    }
  }
  throw lastError;
}

/** Sends one question (optionally with a photo) to the configured AI and returns the answer text. */
export async function askAI(options: AskOptions): Promise<string> {
  const provider = (process.env.AI_PROVIDER || 'gemini').toLowerCase().trim();
  if (provider === 'claude') {
    return askClaude(options);
  }
  if (provider === 'openrouter') {
    try {
      return await askOpenRouter(options);
    } catch (error) {
      // OpenRouter's free models are often busy: answer with free Gemini instead when it is set up
      if (process.env.GOOGLE_GENAI_API_KEY) {
        console.warn('[openrouter] all models failed, falling back to Gemini');
        return askGemini(options);
      }
      throw error;
    }
  }
  return askGemini(options);
}
