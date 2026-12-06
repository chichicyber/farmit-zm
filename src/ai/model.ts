/**
 * Google AI model used ONLY for audio transcription.
 * Text and image features use Claude: see CLAUDE_MODEL in ./claude.ts.
 */
import { googleAI } from '@genkit-ai/google-genai';

export const GEMINI_MODEL = googleAI.model('gemini-1.5-flash');
