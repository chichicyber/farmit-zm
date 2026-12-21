/**
 * @fileOverview One entry point for Farmit's text + photo AI features.
 *
 * Free providers are tried in order until one answers, so a busy or exhausted free tier
 * doesn't leave the farmer without an answer:
 *
 *   - "gemini":     Google AI Studio free tier. Key: GOOGLE_GENAI_API_KEY. Model: GEMINI_TEXT_MODEL.
 *   - "groq":       Groq free tier (very fast). Key: GROQ_API_KEY. Model: GROQ_MODEL.
 *   - "mistral":    Mistral free mode. Key: MISTRAL_API_KEY. Model: MISTRAL_MODEL.
 *   - "openrouter": free models on OpenRouter. Key: OPENROUTER_API_KEY. Model: OPENROUTER_MODEL
 *                   (+ OPENROUTER_FALLBACK_MODELS, comma-separated) for text: free first, then a cheap
 *                   paid model only when the free one is busy. Photos go to OPENROUTER_PHOTO_MODEL
 *                   (paid). Paid models need a little OpenRouter credit; without it only free text works.
 *                   Only routed to providers that store nothing and train on nothing (zero data
 *                   retention) unless OPENROUTER_ZDR=off.
 *   - "claude":     Anthropic Claude (paid). Key: ANTHROPIC_API_KEY. Only used when named.
 *
 * AI_PROVIDER sets the order, e.g. "groq,gemini" (default "gemini"). Every other free provider
 * whose key is set is then tried as a backup; AI_AUTO_FALLBACK=off turns that off.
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

/**
 * A failure worth reporting to the farmer.
 * `retry`: another model or provider might succeed. When false the request itself is the
 * problem (e.g. it was refused as unsafe), so trying elsewhere would not help.
 */
class AIError extends Error {
  constructor(message: string, readonly retry: boolean) {
    super(message);
  }
}

const NOT_CONFIGURED = 'The AI service is not configured correctly. Please contact support.';
const UNREACHABLE = 'The AI service could not be reached. Please try again.';
const LIMIT_REACHED = "Today's free AI limit has been reached. Please try again later.";
const EMPTY = 'The AI returned an empty answer. Please try again.';
const PHOTO_PAUSED = 'Photo scanning is not available right now. Please describe the problem in words instead.';
const BUSY = 'The AI is busy right now. Please try again in a few minutes.';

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

/** Keys pasted into a console often carry spaces, a newline or quotes; any of them makes the provider answer 401. */
function cleanKey(raw: string | undefined): string {
  return (raw ?? '').trim().replace(/^["']|["']$/g, '').trim();
}

// ---------------------------------------------------------------------------------------------
// Gemini (through Genkit)
// ---------------------------------------------------------------------------------------------

async function askGemini({ system, text, imageDataUrl }: AskOptions): Promise<string> {
  if (!cleanKey(process.env.GOOGLE_GENAI_API_KEY)) {
    console.error('[gemini] GOOGLE_GENAI_API_KEY is not set');
    throw new AIError(NOT_CONFIGURED, true);
  }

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
      throw new AIError(LIMIT_REACHED, true);
    }
    if (/PERMISSION_DENIED|UNAUTHENTICATED|API key|403|401/i.test(message)) {
      throw new AIError(NOT_CONFIGURED, true);
    }
    if (/SAFETY|blocked/i.test(message)) {
      throw new AIError("Sorry, I can't help with that request. Please rephrase your question about your farm.", false);
    }
    throw new AIError(UNREACHABLE, true);
  }

  if (!answer) {
    throw new AIError(EMPTY, true);
  }
  return answer;
}

// ---------------------------------------------------------------------------------------------
// OpenAI-compatible providers: Groq, Mistral, OpenRouter
// ---------------------------------------------------------------------------------------------

type ChatContent =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } | string };

type CompatibleProvider = {
  name: string;
  url: string;
  keyEnv: string;
  /** Models tried in order (first is the main one); hasPhoto lets a provider pick photo models. */
  models: (hasPhoto: boolean) => string[];
  /** Mistral wants image_url as a plain string; the others take { url }. */
  imageUrlAsString?: boolean;
  headers?: Record<string, string>;
  /** Extra fields for the request body (e.g. OpenRouter's provider routing). */
  extraBody?: () => Record<string, unknown>;
  /** Extra log hints for errors that need a setting changed on the provider's site. */
  explain?: (status: number, detail: string) => void;
};

function envModels(primaryEnv: string, defaultPrimary: string, fallbackEnv?: string, defaultFallbacks: string[] = []): () => string[] {
  return () => {
    const primary = process.env[primaryEnv]?.trim() || defaultPrimary;
    const fallbacks = fallbackEnv && process.env[fallbackEnv]
      ? process.env[fallbackEnv]!.split(',').map((m) => m.trim()).filter(Boolean)
      : defaultFallbacks;
    return [primary, ...fallbacks.filter((m) => m !== primary)];
  };
}

/**
 * The only free chat model OpenRouter serves from a zero-data-retention provider (checked 2026-12-21).
 * Text only, and one shared provider, so it is often rate-limited ("overloaded").
 */
export const DEFAULT_OPENROUTER_MODEL = 'z-ai/glm-5.3:free';

/**
 * Text backups: any free zero-retention model, then a cheap paid one (z-ai/glm-5.3-flash,
 * ~$0.04 in / $0.13 out per million tokens: ~$0.0001 a question) used only when the free ones are busy.
 */
const DEFAULT_OPENROUTER_FALLBACKS = ['openrouter/free', 'z-ai/glm-5.3-flash'];

/**
 * No free photo model is zero-retention, so photos use paid zero-retention models that read photos
 * (~$0.06 in / $0.13 out per million tokens: a photo question costs ~$0.0002). ":tee" models are
 * avoided: they refuse requests that need OpenRouter's content moderation.
 */
export const DEFAULT_OPENROUTER_PHOTO_MODEL = 'google/gemma-3-27b-it';
const DEFAULT_OPENROUTER_PHOTO_FALLBACKS = ['qwen/qwen4-35b-a3b'];

const openRouterTextModels = envModels('OPENROUTER_MODEL', DEFAULT_OPENROUTER_MODEL, 'OPENROUTER_FALLBACK_MODELS', DEFAULT_OPENROUTER_FALLBACKS);
const openRouterPhotoModels = envModels('OPENROUTER_PHOTO_MODEL', DEFAULT_OPENROUTER_PHOTO_MODEL, 'OPENROUTER_PHOTO_FALLBACK_MODELS', DEFAULT_OPENROUTER_PHOTO_FALLBACKS);

/** On unless OPENROUTER_ZDR=off: OpenRouter may only use providers that store and train on nothing. */
export function openRouterZeroRetention(): boolean {
  return (process.env.OPENROUTER_ZDR || 'on').toLowerCase() !== 'off';
}

/**
 * Default models. Free lineups change often, so each can be replaced with an environment
 * variable without a code change (checked 2026-12-10).
 */
const GROQ: CompatibleProvider = {
  name: 'groq',
  url: 'https://api.groq.com/openai/v1/chat/completions',
  keyEnv: 'GROQ_API_KEY',
  // Qwen3.6 27B reads photos on Groq; GROQ_FALLBACK_MODELS can add more.
  models: envModels('GROQ_MODEL', 'qwen/qwen3.6-27b', 'GROQ_FALLBACK_MODELS'),
};

const MISTRAL: CompatibleProvider = {
  name: 'mistral',
  url: 'https://api.mistral.ai/v1/chat/completions',
  keyEnv: 'MISTRAL_API_KEY',
  // Mistral Small reads photos and is available in Mistral's free mode.
  models: envModels('MISTRAL_MODEL', 'mistral-small-latest', 'MISTRAL_FALLBACK_MODELS'),
  imageUrlAsString: true,
};

const OPENROUTER: CompatibleProvider = {
  name: 'openrouter',
  url: 'https://openrouter.ai/api/v1/chat/completions',
  keyEnv: 'OPENROUTER_API_KEY',
  // Text: free models first (openrouter/free picks any free one; with zero retention on, only those),
  // then a cheap paid one. Photos: paid photo models.
  models: (hasPhoto) => (hasPhoto ? openRouterPhotoModels() : openRouterTextModels()),
  // Optional: shows the app's name on the OpenRouter dashboard
  headers: { 'X-Title': 'Farmit-ZM' },
  // Reject any provider endpoint that stores prompts (zdr) or trains on them (data_collection)
  extraBody: () => (openRouterZeroRetention() ? { provider: { zdr: true, data_collection: 'deny' } } : {}),
  explain: (status, detail) => {
    if (status === 402) console.error('[openrouter] Payment required: add credit at openrouter.ai/settings/credits for photos and busy-time text.');
    if (/data policy|privacy|no endpoints/i.test(detail)) {
      console.error(
        openRouterZeroRetention()
          ? '[openrouter] No zero-data-retention provider serves this model for this request. ' +
            'Pick a model with a zero-retention endpoint (OPENROUTER_MODEL / OPENROUTER_PHOTO_MODEL).'
          : '[openrouter] Turn on free model endpoints at openrouter.ai/settings/privacy.'
      );
    }
  },
};

async function askCompatibleModel(
  provider: CompatibleProvider,
  apiKey: string,
  model: string,
  system: string,
  content: ChatContent[]
): Promise<string> {
  const tag = `[${provider.name}] ${model}`;
  let response: Response;
  try {
    response = await fetch(provider.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...provider.headers,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content },
        ],
        ...provider.extraBody?.(),
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    console.error(`${tag}: request failed:`, error);
    throw new AIError(UNREACHABLE, true);
  }

  const data = (await response.json().catch(() => null)) as {
    choices?: { message?: { content?: string | null }; error?: { message?: string; code?: number } }[];
    error?: { message?: string; code?: number | string } | string;
    message?: string;
  } | null;

  const rawError = data?.error ?? data?.choices?.[0]?.error;
  const errorObj = typeof rawError === 'string' ? { message: rawError } : rawError;
  if (!response.ok || errorObj) {
    const code = Number(errorObj?.code);
    const status = Number.isFinite(code) && code >= 400 ? code : response.status;
    const detail = errorObj?.message ?? data?.message ?? '';
    console.error(`${tag}: error ${status}: ${detail}`);
    provider.explain?.(status, detail);
    if (status === 401 || status === 403) {
      console.error(`[${provider.name}] The API key was rejected. Check ${provider.keyEnv} (no spaces or quotes) and roll out again.`);
      throw new AIError(NOT_CONFIGURED, true);
    }
    if (status === 429) {
      throw new AIError(LIMIT_REACHED, true);
    }
    // 402: no credit for a paid model. Photos: ask for words instead. Text: the free models were busy.
    if (status === 402) {
      const hasPhoto = content.some((part) => part.type === 'image_url');
      throw new AIError(hasPhoto ? PHOTO_PAUSED : BUSY, true);
    }
    // 400 (model can't take this input), 404 (model gone), 5xx (provider down): another model may work
    throw new AIError(UNREACHABLE, true);
  }

  const answer = (data?.choices?.[0]?.message?.content ?? '').trim();
  if (!answer) {
    console.error(`${tag}: empty answer`);
    throw new AIError(EMPTY, true);
  }
  return answer;
}

/** Tries the provider's models in order, stopping at the first answer. */
async function askCompatible(provider: CompatibleProvider, { system, text, imageDataUrl }: AskOptions): Promise<string> {
  const apiKey = cleanKey(process.env[provider.keyEnv]);
  if (!apiKey) {
    console.error(`[${provider.name}] ${provider.keyEnv} is not set (or the backend has no access to the secret)`);
    throw new AIError(NOT_CONFIGURED, true);
  }

  const content: ChatContent[] = [];
  if (imageDataUrl) {
    content.push({
      type: 'image_url',
      image_url: provider.imageUrlAsString ? imageDataUrl : { url: imageDataUrl },
    });
  }
  content.push({ type: 'text', text });

  let lastError: unknown;
  for (const model of provider.models(Boolean(imageDataUrl))) {
    try {
      return await askCompatibleModel(provider, apiKey, model, system, content);
    } catch (error) {
      // "busy"/"no credit" from a later paid model shouldn't hide a free model's "limit reached"
      if (!(lastError instanceof AIError && lastError.message === LIMIT_REACHED && error instanceof AIError && error.message === BUSY)) {
        lastError = error;
      }
      // A rejected key fails the same way for every model of this provider
      if (error instanceof AIError && (!error.retry || error.message === NOT_CONFIGURED)) break;
    }
  }
  throw lastError;
}

// ---------------------------------------------------------------------------------------------
// Provider chain
// ---------------------------------------------------------------------------------------------

type ProviderName = 'gemini' | 'groq' | 'mistral' | 'openrouter' | 'claude';

const PROVIDERS: Record<ProviderName, { keyEnv: string; free: boolean; ask: (o: AskOptions) => Promise<string> }> = {
  gemini: { keyEnv: 'GOOGLE_GENAI_API_KEY', free: true, ask: askGemini },
  groq: { keyEnv: 'GROQ_API_KEY', free: true, ask: (o) => askCompatible(GROQ, o) },
  mistral: { keyEnv: 'MISTRAL_API_KEY', free: true, ask: (o) => askCompatible(MISTRAL, o) },
  openrouter: { keyEnv: 'OPENROUTER_API_KEY', free: true, ask: (o) => askCompatible(OPENROUTER, o) },
  claude: { keyEnv: 'ANTHROPIC_API_KEY', free: false, ask: askClaude },
};

/** Order the free backups are tried in: fastest and most generous first. */
const FALLBACK_ORDER: ProviderName[] = ['gemini', 'groq', 'mistral', 'openrouter'];

function isProviderName(name: string): name is ProviderName {
  return name in PROVIDERS;
}

/** The providers to try for one question, in order. Exported for the health check script. */
export function providerChain(): ProviderName[] {
  const requested = (process.env.AI_PROVIDER || 'gemini')
    .toLowerCase()
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  const chain: ProviderName[] = [];
  for (const name of requested) {
    if (isProviderName(name) && !chain.includes(name)) chain.push(name);
    else if (!isProviderName(name)) console.warn(`[ai] Unknown AI_PROVIDER entry "${name}" ignored`);
  }

  if ((process.env.AI_AUTO_FALLBACK || 'on').toLowerCase() !== 'off') {
    for (const name of FALLBACK_ORDER) {
      if (!chain.includes(name) && cleanKey(process.env[PROVIDERS[name].keyEnv])) chain.push(name);
    }
  }
  return chain.length ? chain : ['gemini'];
}

/** Sends one question (optionally with a photo) to the configured AI and returns the answer text. */
export async function askAI(options: AskOptions): Promise<string> {
  if (options.imageDataUrl) {
    imageContentType(options.imageDataUrl); // rejects unsupported photos before any provider is asked
  }

  const chain = providerChain();
  let lastError: unknown;
  // A useful message (e.g. "limit reached") beats a later generic "not configured"
  let bestError: AIError | null = null;

  for (const name of chain) {
    try {
      const answer = await PROVIDERS[name].ask(options);
      if (name !== chain[0]) console.warn(`[ai] answered by backup provider "${name}"`);
      return answer;
    } catch (error) {
      lastError = error;
      if (error instanceof AIError) {
        if (!error.retry) throw error;
        if (!bestError || bestError.message === NOT_CONFIGURED) bestError = error;
      } else {
        // Claude's helper throws plain Errors; anything else is unexpected. Either way, try the next one.
        console.error(`[ai] ${name} failed:`, error);
      }
      if (chain.length > 1) console.warn(`[ai] ${name} failed, trying the next provider`);
    }
  }
  throw bestError ?? lastError;
}
