/**
 * @fileOverview Claude API helper. Used only when AI_PROVIDER=claude (see ./llm.ts);
 * the app uses free Gemini by default.
 *
 * Server-only helper (no 'use server': it must not be callable from the
 * browser). Only the auth-checked actions in ./flows call it.
 *
 * Needs the ANTHROPIC_API_KEY environment variable (Firebase App Hosting
 * environment settings in production, .env.local for local development).
 */

import Anthropic from '@anthropic-ai/sdk';

/** The model used for every Farmit AI feature. Change it here to switch models app-wide. */
export const CLAUDE_MODEL = 'claude-opus-5-5';

let client: Anthropic | null = null;

/** Created on first use, so a missing key fails the request instead of the build. */
function getClient(): Anthropic {
  if (!client) {
    client = new Anthropic();
  }
  return client;
}

const SUPPORTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
type ImageMediaType = (typeof SUPPORTED_IMAGE_TYPES)[number];

/** Splits a data URL ("data:image/jpeg;base64,....") into Claude's base64 image source. */
function parseImageDataUrl(dataUrl: string): { media_type: ImageMediaType; data: string } {
  const match = /^data:([^;,]+);base64,(.+)$/.exec(dataUrl);
  if (!match) {
    throw new Error('The photo could not be read. Please try another image.');
  }
  const mediaType = match[1].toLowerCase();
  if (!SUPPORTED_IMAGE_TYPES.includes(mediaType as ImageMediaType)) {
    throw new Error('Please upload a JPEG, PNG, GIF or WebP photo.');
  }
  return { media_type: mediaType as ImageMediaType, data: match[2] };
}

/**
 * Sends one question (optionally with a photo) to Claude and returns the text answer.
 * Throws an Error with a farmer-friendly message on failure.
 */
export async function askClaude(options: {
  system: string;
  text: string;
  imageDataUrl?: string;
  /** How hard Claude thinks: 'low' for quick chat answers, 'medium' for diagnosis. */
  effort?: 'low' | 'medium' | 'high';
}): Promise<string> {
  const { system, text, imageDataUrl, effort = 'medium' } = options;

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (imageDataUrl) {
    content.push({ type: 'image', source: { type: 'base64', ...parseImageDataUrl(imageDataUrl) } });
  }
  content.push({ type: 'text', text });

  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await getClient().beta.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 16000,
      system,
      messages: [{ role: 'user', content }],
      output_config: { effort },
      // If a safety classifier declines, the API retries on Anthropic's
      // recommended fallback model inside the same call.
      fallbacks: 'default',
      betas: ['server-side-fallback-2026-07-01'],
    });
  } catch (error) {
    console.error('[claude] request failed:', error);
    if (error instanceof Anthropic.APIError) {
      if (error.status === 401 || error.status === 403) {
        throw new Error('The AI service is not configured correctly. Please contact support.');
      }
      if (error.status === 429 || error.status === 529) {
        throw new Error('The AI service is busy right now. Please try again in a minute.');
      }
    }
    throw new Error('The AI service could not be reached. Please try again.');
  }

  if (response.stop_reason === 'refusal') {
    console.warn('[claude] refusal:', response.stop_details);
    throw new Error("Sorry, I can't help with that request. Please rephrase your question about your farm.");
  }

  const answer = response.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
    .trim();

  if (!answer) {
    throw new Error('The AI returned an empty answer. Please try again.');
  }
  if (response.stop_reason === 'max_tokens') {
    console.warn('[claude] answer hit max_tokens and was cut off');
  }
  return answer;
}
