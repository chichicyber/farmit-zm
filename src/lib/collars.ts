/**
 * Server-side logic for GPS tracking collars.
 *
 * Every collar is registered ahead of time (scripts/provision-collar.mjs) as collars/{collarId}:
 *   keyHash        sha256 of the secret key flashed into the collar; it signs every upload with it
 *   claimCodeHash  sha256 of the claim code printed on the collar's label; a farmer needs it to link
 *   ownerUid       the farmer who linked it (null until claimed)
 *   animalId       the animal wearing it (null when not on an animal)
 *   lastSeenAt     when the collar last uploaded; battery its last reported charge
 *
 * Fixes are stored under users/{uid}/animal_tracking/{animalId}/positions with an expireAt
 * date (POSITION_RETENTION_DAYS ahead) for a Firestore TTL policy to clear old history.
 *
 * Only the server reads or writes collars/*: the Firestore rules refuse all client access.
 */

import { createHash, timingSafeEqual } from 'crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from './firebase-admin';
import { fenceStatus, isValidLatLng, type LatLng } from './geo';
import {
  ANIMALS,
  COLLARS,
  FIELDS,
  POSITIONS,
  POSITION_RETENTION_DAYS,
  REMINDERS,
  SCHEMA_VERSION,
  USERS,
} from './schema';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Bookkeeping stamped on every document the server writes for a farmer. */
export function serverStamp() {
  return { updatedAt: FieldValue.serverTimestamp(), schemaVersion: SCHEMA_VERSION };
}

export const LOW_BATTERY_PERCENT = 20;
/** Fixes older than this are kept in history but never become the "current" position. */
const MAX_FIX_AGE_MS = 7 * DAY_MS;

export function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Constant-time comparison of a secret against its stored hash. */
export function matchesHash(secret: string, storedHash: unknown): boolean {
  if (typeof storedHash !== 'string' || storedHash.length !== 64) return false;
  const a = Buffer.from(sha256(secret), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Collar IDs are printed on labels and typed by farmers: compare them case- and space-insensitively. */
export function normaliseCollarId(id: string): string {
  return id.trim().toUpperCase().replace(/\s+/g, '');
}

export function normaliseClaimCode(code: string): string {
  return code.trim().toUpperCase().replace(/[\s-]+/g, '');
}

export type Fix = LatLng & { at: Date; battery?: number | null };

type IngestResult =
  | { status: 'stored'; accepted: number; fence: string }
  | { status: 'unlinked' }
  | { status: 'unauthorized' };

/**
 * Records fixes from one collar: history, the animal's current position, fence status, and
 * alert reminders when the animal leaves its field or the battery runs low.
 */
export async function ingestFixes(collarId: string, key: string, fixes: Fix[]): Promise<IngestResult> {
  const db = adminDb();
  const collarRef = db.collection(COLLARS).doc(collarId);
  const collarSnap = await collarRef.get();
  if (!collarSnap.exists || !matchesHash(key, collarSnap.get('keyHash'))) {
    return { status: 'unauthorized' };
  }

  const ownerUid: string | null = collarSnap.get('ownerUid') ?? null;
  const animalId: string | null = collarSnap.get('animalId') ?? null;
  const latest = fixes.reduce((a, b) => (b.at > a.at ? b : a));
  const battery = [...fixes].reverse().find((f) => typeof f.battery === 'number')?.battery ?? null;

  await collarRef.update({
    lastSeenAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    ...(battery !== null ? { battery } : {}),
  });

  if (!ownerUid || !animalId) return { status: 'unlinked' };

  const animalRef = db.collection(USERS).doc(ownerUid).collection(ANIMALS).doc(animalId);
  const [animalSnap, fieldsSnap] = await Promise.all([
    animalRef.get(),
    db.collection(USERS).doc(ownerUid).collection(FIELDS).get(),
  ]);

  // The animal was deleted in the app: free the collar so it can go on another animal.
  if (!animalSnap.exists || animalSnap.get('collarId') !== collarId) {
    await collarRef.update({ animalId: null, updatedAt: FieldValue.serverTimestamp() });
    return { status: 'unlinked' };
  }

  const batch = db.batch();
  const positions = animalRef.collection(POSITIONS);
  for (const fix of fixes) {
    batch.set(positions.doc(), {
      lat: fix.lat,
      lng: fix.lng,
      at: Timestamp.fromDate(fix.at),
      battery: fix.battery ?? null,
      collarId,
      receivedAt: FieldValue.serverTimestamp(),
      expireAt: Timestamp.fromMillis(fix.at.getTime() + POSITION_RETENTION_DAYS * DAY_MS),
      schemaVersion: SCHEMA_VERSION,
    });
  }

  const fields = fieldsSnap.docs.map((d) => ({ id: d.id, points: (d.get('points') ?? []) as LatLng[] }));
  const fence = fenceStatus(latest, fields, animalSnap.get('fieldId'));

  const previousAt: Timestamp | undefined = animalSnap.get('lastPosition.at');
  const isNewest = !previousAt || latest.at.getTime() > previousAt.toMillis();
  const isRecent = Date.now() - latest.at.getTime() < MAX_FIX_AGE_MS;

  if (isNewest && isRecent) {
    const tagId: string = animalSnap.get('tagId') ?? animalId;
    const wasOut = animalSnap.get('outOfBounds') === true;
    const isOut = fence === 'outside';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Admin SDK update payload
    const update: Record<string, any> = {
      lastPosition: {
        lat: latest.lat,
        lng: latest.lng,
        at: Timestamp.fromDate(latest.at),
        battery,
      },
      outOfBounds: isOut,
      ...serverStamp(),
    };

    const reminders = db.collection(USERS).doc(ownerUid).collection(REMINDERS);
    if (isOut && !wasOut) {
      batch.set(reminders.doc(), {
        task: `${tagId} has left its field. Check the animal map.`,
        dueDate: Timestamp.now(),
        category: 'Animals',
        priority: 'High',
        isCompleted: false,
        createdAt: FieldValue.serverTimestamp(),
        ...serverStamp(),
        animalId,
        kind: 'geofence',
      });
    }

    const lowBatteryAlerted = animalSnap.get('lowBatteryAlerted') === true;
    if (battery !== null && battery <= LOW_BATTERY_PERCENT && !lowBatteryAlerted) {
      batch.set(reminders.doc(), {
        task: `Charge or replace the collar battery on ${tagId} (${Math.round(battery)}%).`,
        dueDate: Timestamp.now(),
        category: 'Animals',
        priority: 'Medium',
        isCompleted: false,
        createdAt: FieldValue.serverTimestamp(),
        ...serverStamp(),
        animalId,
        kind: 'battery',
      });
      update.lowBatteryAlerted = true;
    } else if (battery !== null && battery > LOW_BATTERY_PERCENT + 10 && lowBatteryAlerted) {
      update.lowBatteryAlerted = false;
    }

    batch.update(animalRef, update);
  }

  await batch.commit();
  return { status: 'stored', accepted: fixes.length, fence };
}

/** Parses one fix from a collar payload; returns null when it is unusable. */
export function parseFix(raw: unknown, now = new Date()): Fix | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const lat = Number(r.lat);
  const lng = Number(r.lng ?? r.lon);
  if (!isValidLatLng({ lat, lng })) return null;

  // "at": unix seconds, unix milliseconds or an ISO string; missing means "now".
  let at = now;
  if (typeof r.at === 'number') at = new Date(r.at < 1e12 ? r.at * 1000 : r.at);
  else if (typeof r.at === 'string') at = new Date(r.at);
  if (isNaN(at.getTime())) return null;
  // A collar clock running ahead must not push a fix into the future.
  if (at.getTime() > now.getTime() + 5 * 60 * 1000) at = now;

  const batteryRaw = r.battery ?? r.bat;
  const battery = batteryRaw === undefined || batteryRaw === null ? null : Number(batteryRaw);
  return {
    lat,
    lng,
    at,
    battery: battery !== null && Number.isFinite(battery) ? Math.max(0, Math.min(100, battery)) : null,
  };
}
