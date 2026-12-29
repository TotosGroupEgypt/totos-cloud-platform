import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  setDoc,
} from 'firebase/firestore';
import { FOUNDER_EMAIL } from './constants.mjs';

async function expectDenied(label, promise) {
  try {
    await promise;
    assert.fail(`SECURITY FAILURE: Client access was ALLOWED for ${label}`);
  } catch (err) {
    const code = err?.code || '';
    const msg = String(err?.message || '');
    assert.ok(
      code.includes('permission-denied') || msg.includes('PERMISSION_DENIED'),
      `Expected permission-denied for ${label}, got: ${code} ${msg}`
    );
  }
}

async function runRulesTests() {
  const app = initializeApp(
    {
      apiKey: 'demo-local-api-key',
      projectId: 'demo-totos-erp',
    },
    'rules-test-client'
  );

  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });

  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);

  const targets = [
    ['users', 'usr-founder'],
    ['roles', 'ADMIN'],
    ['settings', 'system'],
    ['audit_logs', 'AUD-INIT-001'],
    ['orders', 'ORD-TEST'],
    ['tasks', 'TSK-TEST'],
  ];

  try {
    // 1. Unauthenticated client MUST be denied on every collection (read & write)
    for (const [col, id] of targets) {
      await expectDenied(`unauth get ${col}/${id}`, getDoc(doc(db, col, id)));
      await expectDenied(`unauth list ${col}`, getDocs(collection(db, col)));
      await expectDenied(`unauth set ${col}/${id}`, setDoc(doc(db, col, id), { hack: true }));
      await expectDenied(`unauth delete ${col}/${id}`, deleteDoc(doc(db, col, id)));
    }

    // 2. Authenticated client (even Founder!) MUST ALSO be denied direct client access
    await signInWithEmailAndPassword(auth, FOUNDER_EMAIL, 'Totos@2026!');
    for (const [col, id] of targets) {
      await expectDenied(`auth get ${col}/${id}`, getDoc(doc(db, col, id)));
      await expectDenied(`auth list ${col}`, getDocs(collection(db, col)));
      await expectDenied(`auth set ${col}/${id}`, setDoc(doc(db, col, id), { hack: true }));
      await expectDenied(`auth delete ${col}/${id}`, deleteDoc(doc(db, col, id)));
    }

    console.log(
      `ALL ${targets.length * 8} FIRESTORE SECURITY RULES TESTS PASSED ✅ (100% direct client access denied for unauth & authenticated users)`
    );
  } finally {
    await deleteApp(app);
  }
}

runRulesTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('FIRESTORE RULES TEST FAILED ❌', err);
    process.exit(1);
  });
