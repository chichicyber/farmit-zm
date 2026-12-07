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

type OpenRouterContent =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

async function askOpenRouter({ system, text, imageDataUrl }: AskOptions): Promise<string> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.error('[openrouter] OPENROUTER_API_KEY is not set');
    throw new Error('The AI service is not configured correctly. Please contact support.');
  }

  const content: OpenRouterContent[] = [];
  if (imageDataUrl) {
    imageContentType(imageDataUrl); // rejects unsupported photo types
    content.push({ type: 'image_url', image_url: { url: imageDataUrl } });
  }
  content.push({ type: 'text', text });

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
        model: process.env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content },
        ],
      }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (error) {
    console.error('[openrouter] request failed:', error);
    throw new Error('The AI service could not be reached. Please try again.');
  }

  const data = (await response.json().catch(() => null)) as {
    choices?: { message?: { content?: string | null } }[];
    error?: { message?: string; code?: number };
  } | null;

  if (!response.ok || data?.error) {
    const status = data?.error?.code ?? response.status;
    console.error('[openrouter] error', status, data?.error?.message);
    if (status === 429) {
      throw new Error("Today's free AI limit has been reached. Please try again later.");
    }
    if (status === 401 || status === 402 || status === 403) {
      throw new Error('The AI service is not configured correctly. Please contact support.');
    }
    throw new Error('The AI service could not be reached. Please try again.');
  }

  const answer = (data?.choices?.[0]?.message?.content ?? '').trim();
  if (!answer) {
    throw new Error('The AI returned an empty answer. Please try again.');
  }
  return answer;
}

/** Sends one question (optionally with a photo) to the configured AI and returns the answer text. */
export async function askAI(options: AskOptions): Promise<string> {
  const provider = (process.env.AI_PROVIDER || 'gemini').toLowerCase();
  if (provider === 'claude') {
    return askClaude(options);
  }
  if (provider === 'openrouter') {
    return askOpenRouter(options);
  }
  return askGemini(options);
}
