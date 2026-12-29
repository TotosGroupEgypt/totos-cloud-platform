import assert from 'node:assert/strict';
import { createErpServer } from './index.mjs';
import { FOUNDER_EMAIL } from './constants.mjs';

const AUTH_EMU = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const SEED_PASS = 'Totos@2026!';

async function signInEmulator(email, password = SEED_PASS) {
  const res = await fetch(
    `http://${AUTH_EMU}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-local-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    }
  );
  const data = await res.json();
  assert.ok(res.ok && data.idToken, `Emulator sign-in failed for ${email}: ${JSON.stringify(data)}`);
  return data.idToken;
}

async function runTests() {
  const mode = process.argv[2] || 'full';
  const { server } = await createErpServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  async function api(path, opts = {}) {
    const res = await fetch(`${base}${path}`, {
      method: opts.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.extraHeaders || {}),
      },
      ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
    });
    const json = await res.json();
    return { status: res.status, json };
  }

  try {
    const founderToken = await signInEmulator(FOUNDER_EMAIL);

    if (mode === '--verify-persist') {
      const list = await api('/api/admin/users', { token: founderToken });
      assert.equal(list.status, 200);
      const found = list.json.data.users.find((u) => u.email === 'persist.check@totosgroup.eg');
      assert.ok(found, 'Persisted user persist.check@totosgroup.eg was NOT found after Emulator restart!');
      assert.equal(found.name, 'اختبار بقاء البيانات');

      const audit = await api('/api/admin/audit', { token: founderToken });
      assert.equal(audit.status, 200);
      const auditFound = audit.json.data.logs.some((l) =>
        String(l.summary || '').includes('persist.check@totosgroup.eg')
      );
      assert.ok(auditFound, 'Persisted Audit Log entry was NOT found after Emulator restart!');
      console.log('EMULATOR RESTART PERSISTENCE VERIFIED ✅ (User + Audit Log survived full restart)');
      return;
    }

    // 1. Health check reports firestore-emulator + firebase-auth-emulator
    const health = await api('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.storage, 'firestore-emulator');
    assert.equal(health.json.auth, 'firebase-auth-emulator');

    // 2. Unauthenticated & forged X-Dev-User-Email header MUST be rejected (401)
    const unauth = await api('/api/me');
    assert.equal(unauth.status, 401);
    const forgedDev = await api('/api/me', {
      extraHeaders: { 'X-Dev-User-Email': FOUNDER_EMAIL },
    });
    assert.equal(forgedDev.status, 401);

    // 3. Suspended user with a REAL Firebase Auth token MUST be blocked (403)
    const suspendedToken = await signInEmulator('former.staff@totosgroup.eg');
    const suspended = await api('/api/me', { token: suspendedToken });
    assert.equal(suspended.status, 403);

    // 4. Non-admin (OPS) with REAL token MUST be blocked from /api/admin/* (403)
    const opsToken = await signInEmulator('ops@totosgroup.eg');
    assert.equal((await api('/api/admin/users', { token: opsToken })).status, 403);
    assert.equal((await api('/api/admin/roles', { token: opsToken })).status, 403);
    assert.equal((await api('/api/admin/audit', { token: opsToken })).status, 403);

    // 5. Founder creates persistent test user with mgmt2027 + div_property + div_lodge
    const created = await api('/api/admin/users', {
      method: 'POST',
      token: founderToken,
      body: {
        email: 'persist.check@totosgroup.eg',
        name: 'اختبار بقاء البيانات',
        teamCode: 'OPS',
        status: 'نشط',
        customPermissions: ['ops', 'mgmt2027', 'div_property', 'div_lodge', 'invalid_key'],
      },
    });
    assert.ok(created.status === 201 || created.status === 409);
    if (created.status === 201) {
      const u = created.json.data.user;
      assert.ok(u.effectivePermissions.includes('mgmt2027'));
      assert.ok(u.effectivePermissions.includes('div_property'));
      assert.ok(u.effectivePermissions.includes('div_lodge'));
      assert.ok(!u.effectivePermissions.includes('invalid_key'));
    }

    // 6. Protect Founder from suspension (400)
    const founderSuspend = await api('/api/admin/users/usr-founder', {
      method: 'PATCH',
      token: founderToken,
      body: { status: 'موقوف' },
    });
    assert.equal(founderSuspend.status, 400);

    // 7. Protect ADMIN role from losing admin key (400) & update settings
    const badRole = await api('/api/admin/roles/ADMIN', {
      method: 'PUT',
      token: founderToken,
      body: { permissions: ['ops'] },
    });
    assert.equal(badRole.status, 400);

    const setRes = await api('/api/admin/settings', {
      method: 'PATCH',
      token: founderToken,
      body: { defaultTaskAssignee: 'أحمد سامي' },
    });
    assert.equal(setRes.status, 200);
    assert.equal(setRes.json.data.settings.defaultTaskAssignee, 'أحمد سامي');

    // 8. Verify immutable Audit Log in Firestore Emulator
    const audit = await api('/api/admin/audit', { token: founderToken });
    assert.equal(audit.status, 200);
    const actions = audit.json.data.logs.map((l) => l.action);
    assert.ok(actions.includes('AUTH_BLOCKED_SUSPENDED'));
    assert.ok(actions.includes('ACCESS_DENIED'));
    assert.ok(actions.includes('SETTINGS_UPDATED'));

    console.log(
      `ALL PHASE 1 FIREBASE EMULATOR AUTH + FIRESTORE + RBAC + AUDIT TESTS PASSED ✅ (${audit.json.data.total} audit events in Firestore)`
    );
  } finally {
    server.close();
  }
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('PHASE 1 EMULATOR TEST FAILED ❌', err);
    process.exit(1);
  });
