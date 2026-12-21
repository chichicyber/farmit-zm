# FarmIt-ZM data model

All app data is in Cloud Firestore (database `(default)`, project `studio-6475847052-44038`).
This page is the reference for anyone building on it: new screens, exports, partner integrations.

The same model lives in three places that must change together:

| Where | What it holds |
| --- | --- |
| `src/lib/schema.ts` | Collection names, allowed values, `SCHEMA_VERSION`, size limits |
| `firestore.rules` | What the app may read and write, field by field |
| this page | What every field means |

Tests for the rules are in `tests/firestore.rules.test.mjs` (`npm run test:rules`).

## Conventions

- **One farmer, one tree.** Everything a farmer owns is under `users/{uid}`. Only that farmer
  (and admins, read-only) can reach it.
- **Dates are Firestore Timestamps.** Calendar dates picked in a form (planting, harvest,
  vaccination, due dates) are stored at 12:00 local time, so a time-zone shift never moves the
  day. Some early records hold ISO date text instead; readers should accept both
  (`toDate()` in `src/lib/farm-data.ts` does this).
- **Bookkeeping on every record:**
  - `createdAt`: server time when the record was made. Never changes.
  - `updatedAt`: server time of the last change. Use it to sync "what changed since".
  - `schemaVersion`: the shape the record was written in (currently `1`). It's bumped only
    when a field is renamed or changes meaning, never for a new optional field.
- **Links are document ids** in the same farmer's tree (`fieldId`, `cropId`, `animalId`). A
  deleted target is cleaned up by the app, but readers should tolerate a dangling id.
- **Server-owned fields** (marked 🔒 below) are written only by the server through the Admin SDK.
  The rules refuse them from the app.

## Collections

```
users/{uid}                                   profile
users/{uid}/crop_tracking/{cropId}            crops in the ground
users/{uid}/animal_tracking/{animalId}        livestock
users/{uid}/animal_tracking/{id}/positions/*  collar GPS history 🔒
users/{uid}/reminders/{reminderId}            tasks and alerts
users/{uid}/fields/{fieldId}                  fences drawn on the map
users/{uid}/diagnoses/{id}                    Farm Doctor answers
users/{uid}/advices/{id}                      AI advice history 🔒
collars/{collarId}                            collar registry 🔒 (no app access at all)
crop_lessons/{id}, animal_lessons/{id}        lessons, read-only
```

### `users/{uid}`

| Field | Type | Notes |
| --- | --- | --- |
| `uid` | string | Same as the document id and the Auth uid |
| `firstName`, `lastName` | string | 1–80 characters |
| `email` | string | Copied from Auth at sign-up. The farmer can't change it here |
| `role` | `farmer` \| `student` \| `user` \| `admin` | Sign-up offers the first three. Only an admin can set `admin` |
| `phone`, `district`, `province`, `language`, `photoURL` | string, optional | Reserved for profile settings. The farmer may edit these |

Admins are recognised by an `admin: true` custom claim on their Auth token (preferred), by
`role: "admin"`, or by the founder's email.

### `crop_tracking/{cropId}`

| Field | Type | Notes |
| --- | --- | --- |
| `cropType` | string | 1–80 characters, e.g. "Maize" |
| `growthStage` | string | One of `GROWTH_STAGES`: Planting, Germination, Vegetative, Flowering, Harvesting |
| `plantingDate` | timestamp | |
| `expectedHarvestDate` | timestamp | On or after `plantingDate` (enforced) |
| `fieldId` | string \| null, optional | Reserved: the field it grows in |
| `notes` | string, optional | Up to 2000 characters |

When a crop is saved, the app creates reminders for weeding (+14 days), fertilizing (+28),
scouting (+42) and harvest, all linked by `cropId`. Only future dates get a reminder. Editing
the crop rebuilds its open reminders. Deleting it removes them, but completed ones stay as
history.

### `animal_tracking/{animalId}`

| Field | Type | Notes |
| --- | --- | --- |
| `tagId` | string | 1–64 characters, the ear tag or name |
| `animalType` | string | One of `ANIMAL_TYPES`: Cattle, Goat, Chicken, Pig, Sheep |
| `healthStatus` | string | One of `HEALTH_STATUSES`: Healthy, Under Observation, Sick |
| `nextVaccinationDate` | timestamp | A reminder is linked by `animalId` |
| `feedingSchedule` | string | Up to 500 characters, may be empty |
| `locationLatitude`, `locationLongitude` | number \| null | Position typed in by hand, used when there is no collar |
| `fieldId` | string \| null | The field it should stay in. `null` means any of the farmer's fields |
| `notes` | string, optional | |
| `collarId` 🔒 | string \| null | Set when a collar is linked |
| `lastPosition` 🔒 | `{lat, lng, at, battery}` \| null | Newest collar fix less than 7 days old |
| `outOfBounds` 🔒 | boolean | The latest fix was outside the animal's fence |
| `lowBatteryAlerted` 🔒 | boolean | A low-battery reminder is open for this collar |

#### `positions/{id}` 🔒

One document per collar fix: `lat`, `lng`, `at` (when the collar took it), `battery`,
`collarId`, `receivedAt` (when the server stored it), `expireAt`, `schemaVersion`.

History is kept for 180 days (`POSITION_RETENTION_DAYS`). `firestore.indexes.json` sets a TTL
policy on `expireAt`, so Firestore deletes old fixes on its own (usually within a day of expiry).

### `reminders/{reminderId}`

| Field | Type | Notes |
| --- | --- | --- |
| `task` | string | 1–300 characters |
| `dueDate` | timestamp | |
| `category` | `Crops` \| `Animals` \| `General` | |
| `priority` | `High` \| `Medium` \| `Low` | |
| `isCompleted` | boolean | Always `false` when created |
| `completedAt` | timestamp \| null | Server time when marked done |
| `cropId` / `animalId` | string, optional | The record that made it |
| `kind` 🔒 | `geofence` \| `battery`, optional | Alerts the server raised on its own |

### `fields/{fieldId}`

| Field | Type | Notes |
| --- | --- | --- |
| `name` | string | 1–60 characters |
| `points` | `{lat, lng}[]` | 3–500 corners in drawing order, rounded to 7 decimals (about 1 cm). The polygon closes itself. Not indexed |
| `color` | string | `#rrggbb` |

### `diagnoses/{id}`

`userId`, `question` (up to 4000 characters), `diagnosis` (text), `createdAt`. These are
written once and never edited. The farmer may delete them.

### `collars/{collarId}` 🔒

The collar registry. Only server code reads or writes it (`src/lib/collars.ts`,
`src/app/actions/collars.ts`, `scripts/provision-collar.mjs`).

| Field | Notes |
| --- | --- |
| `keyHash` | sha256 of the secret key in the collar's firmware |
| `claimCodeHash` | sha256 of the claim code on the label, stored without the dash |
| `ownerUid`, `animalId` | Who linked it and which animal wears it. `null` until linked |
| `battery`, `lastSeenAt`, `linkedAt`, `createdAt`, `updatedAt` | |

## Integrating

- **Collars and other devices** post fixes to `POST /api/collars/ping` (see
  `src/app/api/collars/ping/route.ts`). Never give a device Firestore access.
- **Server jobs and partners** use the Admin SDK with a service account
  (`FIREBASE_SERVICE_ACCOUNT` or `GOOGLE_APPLICATION_CREDENTIALS`). The Admin SDK skips the
  rules, so it must keep to this model itself. Stamp `updatedAt: serverTimestamp()` and
  `schemaVersion` on every write, as `serverStamp()` in `src/lib/collars.ts` does.
- **Incremental sync:** query a farmer's collection with `where('updatedAt', '>', lastSync)`.
  Deletions are not tombstoned yet. A full sync is needed to notice them.
- **Older records** may lack `updatedAt`/`schemaVersion` or hold dates as text. Run
  `node scripts/backfill-schema.mjs` (a dry run by default) to bring them up to date.

## Deploying rules and indexes

```
npx firebase login
npx firebase deploy --only firestore:rules,firestore:indexes
```

`firebase.json` and `.firebaserc` point the CLI at this project. Run `npm run test:rules` first.

## Changing the model

1. Add the field to `src/lib/schema.ts` types/limits if it has any, and to the writer.
2. Allow it in `firestore.rules`, with a type and size check.
3. Add a test in `tests/firestore.rules.test.mjs`.
4. Document it here. If it renames or changes the meaning of an existing field, bump
   `SCHEMA_VERSION` and extend `scripts/backfill-schema.mjs`.
