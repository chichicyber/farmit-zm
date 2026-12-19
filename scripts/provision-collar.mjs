#!/usr/bin/env node
/**
 * Registers new tracking collars in Firestore and prints the secrets for each one.
 *
 *   node scripts/provision-collar.mjs            # one collar
 *   node scripts/provision-collar.mjs 25         # a batch of 25
 *
 * For every collar it creates collars/{collarId} holding only *hashes*, and writes a CSV with:
 *   collarId   printed on the collar's label, typed by the farmer
 *   claimCode  printed on the label (or the box); the farmer needs it to link the collar
 *   secretKey  flashed into the collar's firmware; it signs every upload. Never print it.
 *
 * The CSV is the only copy of the plain secrets: store it somewhere safe and delete it once
 * the collars are flashed and labelled. collars-*.csv is git-ignored.
 *
 * Credentials: FIREBASE_SERVICE_ACCOUNT (service-account JSON) or GOOGLE_APPLICATION_CREDENTIALS
 * (path to the JSON file). Create one in Firebase console > Project settings > Service accounts.
 */

import { createHash, randomBytes, randomInt } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { applicationDefault, cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const config = JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
const count = Math.max(1, Math.min(500, Number(process.argv[2] ?? 1) || 1));

const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
initializeApp({ credential: raw ? cert(JSON.parse(raw)) : applicationDefault(), projectId: config.projectId });
const db =
  config.firestoreDatabaseId && config.firestoreDatabaseId !== '(default)'
    ? getFirestore(config.firestoreDatabaseId)
    : getFirestore();

// No 0/O, 1/I/L: these are read off a label and typed on a phone.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const code = (n) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

const rows = [['collarId', 'claimCode', 'secretKey']];
for (let i = 0; i < count; i++) {
  let collarId;
  let ref;
  // Retry on the (very unlikely) chance an ID is taken.
  for (;;) {
    collarId = `FC-${code(6)}`;
    ref = db.collection('collars').doc(collarId);
    if (!(await ref.get()).exists) break;
  }
  const claim = code(8);
  const claimCode = `${claim.slice(0, 4)}-${claim.slice(4)}`;
  const secretKey = randomBytes(32).toString('base64url');

  await ref.create({
    keyHash: sha256(secretKey),
    claimCodeHash: sha256(claim), // stored without the dash; the app strips dashes and spaces
    ownerUid: null,
    animalId: null,
    createdAt: FieldValue.serverTimestamp(),
  });
  rows.push([collarId, claimCode, secretKey]);
  console.log(`registered ${collarId}`);
}

const file = `collars-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
writeFileSync(file, rows.map((r) => r.join(',')).join('\n') + '\n', { mode: 0o600 });
console.log(`\n${count} collar(s) registered. Secrets written to ${file}: keep it private.`);
