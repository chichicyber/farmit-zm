/**
 * @fileOverview Authentication guard for AI server actions.
 *
 * Verifies the Firebase ID token the client sends with each AI request,
 * following Firebase's documented checks for verifying ID tokens without the
 * Admin SDK (https://firebase.google.com/docs/auth/admin/verify-id-tokens):
 * RS256 signature against Google's published certificates, plus the
 * aud / iss / exp / iat / auth_time / sub claims. Uses only Node's built-in
 * crypto, so it adds no dependencies.
 *
 * This file deliberately has NO 'use server' directive: it is a server-side
 * helper, not an action the browser should be able to call directly.
 */

import { createPublicKey, verify, type KeyObject } from 'crypto';
import firebaseConfig from '../../firebase-applet-config.json';

const PROJECT_ID: string = firebaseConfig.projectId;
const CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const CLOCK_SKEW_SECONDS = 300;

let certCache: { keys: Map<string, KeyObject>; expiresAt: number } | null = null;

/** Google's signing certificates, cached for as long as Cache-Control allows. */
async function getSigningKeys(): Promise<Map<string, KeyObject>> {
  if (certCache && Date.now() < certCache.expiresAt) {
    return certCache.keys;
  }
  const response = await fetch(CERTS_URL, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Could not fetch token signing certificates (${response.status})`);
  }
  const certs = (await response.json()) as Record<string, string>;
  const keys = new Map<string, KeyObject>();
  for (const [kid, pem] of Object.entries(certs)) {
    keys.set(kid, createPublicKey(pem));
  }
  const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1] ?? 3600);
  certCache = { keys, expiresAt: Date.now() + maxAge * 1000 };
  return keys;
}

function decodeSegment(segment: string): any {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
}

/** Returns the uid if the token is a valid Firebase ID token for this project; throws otherwise. */
async function verifyIdToken(idToken: string): Promise<string> {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed token');
  const [headerB64, payloadB64, signatureB64] = parts;

  const header = decodeSegment(headerB64);
  const payload = decodeSegment(payloadB64);

  if (header.alg !== 'RS256') throw new Error('Unexpected token algorithm');

  let key = (await getSigningKeys()).get(header.kid);
  if (!key) {
    // Google may have rotated keys since we cached them: refresh once.
    certCache = null;
    key = (await getSigningKeys()).get(header.kid);
  }
  if (!key) throw new Error('Unknown token signing key');

  const signatureValid = verify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`),
    key,
    Buffer.from(signatureB64, 'base64url')
  );
  if (!signatureValid) throw new Error('Invalid token signature');

  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== PROJECT_ID) throw new Error('Token is for another project');
  if (payload.iss !== `https://securetoken.google.com/${PROJECT_ID}`) throw new Error('Unexpected token issuer');
  if (typeof payload.exp !== 'number' || payload.exp <= now) throw new Error('Token expired');
  if (typeof payload.iat !== 'number' || payload.iat > now + CLOCK_SKEW_SECONDS) throw new Error('Token issued in the future');
  if (typeof payload.auth_time !== 'number' || payload.auth_time > now + CLOCK_SKEW_SECONDS) throw new Error('Invalid auth time');
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) throw new Error('Invalid token subject');

  return payload.sub;
}

/**
 * Throws unless idToken is a valid, unexpired Firebase ID token.
 * Returns the signed-in user's uid.
 */
export async function ensureAuthenticated(idToken: string | undefined): Promise<string> {
  if (!idToken) {
    throw new Error('You must be signed in to use this feature.');
  }
  try {
    return await verifyIdToken(idToken);
  } catch (error) {
    console.error('[auth-guard] ID token verification failed:', error);
    throw new Error('Your session has expired. Please sign in again.');
  }
}
