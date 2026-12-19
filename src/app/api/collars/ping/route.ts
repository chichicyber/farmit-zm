/**
 * POST /api/collars/ping: where tracking collars (or the gateway relaying them) send GPS fixes.
 *
 *   Authorization: Bearer <collar secret key>
 *   Content-Type: application/json
 *
 *   One fix:   { "collarId": "FC-7K2M9Q", "lat": -15.41, "lng": 28.28, "battery": 87, "at": 1766150000 }
 *   Buffered:  { "collarId": "FC-7K2M9Q", "fixes": [ { "lat": ..., "lng": ..., "at": ... }, ... ] }
 *
 * "at" is unix seconds (or ms, or ISO); omit it to mean "now". "battery" is 0-100 and optional.
 * A collar that was out of signal should send its buffered fixes in one request (up to 200).
 *
 * Replies: 200 stored, 202 accepted but the collar is not on an animal yet, 400 bad payload,
 * 401 unknown collar or wrong key, 500 server problem (the collar should keep the fixes and retry).
 */

import { NextResponse } from 'next/server';
import { ingestFixes, normaliseCollarId, parseFix } from '@/lib/collars';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_FIXES = 200;
const MAX_BODY_BYTES = 64 * 1024;

export async function POST(request: Request) {
  const auth = request.headers.get('authorization') ?? '';
  const key = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim();
  if (!key) {
    return NextResponse.json({ error: 'missing collar key' }, { status: 401 });
  }

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'payload too large' }, { status: 413 });
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: 'body must be JSON' }, { status: 400 });
  }

  const collarId = typeof body.collarId === 'string' ? normaliseCollarId(body.collarId) : '';
  if (!/^[A-Z0-9-]{4,40}$/.test(collarId)) {
    return NextResponse.json({ error: 'collarId is missing or invalid' }, { status: 400 });
  }

  const rawFixes = Array.isArray(body.fixes) ? body.fixes : [body];
  if (rawFixes.length === 0 || rawFixes.length > MAX_FIXES) {
    return NextResponse.json({ error: `send between 1 and ${MAX_FIXES} fixes` }, { status: 400 });
  }
  const now = new Date();
  const fixes = rawFixes.map((f) => parseFix(f, now)).filter((f) => f !== null);
  if (fixes.length === 0) {
    return NextResponse.json({ error: 'no valid fixes (need lat and lng)' }, { status: 400 });
  }

  try {
    const result = await ingestFixes(collarId, key, fixes);
    if (result.status === 'unauthorized') {
      return NextResponse.json({ error: 'unknown collar or wrong key' }, { status: 401 });
    }
    if (result.status === 'unlinked') {
      return NextResponse.json({ ok: true, linked: false }, { status: 202 });
    }
    return NextResponse.json({
      ok: true,
      linked: true,
      accepted: result.accepted,
      skipped: rawFixes.length - fixes.length,
      fence: result.fence,
    });
  } catch (error) {
    console.error('[collars] ingest failed:', error);
    return NextResponse.json({ error: 'server error, retry later' }, { status: 500 });
  }
}
