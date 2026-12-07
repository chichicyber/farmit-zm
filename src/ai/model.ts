/**
 * Gemini model used for voice transcription (free tier of Google AI Studio).
 * Text and photo features go through ./llm.ts.
 */
import { googleAI } from '@genkit-ai/google-genai';

export const GEMINI_MODEL = googleAI.model(process.env.GEMINI_TEXT_MODEL || 'gemini-3.5-flash-lite');
