/**
 * Firebase Admin for server code (collar fixes, collar linking). Never import this from a
 * client component: it bypasses the Firestore security rules.
 *
 * Credentials, in order:
 *   1. FIREBASE_SERVICE_ACCOUNT: the service-account JSON (the whole file's contents) in one env var.
 *   2. Application Default Credentials: automatic on Firebase App Hosting / Cloud Run, or locally
 *      via GOOGLE_APPLICATION_CREDENTIALS pointing at a service-account file.
 */

import { applicationDefault, cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

let app: App | undefined;

function adminApp(): App {
  if (app) return app;
  const existing = getApps().find((a) => a.name === 'farmit-admin');
  if (existing) return (app = existing);

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  const credential = raw ? cert(JSON.parse(raw)) : applicationDefault();
  app = initializeApp({ credential, projectId: firebaseConfig.projectId }, 'farmit-admin');
  return app;
}

export function adminDb(): Firestore {
  const dbId = firebaseConfig.firestoreDatabaseId;
  return dbId && dbId !== '(default)' ? getFirestore(adminApp(), dbId) : getFirestore(adminApp());
}
