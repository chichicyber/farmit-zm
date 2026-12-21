/**
 * The shape of FarmIt-ZM's Firestore data: collection names, allowed values and the schema
 * version, shared by the app, the server (collars) and integrations.
 *
 * Plain constants only, so it can be imported from client components, server actions, route
 * handlers and scripts alike. The full field-by-field reference is docs/data-model.md; the
 * rules that enforce it are in firestore.rules. Change all three together.
 */

/**
 * Bumped when a stored document's shape changes in a way readers must know about (a field
 * renamed, a meaning changed). Adding an optional field does not need a bump. Every record the
 * app writes carries `schemaVersion`, so a migration can find the old ones.
 */
export const SCHEMA_VERSION = 1;

/** Top-level collections. */
export const USERS = 'users';
export const COLLARS = 'collars';
export const CROP_LESSONS = 'crop_lessons';
export const ANIMAL_LESSONS = 'animal_lessons';

/** Collections under users/{uid}. */
export const CROPS = 'crop_tracking';
export const ANIMALS = 'animal_tracking';
export const REMINDERS = 'reminders';
export const FIELDS = 'fields';
export const DIAGNOSES = 'diagnoses';
export const ADVICES = 'advices';

/** Under users/{uid}/animal_tracking/{animalId}: collar fix history. */
export const POSITIONS = 'positions';

/** Roles a person can pick at sign-up; only an admin can grant 'admin'. */
export const SELF_SERVICE_ROLES = ['farmer', 'student', 'user'] as const;
export const USER_ROLES = [...SELF_SERVICE_ROLES, 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const GROWTH_STAGES = ['Planting', 'Germination', 'Vegetative', 'Flowering', 'Harvesting'] as const;
export const ANIMAL_TYPES = ['Cattle', 'Goat', 'Chicken', 'Pig', 'Sheep'] as const;
export const HEALTH_STATUSES = ['Healthy', 'Under Observation', 'Sick'] as const;

export const REMINDER_CATEGORIES = ['Crops', 'Animals', 'General'] as const;
export const REMINDER_PRIORITIES = ['High', 'Medium', 'Low'] as const;
export type ReminderCategory = (typeof REMINDER_CATEGORIES)[number];
export type ReminderPriority = (typeof REMINDER_PRIORITIES)[number];

/** Alerts the server raises on its own; set on reminders as `kind`. */
export const REMINDER_KINDS = ['geofence', 'battery'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

/**
 * Collar fix history is kept this long. Each position carries `expireAt`; a Firestore TTL
 * policy on positions.expireAt deletes old ones (see docs/data-model.md).
 */
export const POSITION_RETENTION_DAYS = 180;

/** Size limits, matching firestore.rules. */
export const LIMITS = {
  cropType: 80,
  tagId: 64,
  feedingSchedule: 500,
  reminderTask: 300,
  fieldName: 60,
  fieldPointsMin: 3,
  fieldPointsMax: 500,
  notes: 2000,
} as const;
