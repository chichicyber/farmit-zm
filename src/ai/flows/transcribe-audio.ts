'use server';

import { googleAi } from '@/ai/genkit';
import { z } from 'zod';
import { GEMINI_MODEL } from '../model';
import { ensureAuthenticated } from '../auth-guard';

const PROMPT = `Transcribe the following audio recording. The user is asking a question about farming in Zambia, likely in English or a local Zambian language. Respond only with the transcribed text. Do not add any extra phrases like "Here is the transcription:". Just provide the raw text.`;

/** Free speech-to-text model on Groq, used when Gemini can't transcribe. */
const DEFAULT_GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo';

const transcribeAudioFlow = googleAi.defineFlow(
  {
    name: 'transcribeAudioFlow',
    inputSchema: z.string(), // audio data URI
    outputSchema: z.string(),
  },
  async (audioDataUri) => {
    const llmResponse = await googleAi.generate({
      model: GEMINI_MODEL,
      prompt: [
        { text: PROMPT },
        { media: { url: audioDataUri } },
      ],
    });

    return llmResponse.text;
  }
);

/** Transcribes with Groq's free Whisper. Needs GROQ_API_KEY. */
async function transcribeWithGroq(apiKey: string, audioDataUri: string): Promise<string> {
  const match = /^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/.exec(audioDataUri);
  if (!match) throw new Error('The recording could not be read. Please try again.');
  const [, mimeType, base64] = match;
  const extension = mimeType.split('/')[1]?.split(';')[0] || 'webm';

  const form = new FormData();
  form.append('file', new Blob([Buffer.from(base64, 'base64')], { type: mimeType }), `question.${extension}`);
  form.append('model', process.env.GROQ_WHISPER_MODEL?.trim() || DEFAULT_GROQ_WHISPER_MODEL);
  form.append('prompt', 'A farmer in Zambia asking about crops, livestock or the weather.');

  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  const data = (await response.json().catch(() => null)) as { text?: string; error?: { message?: string } } | null;
  if (!response.ok || !data?.text?.trim()) {
    throw new Error(`Groq transcription failed (${response.status}): ${data?.error?.message ?? 'empty result'}`);
  }
  return data.text.trim();
}

export async function transcribeAudio(idToken: string, audioDataUri: string): Promise<string> {
  await ensureAuthenticated(idToken);

  const groqKey = (process.env.GROQ_API_KEY ?? '').trim().replace(/^["']|["']$/g, '').trim();
  try {
    const text = (await transcribeAudioFlow(audioDataUri))?.trim();
    if (text) return text;
    throw new Error('Gemini returned an empty transcript');
  } catch (error) {
    if (!groqKey) throw error;
    console.warn('[transcribe] Gemini failed, using Groq Whisper instead:', error);
  }

  try {
    return await transcribeWithGroq(groqKey, audioDataUri);
  } catch (error) {
    console.error('[transcribe]', error);
    throw new Error("Sorry, we couldn't understand the recording. Please try again or type your question.");
  }
}
