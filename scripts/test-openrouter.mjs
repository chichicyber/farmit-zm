/**
 * Checks that OpenRouter works with your key, outside the app.
 *
 *   node scripts/test-openrouter.mjs
 *
 * Reads OPENROUTER_API_KEY (and OPENROUTER_MODEL / OPENROUTER_FALLBACK_MODELS if set)
 * from the environment or from .env.local. Never prints the key.
 */
import { existsSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

// Same cleanup and model order as src/ai/llm.ts
const key = (process.env.OPENROUTER_API_KEY ?? '').trim().replace(/^["']|["']$/g, '').trim();
const primary = process.env.OPENROUTER_MODEL?.trim() || 'z-ai/glm-5.3:free';
const fallbacks = process.env.OPENROUTER_FALLBACK_MODELS
  ? process.env.OPENROUTER_FALLBACK_MODELS.split(',').map((m) => m.trim()).filter(Boolean)
  : ['openrouter/free', 'z-ai/glm-5.3-flash'];
// Same zero-data-retention routing as the app
const zdr = (process.env.OPENROUTER_ZDR || 'on').toLowerCase() !== 'off';
const routing = zdr ? { provider: { zdr: true, data_collection: 'deny' } } : {};
const models = [primary, ...fallbacks.filter((m) => m !== primary)];
// Photos use a paid zero-retention model (needs credit), as in the app
const photoPrimary = process.env.OPENROUTER_PHOTO_MODEL?.trim() || 'google/gemma-3-27b-it';
const photoFallbacks = process.env.OPENROUTER_PHOTO_FALLBACK_MODELS
  ? process.env.OPENROUTER_PHOTO_FALLBACK_MODELS.split(',').map((m) => m.trim()).filter(Boolean)
  : ['qwen/qwen4-35b-a3b'];
const photoModels = [photoPrimary, ...photoFallbacks.filter((m) => m !== photoPrimary)];

/** A 64x64 leaf-green PNG, built here so the test needs no image file. */
function testPhoto() {
  const size = 64;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, Buffer.from([60, 140, 50]))]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

async function ask(model, content) {
  const started = Date.now();
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'Farmit-ZM' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: 'You are Farm Doctor. Answer in one short sentence.' },
          { role: 'user', content },
        ],
        ...routing,
      }),
      signal: AbortSignal.timeout(60_000),
    });
    const data = await res.json().catch(() => null);
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    const error = data?.error ?? data?.choices?.[0]?.error;
    if (!res.ok || error) {
      return `FAIL ${error?.code ?? res.status} (${secs}s): ${error?.message ?? 'no details'}`;
    }
    const answer = (data?.choices?.[0]?.message?.content ?? '').trim();
    if (!answer) return `FAIL empty answer (${secs}s)`;
    return `OK (${secs}s, answered by ${data.model}): ${answer.slice(0, 100).replace(/\s+/g, ' ')}`;
  } catch (e) {
    return `FAIL could not reach OpenRouter: ${e.message}`;
  }
}

if (!key) {
  console.log('OPENROUTER_API_KEY is not set. Put it in .env.local (OPENROUTER_API_KEY=sk-or-...) and run again.');
  process.exit(1);
}
console.log(`Zero data retention: ${zdr ? 'on (only providers that store and train on nothing)' : 'OFF'}`);
console.log(`Key loaded: starts "${key.slice(0, 6)}...", ${key.length} characters`);
if (!key.startsWith('sk-or-')) console.log('  ! OpenRouter keys normally start with "sk-or-": check what was pasted');

// 1. Is the key accepted, and what are its limits?
const info = await fetch('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${key}` } })
  .then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))
  .catch((e) => ({ status: 0, body: { error: { message: e.message } } }));
if (info.status !== 200) {
  console.log(`\nKEY CHECK FAILED (${info.status}): ${info.body?.error?.message ?? 'unknown'}`);
  console.log('Create a new key at openrouter.ai/keys and paste it again with no spaces or quotes.');
  process.exit(1);
}
const d = info.body?.data ?? {};
console.log(`Key accepted. Free tier: ${d.is_free_tier ?? '?'}, used: $${d.usage ?? '?'}, limit: ${d.limit ?? 'none'}`);

// 2. Text and photo questions against each model the app would try
const question = 'My maize leaves have ragged holes and sawdust in the funnel. What is it?';
const photo = testPhoto();
console.log('\nText questions (free first, then a paid backup that needs credit):');
for (const model of models) {
  console.log(`  ${model}: ${await ask(model, question)}`);
}
console.log('\nPhoto questions (paid zero-retention models, need credit):');
for (const model of photoModels) {
  console.log(`  ${model}: ${await ask(model, [
    { type: 'image_url', image_url: { url: photo } },
    { type: 'text', text: 'What colour is this photo?' },
  ])}`);
}

console.log('\n"No endpoints found" means no zero-retention provider serves that model for that request.');
console.log('429 "rate-limited upstream" means the shared free provider is busy: retry later or rely on the paid backup.');
console.log('402 means the account has no credit yet: add some at openrouter.ai/settings/credits.');
console.log('If one model passes both tests, the app will work once deployed with the same key.');
