/**
 * Tests for firestore.rules, run in the Firestore emulator:
 *
 *   npm run test:rules
 *
 * Each test writes the way the app does (src/lib/farm-data.ts, signup, Farm Doctor), or the
 * way an attacker with a valid sign-in might, and checks the rules allow or refuse it.
 */

import { after, before, beforeEach, describe, test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const ALICE = 'alice';
const BOB = 'bob';
const ADMIN = 'admin-user';
const stamp = () => ({ createdAt: serverTimestamp(), updatedAt: serverTimestamp(), schemaVersion: 1 });
const touch = () => ({ updatedAt: serverTimestamp(), schemaVersion: 1 });
const day = (offset) => Timestamp.fromMillis(Date.now() + offset * 86400000);

let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-farmit',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});

after(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  // Seed profiles and one record each, bypassing the rules.
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users', ALICE), { uid: ALICE, firstName: 'Alice', lastName: 'B', email: 'a@x.zm', role: 'farmer' });
    await setDoc(doc(db, 'users', BOB), { uid: BOB, firstName: 'Bob', lastName: 'C', email: 'b@x.zm', role: 'farmer' });
    await setDoc(doc(db, 'users', ADMIN), { uid: ADMIN, firstName: 'Ad', lastName: 'Min', email: 'admin@x.zm', role: 'admin' });
    await setDoc(doc(db, 'users', ALICE, 'animal_tracking', 'cow1'), {
      tagId: 'COW-1', animalType: 'Cattle', healthStatus: 'Healthy', nextVaccinationDate: day(30),
      collarId: 'FC-AAAAAA', outOfBounds: false,
      // An older record with a field the rules no longer list: still editable.
      legacyField: 'kept',
    });
    await setDoc(doc(db, 'users', ALICE, 'animal_tracking', 'cow1', 'positions', 'p1'), { lat: -15.4, lng: 28.3, at: day(0) });
    await setDoc(doc(db, 'users', ALICE, 'reminders', 'r1'), {
      task: 'Weed maize', dueDate: day(3), category: 'Crops', priority: 'Medium', isCompleted: false,
    });
    await setDoc(doc(db, 'collars', 'FC-AAAAAA'), { keyHash: 'x', claimCodeHash: 'y', ownerUid: ALICE });
  });
});

const as = (uid, token = {}) => env.authenticatedContext(uid, token).firestore();
const anon = () => env.unauthenticatedContext().firestore();

describe('user profiles', () => {
  const profile = (uid, role) => ({ uid, firstName: 'New', lastName: 'Farmer', email: 'n@x.zm', role, ...stamp() });

  test('a farmer signs up as a farmer', async () => {
    await assertSucceeds(setDoc(doc(as('newbie'), 'users', 'newbie'), profile('newbie', 'farmer')));
  });

  test('nobody can sign themselves up as an admin', async () => {
    await assertFails(setDoc(doc(as('newbie'), 'users', 'newbie'), profile('newbie', 'admin')));
  });

  test('a profile cannot claim another uid or carry unknown fields', async () => {
    await assertFails(setDoc(doc(as('newbie'), 'users', 'newbie'), profile('someone-else', 'farmer')));
    await assertFails(setDoc(doc(as('newbie'), 'users', 'newbie'), { ...profile('newbie', 'farmer'), isAdmin: true }));
  });

  test('a farmer edits their name but cannot promote themselves', async () => {
    const db = as(ALICE);
    await assertSucceeds(updateDoc(doc(db, 'users', ALICE), { firstName: 'Alicia', ...touch() }));
    await assertFails(updateDoc(doc(db, 'users', ALICE), { role: 'admin' }));
    await assertFails(updateDoc(doc(db, 'users', ALICE), { email: 'other@x.zm' }));
  });

  test('farmers cannot read each other or list users; admins can', async () => {
    await assertFails(getDoc(doc(as(BOB), 'users', ALICE)));
    await assertFails(getDocs(collection(as(ALICE), 'users')));
    await assertSucceeds(getDocs(collection(as(ADMIN), 'users')));
    await assertSucceeds(getDocs(collection(as('claims-admin', { admin: true }), 'users')));
  });

  test('an admin can create a user and grant admin', async () => {
    await assertSucceeds(setDoc(doc(as(ADMIN), 'users', 'staff'), profile('staff', 'admin')));
    await assertSucceeds(updateDoc(doc(as(ADMIN), 'users', BOB), { role: 'student' }));
  });

  test('profiles are never deleted from the app', async () => {
    await assertFails(deleteDoc(doc(as(ALICE), 'users', ALICE)));
  });
});

describe('crops', () => {
  const crop = (overrides = {}) => ({
    cropType: 'Maize', growthStage: 'Planting', plantingDate: day(0), expectedHarvestDate: day(120),
    ...stamp(), ...overrides,
  });

  test('the owner adds, edits and deletes a crop', async () => {
    const db = as(ALICE);
    const ref = doc(db, 'users', ALICE, 'crop_tracking', 'c1');
    await assertSucceeds(setDoc(ref, crop()));
    await assertSucceeds(updateDoc(ref, { growthStage: 'Vegetative', ...touch() }));
    await assertSucceeds(deleteDoc(ref));
  });

  test("another farmer cannot touch Alice's crops", async () => {
    await assertFails(setDoc(doc(as(BOB), 'users', ALICE, 'crop_tracking', 'c1'), crop()));
    await assertFails(getDocs(collection(as(BOB), 'users', ALICE, 'crop_tracking')));
    await assertFails(getDocs(collection(anon(), 'users', ALICE, 'crop_tracking')));
  });

  test('bad crop data is refused', async () => {
    const ref = doc(as(ALICE), 'users', ALICE, 'crop_tracking', 'c1');
    await assertFails(setDoc(ref, crop({ expectedHarvestDate: day(-10) })), 'harvest before planting');
    await assertFails(setDoc(ref, crop({ plantingDate: '2026-01-01' })), 'date as text');
    await assertFails(setDoc(ref, crop({ cropType: '' })), 'empty name');
    await assertFails(setDoc(ref, crop({ cropType: 'x'.repeat(81) })), 'name too long');
    await assertFails(setDoc(ref, crop({ hacked: true })), 'unknown field');
    await assertFails(setDoc(ref, crop({ createdAt: day(-100) })), 'back-dated createdAt');
    await assertFails(setDoc(ref, crop({ updatedAt: day(-100) })), 'fake updatedAt');
  });
});

describe('animals', () => {
  const animal = (overrides = {}) => ({
    tagId: 'GOAT-7', animalType: 'Goat', healthStatus: 'Healthy', nextVaccinationDate: day(10),
    feedingSchedule: '', locationLatitude: null, locationLongitude: null, fieldId: null,
    ...stamp(), ...overrides,
  });

  test('the owner adds and edits an animal the way the app does', async () => {
    const db = as(ALICE);
    await assertSucceeds(setDoc(doc(db, 'users', ALICE, 'animal_tracking', 'g1'), animal()));
    await assertSucceeds(updateDoc(doc(db, 'users', ALICE, 'animal_tracking', 'cow1'), {
      tagId: 'COW-1', animalType: 'Cattle', healthStatus: 'Sick', nextVaccinationDate: day(5),
      feedingSchedule: 'Twice a day', locationLatitude: -15.41, locationLongitude: 28.28, fieldId: 'f1',
      ...touch(),
    }));
  });

  test('the app cannot write collar-owned fields', async () => {
    const db = as(ALICE);
    const cow = doc(db, 'users', ALICE, 'animal_tracking', 'cow1');
    await assertFails(updateDoc(cow, { lastPosition: { lat: 0, lng: 0, at: day(0) } }));
    await assertFails(updateDoc(cow, { outOfBounds: true }));
    await assertFails(updateDoc(cow, { collarId: 'FC-BBBBBB' }));
    await assertFails(setDoc(doc(db, 'users', ALICE, 'animal_tracking', 'g2'), animal({ collarId: 'FC-BBBBBB' })));
  });

  test('coordinates must be on the globe', async () => {
    const ref = doc(as(ALICE), 'users', ALICE, 'animal_tracking', 'g1');
    await assertFails(setDoc(ref, animal({ locationLatitude: 91, locationLongitude: 28 })));
    await assertFails(setDoc(ref, animal({ locationLatitude: -15, locationLongitude: 'east' })));
  });

  test('collar history is readable by the owner and written only by the server', async () => {
    const positions = collection(as(ALICE), 'users', ALICE, 'animal_tracking', 'cow1', 'positions');
    await assertSucceeds(getDocs(positions));
    await assertFails(addDoc(positions, { lat: 1, lng: 1, at: day(0) }));
    await assertFails(getDocs(collection(as(BOB), 'users', ALICE, 'animal_tracking', 'cow1', 'positions')));
  });
});

describe('reminders', () => {
  const reminder = (overrides = {}) => ({
    task: 'Vaccinate goats', dueDate: day(2), category: 'Animals', priority: 'High', isCompleted: false,
    ...stamp(), ...overrides,
  });

  test('the owner adds, completes and deletes a reminder', async () => {
    const db = as(ALICE);
    await assertSucceeds(setDoc(doc(db, 'users', ALICE, 'reminders', 'r2'), reminder({ animalId: 'cow1' })));
    await assertSucceeds(updateDoc(doc(db, 'users', ALICE, 'reminders', 'r1'), {
      isCompleted: true, completedAt: serverTimestamp(), ...touch(),
    }));
    await assertSucceeds(deleteDoc(doc(db, 'users', ALICE, 'reminders', 'r2')));
  });

  test('bad reminders are refused', async () => {
    const ref = doc(as(ALICE), 'users', ALICE, 'reminders', 'r2');
    await assertFails(setDoc(ref, reminder({ category: 'Weather' })), 'unknown category');
    await assertFails(setDoc(ref, reminder({ priority: 'Urgent' })), 'unknown priority');
    await assertFails(setDoc(ref, reminder({ isCompleted: true })), 'created already done');
    await assertFails(setDoc(ref, reminder({ kind: 'geofence' })), 'server-only alert kind');
    await assertFails(setDoc(ref, reminder({ task: 'x'.repeat(301) })), 'task too long');
    await assertFails(updateDoc(doc(as(ALICE), 'users', ALICE, 'reminders', 'r1'), {
      isCompleted: true, completedAt: day(-5),
    }), 'back-dated completion');
  });
});

describe('fields', () => {
  const square = [
    { lat: -15.40, lng: 28.30 }, { lat: -15.40, lng: 28.31 },
    { lat: -15.41, lng: 28.31 }, { lat: -15.41, lng: 28.30 },
  ];

  test('the owner draws, reshapes and deletes a field', async () => {
    const ref = doc(as(ALICE), 'users', ALICE, 'fields', 'f1');
    await assertSucceeds(setDoc(ref, { name: 'North paddock', points: square, color: '#2e7d32', ...stamp() }));
    await assertSucceeds(updateDoc(ref, { name: 'North', points: square.slice(0, 3), color: '#1565c0', ...touch() }));
    await assertSucceeds(deleteDoc(ref));
  });

  test('a field needs at least three corners and a real colour', async () => {
    const ref = doc(as(ALICE), 'users', ALICE, 'fields', 'f1');
    await assertFails(setDoc(ref, { name: 'Line', points: square.slice(0, 2), color: '#2e7d32', ...stamp() }));
    await assertFails(setDoc(ref, { name: 'Bad', points: square, color: 'red;}', ...stamp() }));
  });
});

describe('Farm Doctor, collars, lessons and unknown paths', () => {
  test('the owner saves a diagnosis; nobody edits it', async () => {
    const db = as(ALICE);
    const ref = doc(db, 'users', ALICE, 'diagnoses', 'd1');
    await assertSucceeds(setDoc(ref, {
      userId: ALICE, question: 'Yellow leaves', diagnosis: 'Nitrogen deficiency', createdAt: serverTimestamp(), schemaVersion: 1,
    }));
    await assertFails(updateDoc(ref, { diagnosis: 'changed' }));
    await assertFails(setDoc(doc(db, 'users', ALICE, 'diagnoses', 'd2'), {
      userId: BOB, question: 'q', diagnosis: 'a', createdAt: serverTimestamp(),
    }));
  });

  test('the collar registry is closed to every app user, admins included', async () => {
    await assertFails(getDoc(doc(as(ALICE), 'collars', 'FC-AAAAAA')));
    await assertFails(getDoc(doc(as(ADMIN), 'collars', 'FC-AAAAAA')));
    await assertFails(setDoc(doc(as(ALICE), 'collars', 'FC-NEW'), { ownerUid: ALICE }));
  });

  test('lessons are readable when signed in and never writable', async () => {
    await assertSucceeds(getDocs(collection(as(ALICE), 'crop_lessons')));
    await assertFails(getDocs(collection(anon(), 'crop_lessons')));
    await assertFails(setDoc(doc(as(ADMIN), 'crop_lessons', 'l1'), { title: 't' }));
  });

  test('collections the rules do not name are refused', async () => {
    await assertFails(setDoc(doc(as(ALICE), 'users', ALICE, 'anything', 'x'), { a: 1 }));
    await assertFails(setDoc(doc(as(ALICE), 'random', 'x'), { a: 1 }));
  });

  test('admins can read a farmer\'s records but not rewrite them', async () => {
    await assertSucceeds(getDocs(collection(as(ADMIN), 'users', ALICE, 'animal_tracking')));
    await assertFails(updateDoc(doc(as(ADMIN), 'users', ALICE, 'reminders', 'r1'), { task: 'changed' }));
  });
});
