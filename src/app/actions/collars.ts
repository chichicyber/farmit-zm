'use server';

/**
 * Linking a tracking collar to one of the farmer's animals. The farmer types the collar ID and
 * the claim code from its label; without the code nobody can attach (and follow) someone
 * else's collar.
 */

import { FieldValue } from 'firebase-admin/firestore';
import { ensureAuthenticated } from '@/ai/auth-guard';
import { adminDb } from '@/lib/firebase-admin';
import { matchesHash, normaliseClaimCode, normaliseCollarId, serverStamp } from '@/lib/collars';
import { ANIMALS, COLLARS, USERS } from '@/lib/schema';

export type CollarActionResult = { ok: true } | { ok: false; error: string };

const GENERIC = 'Could not update the collar. Please try again.';

export async function linkCollar(
  idToken: string,
  rawCollarId: string,
  rawClaimCode: string,
  animalId: string
): Promise<CollarActionResult> {
  let uid: string;
  try {
    uid = await ensureAuthenticated(idToken);
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }

  const collarId = normaliseCollarId(rawCollarId ?? '');
  const claimCode = normaliseClaimCode(rawClaimCode ?? '');
  if (!collarId || !claimCode || !animalId) {
    return { ok: false, error: 'Enter the collar ID and the claim code from its label.' };
  }

  const db = adminDb();
  const collarRef = db.collection(COLLARS).doc(collarId);
  const animals = db.collection(USERS).doc(uid).collection(ANIMALS);
  const animalRef = animals.doc(animalId);

  try {
    return await db.runTransaction(async (tx) => {
      const [collar, animal] = await Promise.all([tx.get(collarRef), tx.get(animalRef)]);
      // Same message for "no such collar" and "wrong code", so IDs cannot be probed.
      if (!collar.exists || !matchesHash(claimCode, collar.get('claimCodeHash'))) {
        return { ok: false, error: 'That collar ID and claim code do not match.' } as const;
      }
      const owner = collar.get('ownerUid');
      if (owner && owner !== uid) {
        return { ok: false, error: 'This collar is registered to another farmer.' } as const;
      }
      if (!animal.exists) {
        return { ok: false, error: 'That animal no longer exists.' } as const;
      }

      // The collar moves from the animal it was on; the animal drops the collar it had.
      const previousAnimalId: string | null = collar.get('animalId') ?? null;
      const previousCollarId: string | null = animal.get('collarId') ?? null;

      if (previousAnimalId && previousAnimalId !== animalId) {
        const prev = await tx.get(animals.doc(previousAnimalId));
        if (prev.exists) tx.update(prev.ref, { collarId: null, lastPosition: null, outOfBounds: false, ...serverStamp() });
      }
      if (previousCollarId && previousCollarId !== collarId) {
        tx.update(db.collection(COLLARS).doc(previousCollarId), { animalId: null, updatedAt: FieldValue.serverTimestamp() });
      }

      tx.update(collarRef, {
        ownerUid: uid,
        animalId,
        linkedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.update(animalRef, {
        collarId,
        lastPosition: null,
        outOfBounds: false,
        lowBatteryAlerted: false,
        ...serverStamp(),
      });
      return { ok: true } as const;
    });
  } catch (error) {
    console.error('[collars] link failed:', error);
    return { ok: false, error: GENERIC };
  }
}

/** Takes the collar off an animal. The farmer keeps the collar and can put it on another animal. */
export async function unlinkCollar(idToken: string, animalId: string): Promise<CollarActionResult> {
  let uid: string;
  try {
    uid = await ensureAuthenticated(idToken);
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }

  const db = adminDb();
  const animalRef = db.collection(USERS).doc(uid).collection(ANIMALS).doc(animalId);
  try {
    await db.runTransaction(async (tx) => {
      const animal = await tx.get(animalRef);
      const collarId: string | null = animal.exists ? animal.get('collarId') ?? null : null;
      if (!collarId) return;
      const collarRef = db.collection(COLLARS).doc(collarId);
      const collar = await tx.get(collarRef);
      if (collar.exists && collar.get('ownerUid') === uid) {
        tx.update(collarRef, { animalId: null, updatedAt: FieldValue.serverTimestamp() });
      }
      tx.update(animalRef, { collarId: null, lastPosition: null, outOfBounds: false, ...serverStamp() });
    });
    return { ok: true };
  } catch (error) {
    console.error('[collars] unlink failed:', error);
    return { ok: false, error: GENERIC };
  }
}
