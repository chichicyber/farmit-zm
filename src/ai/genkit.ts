import { genkit } from 'genkit';
import { googleAI } from '@genkit-ai/google-genai';

/**
 * @fileOverview Genkit instance for Google AI, used ONLY for audio:
 * voice transcription and text-to-speech (Claude doesn't take audio in or produce speech).
 * All text and image AI features use the Claude API (see ../claude.ts).
 */
export const googleAi = genkit({
  plugins: [googleAI({ apiKey: process.env.GOOGLE_GENAI_API_KEY })],
});
