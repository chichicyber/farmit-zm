/**
 * Checks every free AI provider you have a key for, outside the app.
 *
 *   node scripts/test-ai.mjs
 *
 * Reads keys from the environment or .env.local: GOOGLE_GENAI_API_KEY, GROQ_API_KEY,
 * MISTRAL_API_KEY, OPENROUTER_API_KEY (and the *_MODEL overrides). Never prints a key.
 * For OpenRouter details (key limits, every backup model) use scripts/test-openrouter.mjs.
 */
import { existsSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const clean = (v) => (v ?? '').trim().replace(/^["']|["']$/g, '').trim();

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
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

const photo = testPhoto();
const QUESTION = 'My maize leaves have ragged holes and sawdust in the funnel. What is it? One sentence.';
const PHOTO_QUESTION = 'What colour is this photo? One word.';

async function timed(fn) {
  const started = Date.now();
  try {
    const answer = await fn();
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    return `OK (${secs}s): ${String(answer).slice(0, 90).replace(/\s+/g, ' ')}`;
  } catch (e) {
    return `FAIL: ${e.message}`;
  }
}

async function postJson(url, headers, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const data = await res.json().catch(() => null);
  const err = data?.error;
  if (!res.ok || err) throw new Error(`${err?.code ?? res.status} ${typeof err === 'string' ? err : err?.message ?? data?.message ?? ''}`);
  return data;
}

function compatible(url, key, model, imageAsString, extraHeaders = {}, extraBody = {}) {
  const ask = async (content) => {
    const data = await postJson(url, { Authorization: `Bearer ${key}`, ...extraHeaders }, {
      model,
      messages: [{ role: 'system', content: 'You are Farm Doctor.' }, { role: 'user', content }],
      ...extraBody,
    });
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('empty answer');
    return text;
  };
  const dataUrl = `data:image/png;base64,${photo}`;
  return {
    text: () => ask(QUESTION),
    photo: () => ask([
      { type: 'image_url', image_url: imageAsString ? dataUrl : { url: dataUrl } },
      { type: 'text', text: PHOTO_QUESTION },
    ]),
  };
}

function gemini(key, model) {
  const ask = async (parts) => {
    const data = await postJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      { 'x-goog-api-key': key },
      { contents: [{ role: 'user', parts }] }
    );
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
    if (!text) throw new Error('empty answer');
    return text;
  };
  return {
    text: () => ask([{ text: QUESTION }]),
    photo: () => ask([{ inlineData: { mimeType: 'image/png', data: photo } }, { text: PHOTO_QUESTION }]),
  };
}

const providers = [
  ['gemini', 'GOOGLE_GENAI_API_KEY', 'GEMINI_TEXT_MODEL', 'gemini-3.5-flash-lite',
    (k, m) => gemini(k, m), 'https://aistudio.google.com/apikey'],
  ['groq', 'GROQ_API_KEY', 'GROQ_MODEL', 'qwen/qwen3.6-27b',
    (k, m) => compatible('https://api.groq.com/openai/v1/chat/completions', k, m, false), 'https://console.groq.com/keys'],
  ['mistral', 'MISTRAL_API_KEY', 'MISTRAL_MODEL', 'mistral-small-latest',
    (k, m) => compatible('https://api.mistral.ai/v1/chat/completions', k, m, true), 'https://console.mistral.ai/api-keys'],
  ['openrouter', 'OPENROUTER_API_KEY', 'OPENROUTER_MODEL', 'z-ai/glm-5.3:free',
    (k, m) => compatible('https://openrouter.ai/api/v1/chat/completions', k, m, false, { 'X-Title': 'Farmit-ZM' },
      { provider: { zdr: true, data_collection: 'deny' } }), 'https://openrouter.ai/keys'],
];

let working = 0;
for (const [name, keyEnv, modelEnv, defaultModel, make, signup] of providers) {
  const key = clean(process.env[keyEnv]);
  const model = clean(process.env[modelEnv]) || defaultModel;
  console.log(`\n${name} (${model})`);
  if (!key) {
    console.log(`  skipped: ${keyEnv} is not set. Free key: ${signup}`);
    continue;
  }
  const client = make(key, model);
  const text = await timed(client.text);
  const pic = await timed(client.photo);
  console.log(`  text : ${text}`);
  console.log(`  photo: ${pic}`);
  if (text.startsWith('OK') && pic.startsWith('OK')) working++;
}

console.log(`\n${working} provider(s) passed both tests.`);
console.log(`The app tries them in this order: ${clean(process.env.AI_PROVIDER) || 'gemini'}, then any other with a key.`);
if (!working) process.exit(1);
