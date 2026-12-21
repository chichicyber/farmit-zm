#!/usr/bin/env node
/**
 * Brings older Firestore records up to the current data model (docs/data-model.md):
 *   - dates stored as text become Timestamps
 *   - missing schemaVersion and updatedAt are filled in
 *
 *   node scripts/backfill-schema.mjs            # dry run: reports what would change
 *   node scripts/backfill-schema.mjs --apply    # writes the changes
 *
 * Safe to run more than once: records already up to date are skipped.
 *
 * Credentials: FIREBASE_SERVICE_ACCOUNT (service-account JSON) or GOOGLE_APPLICATION_CREDENTIALS
 * (path to the JSON file), as for scripts/provision-collar.mjs.
 */

import { readFileSync } from 'node:fs';
import { applicationDefault, cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';

const SCHEMA_VERSION = 1; // keep in step with src/lib/schema.ts
const apply = process.argv.includes('--apply');

/** Date fields per collection under users/{uid}. */
const DATE_FIELDS = {
  crop_tracking: ['plantingDate', 'expectedHarvestDate', 'createdAt'],
  animal_tracking: ['nextVaccinationDate', 'createdAt'],
  reminders: ['dueDate', 'createdAt', 'completedAt'],
  fields: ['createdAt'],
  diagnoses: ['createdAt'],
};

const config = JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
initializeApp({ credential: raw ? cert(JSON.parse(raw)) : applicationDefault(), projectId: config.projectId });
const db =
  config.firestoreDatabaseId && config.firestoreDatabaseId !== '(default)'
    ? getFirestore(config.firestoreDatabaseId)
    : getFirestore();

/** Text date to Timestamp. A bare "yyyy-mm-dd" is placed at 12:00 UTC so the day never shifts. */
function textToTimestamp(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? `${value.trim()}T12:00:00Z` : value;
  const date = new Date(text);
  return isNaN(date.getTime()) ? null : Timestamp.fromDate(date);
}

/** The changes a document needs, or null when it is up to date. */
function changesFor(data, dateFields) {
  const update = {};
  for (const field of dateFields) {
    const ts = textToTimestamp(data[field]);
    if (ts) update[field] = ts;
  }
  if (data.schemaVersion === undefined) update.schemaVersion = SCHEMA_VERSION;
  if (data.updatedAt === undefined) {
    // Best guess for "last changed": when it was made, else now.
    const created = update.createdAt ?? (data.createdAt instanceof Timestamp ? data.createdAt : null);
    update.updatedAt = created ?? FieldValue.serverTimestamp();
  }
  return Object.keys(update).length ? update : null;
}

const writer = apply ? db.bulkWriter() : null;
const totals = { scanned: 0, changed: 0 };
const byCollection = {};

function record(path, collectionName, update) {
  totals.changed++;
  byCollection[collectionName] = (byCollection[collectionName] ?? 0) + 1;
  if (!apply && totals.changed <= 20) {
    const shown = Object.fromEntries(
      Object.entries(update).map(([k, v]) => [k, v instanceof Timestamp ? v.toDate().toISOString() : v instanceof FieldValue ? '(server time)' : v])
    );
    console.log(`  would update ${path}:`, shown);
  }
}

const users = await db.collection('users').get();
console.log(`${users.size} user(s) found. ${apply ? 'Applying changes.' : 'Dry run: nothing is written.'}`);

for (const user of users.docs) {
  totals.scanned++;
  const profileUpdate = changesFor(user.data(), ['createdAt']);
  if (profileUpdate) {
    record(user.ref.path, 'users', profileUpdate);
    writer?.update(user.ref, profileUpdate);
  }

  for (const [name, dateFields] of Object.entries(DATE_FIELDS)) {
    const snapshot = await user.ref.collection(name).get();
    for (const d of snapshot.docs) {
      totals.scanned++;
      const update = changesFor(d.data(), dateFields);
      if (!update) continue;
      record(d.ref.path, name, update);
      writer?.update(d.ref, update);
    }
  }
}

if (writer) await writer.close();

console.log(`\nScanned ${totals.scanned} document(s); ${totals.changed} ${apply ? 'updated' : 'need updating'}.`);
for (const [name, count] of Object.entries(byCollection)) console.log(`  ${name}: ${count}`);
if (!apply && totals.changed) console.log('\nRun again with --apply to write these changes.');
