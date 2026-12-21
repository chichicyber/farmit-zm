'use client';

/**
 * Where each farmer's records live in Firestore, and the writes that keep crops, animals and
 * their reminders in step.
 *
 *   users/{uid}/crop_tracking/{cropId}
 *   users/{uid}/animal_tracking/{animalId}
 *   users/{uid}/reminders/{reminderId}   (cropId / animalId link a reminder to its record)
 *   users/{uid}/fields/{fieldId}         (fences the farmer drew on the map)
 *
 * An animal's lastPosition, outOfBounds and collarId are written only by the server
 * (collar fixes and collar linking), never by these helpers; firestore.rules refuses them.
 *
 * Every write stamps updatedAt (server time) and schemaVersion, and creates stamp createdAt,
 * so integrations can sync changes and migrations can find old shapes. Field reference:
 * docs/data-model.md.
 *
 * Writes are not awaited by the pages: Firestore shows a change on screen at once and sends it
 * when the network allows, so a farmer with a weak signal is not left watching a spinner.
 * Failures (a rule refusing the write, say) are reported through `onError`.
 */

import {
  Timestamp,
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { addDays } from 'date-fns';
import type { LatLng } from './geo';
import {
  ANIMALS,
  CROPS,
  FIELDS,
  REMINDERS,
  SCHEMA_VERSION,
  USERS,
  type ReminderCategory,
  type ReminderKind,
  type ReminderPriority,
} from './schema';

export { ANIMALS, CROPS, FIELDS, REMINDERS };
export type { ReminderCategory, ReminderPriority };

/** Stamped on every create: when, and in which shape, the record was written. */
function created() {
  return { createdAt: serverTimestamp(), updatedAt: serverTimestamp(), schemaVersion: SCHEMA_VERSION };
}

/** Stamped on every update, so integrations can sync "what changed since". */
function touched() {
  return { updatedAt: serverTimestamp(), schemaVersion: SCHEMA_VERSION };
}

const col = (db: Firestore, uid: string, name: string) => collection(db, USERS, uid, name);
const ref = (db: Firestore, uid: string, name: string, id: string) => doc(db, USERS, uid, name, id);

export type CropRecord = {
  id: string;
  cropType: string;
  plantingDate: Timestamp;
  expectedHarvestDate: Timestamp;
  growthStage: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  schemaVersion?: number;
};

export type AnimalRecord = {
  id: string;
  tagId: string;
  animalType: string;
  healthStatus: string;
  nextVaccinationDate: Timestamp;
  feedingSchedule?: string;
  locationLatitude?: number | null;
  locationLongitude?: number | null;
  /** The field this animal should stay in; empty means "any of my fields". */
  fieldId?: string | null;
  /** Set by the server when a collar is linked. */
  collarId?: string | null;
  /** Latest collar fix, written by the server. */
  lastPosition?: { lat: number; lng: number; at: Timestamp; battery?: number | null } | null;
  /** Set by the server when the latest collar fix was outside the animal's fence. */
  outOfBounds?: boolean;
  /** Server bookkeeping: a low-battery reminder has been raised for the current collar. */
  lowBatteryAlerted?: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  schemaVersion?: number;
};

export type FieldRecord = {
  id: string;
  name: string;
  points: LatLng[];
  color?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  schemaVersion?: number;
};

/**
 * Where the animal is now: the collar's latest fix when there is one, otherwise the location
 * typed in by hand. `live` tells the two apart.
 */
export function animalPosition(a: AnimalRecord): { lat: number; lng: number; at: Date | null; live: boolean } | null {
  if (a.lastPosition && typeof a.lastPosition.lat === 'number' && typeof a.lastPosition.lng === 'number') {
    return { lat: a.lastPosition.lat, lng: a.lastPosition.lng, at: toDate(a.lastPosition.at), live: true };
  }
  if (typeof a.locationLatitude === 'number' && typeof a.locationLongitude === 'number') {
    return { lat: a.locationLatitude, lng: a.locationLongitude, at: null, live: false };
  }
  return null;
}

export type ReminderRecord = {
  id: string;
  task: string;
  dueDate: Timestamp;
  category: ReminderCategory;
  priority: ReminderPriority;
  isCompleted: boolean;
  createdAt?: Timestamp;
  completedAt?: Timestamp | null;
  updatedAt?: Timestamp;
  schemaVersion?: number;
  cropId?: string;
  animalId?: string;
  /** Set on alerts the server raised (left its field, low collar battery). */
  kind?: ReminderKind;
};

/** A stored date as a Date: Timestamps, ISO strings (older records) and Dates are all accepted. */
export function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value);
    return isNaN(date.getTime()) ? null : date;
  }
  if (typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  return null;
}

/** "yyyy-mm-dd" from a date input, as a Timestamp at local midday (so time zones never shift the day). */
export function dateInputToTimestamp(value: string): Timestamp {
  const [y, m, d] = value.split('-').map(Number);
  return Timestamp.fromDate(new Date(y, m - 1, d, 12));
}

/** The field-work milestones shown for a crop, counted from its planting date. */
export function cropTasks(plantingDate: Date) {
  return [
    { key: 'weed', days: 14, date: addDays(plantingDate, 14) },
    { key: 'fertilize', days: 28, date: addDays(plantingDate, 28) },
    { key: 'scout', days: 42, date: addDays(plantingDate, 42) },
  ] as const;
}

type CropInput = Omit<CropRecord, 'id' | 'createdAt' | 'updatedAt' | 'schemaVersion'>;
type AnimalInput = Omit<
  AnimalRecord,
  'id' | 'collarId' | 'lastPosition' | 'outOfBounds' | 'lowBatteryAlerted' | 'createdAt' | 'updatedAt' | 'schemaVersion'
>;
type ReminderInput = Omit<ReminderRecord, 'id' | 'isCompleted' | 'createdAt' | 'completedAt' | 'updatedAt' | 'schemaVersion' | 'kind'>;

/** Task names for the reminders made automatically; the page passes them in its own language. */
export type CropReminderText = {
  weed: (crop: string) => string;
  fertilize: (crop: string) => string;
  scout: (crop: string) => string;
  harvest: (crop: string) => string;
};

type OnError = (error: unknown) => void;

function report(promise: Promise<unknown>, onError: OnError) {
  promise.catch((error) => {
    console.error('[farm-data] write failed:', error);
    onError(error);
  });
}

function reminderData(input: ReminderInput) {
  // Firestore refuses undefined fields, so links are only written when present.
  const data: Record<string, unknown> = {
    task: input.task,
    dueDate: input.dueDate,
    category: input.category,
    priority: input.priority,
    isCompleted: false,
    ...created(),
  };
  if (input.cropId) data.cropId = input.cropId;
  if (input.animalId) data.animalId = input.animalId;
  return data;
}

function cropReminders(cropId: string, crop: CropInput, text: CropReminderText): ReminderInput[] {
  const planted = crop.plantingDate.toDate();
  const now = new Date();
  const reminders: ReminderInput[] = cropTasks(planted)
    .filter((task) => task.date >= now)
    .map((task) => ({
      task: text[task.key](crop.cropType),
      dueDate: Timestamp.fromDate(task.date),
      category: 'Crops',
      priority: task.key === 'fertilize' ? 'High' : 'Medium',
      cropId,
    }));
  if (crop.expectedHarvestDate.toDate() >= now) {
    reminders.push({
      task: text.harvest(crop.cropType),
      dueDate: crop.expectedHarvestDate,
      category: 'Crops',
      priority: 'High',
      cropId,
    });
  }
  return reminders;
}

/** Open (not yet done) reminders linked to a crop or animal. */
async function openLinkedReminders(db: Firestore, uid: string, field: 'cropId' | 'animalId', id: string) {
  const snapshot = await getDocs(
    query(col(db, uid, REMINDERS), where(field, '==', id))
  );
  return snapshot.docs.filter((d) => d.data().isCompleted !== true);
}

// ---------------------------------------------------------------------------------------------
// Crops
// ---------------------------------------------------------------------------------------------

/** Saves a crop with reminders for weeding, fertilizing, scouting and harvest (future dates only). */
export function addCrop(db: Firestore, uid: string, crop: CropInput, text: CropReminderText, onError: OnError) {
  const batch = writeBatch(db);
  const cropRef = doc(col(db, uid, CROPS));
  batch.set(cropRef, { ...crop, ...created() });
  for (const reminder of cropReminders(cropRef.id, crop, text)) {
    batch.set(doc(col(db, uid, REMINDERS)), reminderData(reminder));
  }
  report(batch.commit(), onError);
}

/** Updates a crop; its open reminders are rebuilt so they follow new dates or a new name. */
export function updateCrop(
  db: Firestore,
  uid: string,
  cropId: string,
  crop: CropInput,
  text: CropReminderText,
  onError: OnError
) {
  report(
    (async () => {
      const stale = await openLinkedReminders(db, uid, 'cropId', cropId);
      const batch = writeBatch(db);
      batch.update(ref(db, uid, CROPS, cropId), { ...crop, ...touched() });
      stale.forEach((d) => batch.delete(d.ref));
      for (const reminder of cropReminders(cropId, crop, text)) {
        batch.set(doc(col(db, uid, REMINDERS)), reminderData(reminder));
      }
      await batch.commit();
    })(),
    onError
  );
}

/** Deletes a crop and its open reminders (finished ones stay as history). */
export function deleteCrop(db: Firestore, uid: string, cropId: string, onError: OnError) {
  report(
    (async () => {
      const stale = await openLinkedReminders(db, uid, 'cropId', cropId);
      const batch = writeBatch(db);
      batch.delete(ref(db, uid, CROPS, cropId));
      stale.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    })(),
    onError
  );
}

// ---------------------------------------------------------------------------------------------
// Animals
// ---------------------------------------------------------------------------------------------

function animalData(animal: AnimalInput) {
  return {
    tagId: animal.tagId,
    animalType: animal.animalType,
    healthStatus: animal.healthStatus,
    nextVaccinationDate: animal.nextVaccinationDate,
    feedingSchedule: animal.feedingSchedule ?? '',
    locationLatitude: animal.locationLatitude ?? null,
    locationLongitude: animal.locationLongitude ?? null,
    fieldId: animal.fieldId || null,
  };
}

function vaccinationReminder(animalId: string, animal: AnimalInput, task: string): ReminderInput | null {
  if (animal.nextVaccinationDate.toDate() < new Date(new Date().setHours(0, 0, 0, 0))) return null;
  return {
    task,
    dueDate: animal.nextVaccinationDate,
    category: 'Animals',
    priority: 'High',
    animalId,
  };
}

/** Saves an animal with a reminder for its next vaccination. */
export function addAnimal(db: Firestore, uid: string, animal: AnimalInput, vaccinationTask: string, onError: OnError) {
  const batch = writeBatch(db);
  const animalRef = doc(col(db, uid, ANIMALS));
  batch.set(animalRef, { ...animalData(animal), ...created() });
  const reminder = vaccinationReminder(animalRef.id, animal, vaccinationTask);
  if (reminder) batch.set(doc(col(db, uid, REMINDERS)), reminderData(reminder));
  report(batch.commit(), onError);
}

/** Updates an animal; its open vaccination reminder moves to the new date. */
export function updateAnimal(
  db: Firestore,
  uid: string,
  animalId: string,
  animal: AnimalInput,
  vaccinationTask: string,
  onError: OnError
) {
  report(
    (async () => {
      const stale = await openLinkedReminders(db, uid, 'animalId', animalId);
      const batch = writeBatch(db);
      batch.update(ref(db, uid, ANIMALS, animalId), { ...animalData(animal), ...touched() });
      stale.forEach((d) => batch.delete(d.ref));
      const reminder = vaccinationReminder(animalId, animal, vaccinationTask);
      if (reminder) batch.set(doc(col(db, uid, REMINDERS)), reminderData(reminder));
      await batch.commit();
    })(),
    onError
  );
}

/** Deletes an animal and its open reminders. */
export function deleteAnimal(db: Firestore, uid: string, animalId: string, onError: OnError) {
  report(
    (async () => {
      const stale = await openLinkedReminders(db, uid, 'animalId', animalId);
      const batch = writeBatch(db);
      batch.delete(ref(db, uid, ANIMALS, animalId));
      stale.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    })(),
    onError
  );
}

// ---------------------------------------------------------------------------------------------
// Reminders
// ---------------------------------------------------------------------------------------------

export function addReminder(db: Firestore, uid: string, reminder: ReminderInput, onError: OnError) {
  const batch = writeBatch(db);
  batch.set(doc(col(db, uid, REMINDERS)), reminderData(reminder));
  report(batch.commit(), onError);
}

export function completeReminder(db: Firestore, uid: string, reminderId: string, onError: OnError) {
  const batch = writeBatch(db);
  batch.update(ref(db, uid, REMINDERS, reminderId), {
    isCompleted: true,
    completedAt: serverTimestamp(),
    ...touched(),
  });
  report(batch.commit(), onError);
}

export function deleteReminder(db: Firestore, uid: string, reminderId: string, onError: OnError) {
  const batch = writeBatch(db);
  batch.delete(ref(db, uid, REMINDERS, reminderId));
  report(batch.commit(), onError);
}

// ---------------------------------------------------------------------------------------------
// Fields (geofences)
// ---------------------------------------------------------------------------------------------

export const FIELD_COLORS = ['#2e7d32', '#1565c0', '#e07a5f', '#6a1b9a', '#f9a825', '#00838f'];

type FieldInput = { name: string; points: LatLng[]; color?: string };

function fieldData(field: FieldInput) {
  return {
    name: field.name.trim(),
    // Rounded to ~1 cm: keeps documents small without moving a fence.
    points: field.points.map((p) => ({ lat: +p.lat.toFixed(7), lng: +p.lng.toFixed(7) })),
    color: field.color ?? FIELD_COLORS[0],
  };
}

export function addField(db: Firestore, uid: string, field: FieldInput, onError: OnError): string {
  const batch = writeBatch(db);
  const fieldRef = doc(col(db, uid, FIELDS));
  batch.set(fieldRef, { ...fieldData(field), ...created() });
  report(batch.commit(), onError);
  return fieldRef.id;
}

export function updateField(db: Firestore, uid: string, fieldId: string, field: FieldInput, onError: OnError) {
  const batch = writeBatch(db);
  batch.update(ref(db, uid, FIELDS, fieldId), { ...fieldData(field), ...touched() });
  report(batch.commit(), onError);
}

/** Deletes a field; animals assigned to it fall back to "any of my fields". */
export function deleteField(db: Firestore, uid: string, fieldId: string, onError: OnError) {
  report(
    (async () => {
      const assigned = await getDocs(
        query(col(db, uid, ANIMALS), where('fieldId', '==', fieldId))
      );
      const batch = writeBatch(db);
      batch.delete(ref(db, uid, FIELDS, fieldId));
      assigned.docs.forEach((d) => batch.update(d.ref, { fieldId: null, ...touched() }));
      await batch.commit();
    })(),
    onError
  );
}
