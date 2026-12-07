import { genkit } from 'genkit';
import { googleAI } from '@genkit-ai/google-genai';

/**
 * @fileOverview Genkit instance for Google AI (Gemini). Used for voice
 * (transcription, text-to-speech) and, by default, for text and photo answers
 * (see ../llm.ts). Needs GOOGLE_GENAI_API_KEY.
 */
export const googleAi = genkit({
  plugins: [googleAI({ apiKey: process.env.GOOGLE_GENAI_API_KEY })],
});
