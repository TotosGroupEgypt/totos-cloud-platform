import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

export function initFirebaseAdmin() {
  const isProd = process.env.NODE_ENV === 'production';
  const authEmulator = process.env.FIREBASE_AUTH_EMULATOR_HOST || '';
  const fsEmulator = process.env.FIRESTORE_EMULATOR_HOST || '';
  const projectId = process.env.FIREBASE_PROJECT_ID || (isProd ? '' : 'demo-totos-erp');

  // Hard guard: NEVER allow emulator or demo project in production
  if (isProd) {
    if (authEmulator || fsEmulator) {
      throw new Error('FATAL: Firebase Emulator env vars are forbidden when NODE_ENV=production');
    }
    if (!projectId || projectId.startsWith('demo-')) {
      throw new Error('FATAL: Invalid or demo FIREBASE_PROJECT_ID in production');
    }
  } else {
    // Local development / testing defaults to local Firebase Emulator Suite only
    if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) {
      process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
    }
    if (!process.env.FIRESTORE_EMULATOR_HOST) {
      process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    }
  }

  const app = getApps().length
    ? getApps()[0]
    : initializeApp({ projectId });

  return {
    app,
    projectId,
    isEmulator: !isProd,
    auth: getAuth(app),
    db: getFirestore(app),
  };
}
