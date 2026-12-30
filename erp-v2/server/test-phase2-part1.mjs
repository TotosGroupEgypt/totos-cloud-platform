import assert from 'node:assert/strict';
import { createErpServer } from './index.mjs';
import { FOUNDER_EMAIL } from './constants.mjs';
import { SANITIZED_SAMPLE_ORDER_EMAILS } from './fixtures/sampleOrderEmails.mjs';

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
  assert.ok(res.ok && data.idToken, `Emulator sign-in failed for ${email}`);
  return data.idToken;
}

async function runPhase2Tests() {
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
      },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
    const json = await res.json();
    return { status: res.status, json };
  }

  try {
    const adminToken = await signInEmulator(FOUNDER_EMAIL);
    const opsToken = await signInEmulator('ops@totosgroup.eg');
    const purchaseToken = await signInEmulator('purchase@totosgroup.eg');

    // Use unique run-scoped order IDs so repeated test runs against persistent Emulator stay deterministic
    const suffix = String(Date.now()).slice(-7);
    const enOrderId = `405-1000001-${suffix}`;
    const arOrderId = `405-2000002-${suffix}`;
    const multiOrderId = `405-3000003-${suffix}`;

    const testEmails = [
      // 1. English email
      {
        subject: `Sold, ship now: ${enOrderId}`,
        receivedAt: '2026-12-29 10:00',
        body: [
          `Order ID: ${enOrderId}`,
          'Ship by: 2026-12-29',
          'Product Name: Abu Kass Basmati Rice 1kg',
          'ASIN: B074QLW6VC',
          'Quantity: 2',
          'Price: 135 EGP',
        ].join('\n'),
      },
      // 2. Arabic email
      {
        subject: `تم البيع، اشحن الآن: ${arOrderId}`,
        receivedAt: '2026-12-29 10:30',
        body: [
          `رقم الطلب: ${arOrderId}`,
          'الشحن قبل: 2026-12-30',
          'اسم المنتج: زيت زيتون وادي فود 500 مل',
          'ASIN: B09X4M2K1P',
          'الكمية: 1',
          'السعر: 385 ج.م',
        ].join('\n'),
      },
      // 3. Multi-item order (2 different ASINs in one email)
      {
        subject: `Sold, ship now: ${multiOrderId} (2 items)`,
        receivedAt: '2026-12-29 11:00',
        body: [
          `Order ID: ${multiOrderId}`,
          'Ship by: 2026-12-30',
          '---',
          'Product Name: Nescafe Gold 200g',
          'ASIN: B08L9Q7W3D',
          'Quantity: 3',
          'Price: 420 EGP',
          '---',
          'Product Name: Ahmad Tea 100 Bags',
          'ASIN: B0B2K8N5TY',
          'Quantity: 2',
          'Price: 210 EGP',
        ].join('\n'),
      },
      // 4. Duplicate of English email inside same batch
      {
        subject: `Sold, ship now: ${enOrderId}`,
        receivedAt: '2026-12-29 10:01',
        body: [
          `Order ID: ${enOrderId}`,
          'Ship by: 2026-12-29',
          'Product Name: Abu Kass Basmati Rice 1kg',
          'ASIN: B074QLW6VC',
          'Quantity: 2',
        ].join('\n'),
      },
    ];

    // First ingestion: 4 items created (EN + AR + 2 multi-items), 1 duplicate skipped
    const ingest1 = await api('/api/amazon/orders/ingest-samples', {
      method: 'POST',
      token: opsToken,
      body: { emails: testEmails },
    });
    assert.equal(ingest1.status, 200);
    assert.equal(ingest1.json.data.created, 4, 'Expected 4 unique items created (EN + AR + 2 multi-items)');
    assert.equal(ingest1.json.data.duplicatesSkipped, 1, 'Expected 1 duplicate skipped in same batch');

    // Second ingestion of exact same emails: 0 created, 5 duplicates skipped!
    const ingest2 = await api('/api/amazon/orders/ingest-samples', {
      method: 'POST',
      token: opsToken,
      body: { emails: testEmails },
    });
    assert.equal(ingest2.status, 200);
    assert.equal(ingest2.json.data.created, 0, 'Duplicate re-ingestion must create 0 records');
    assert.equal(ingest2.json.data.duplicatesSkipped, 5, 'All 5 items must be skipped as duplicates');

    // Also ingest the default sanitized UI samples once so UI has them ready
    await api('/api/amazon/orders/ingest-samples', {
      method: 'POST',
      token: opsToken,
      body: { emails: SANITIZED_SAMPLE_ORDER_EMAILS },
    });

    // Verify all 4 parsed records exist with exact orderId_asin keys
    const enDocId = `${enOrderId}_B074QLW6VC`;
    const arDocId = `${arOrderId}_B09X4M2K1P`;
    const multiDoc1 = `${multiOrderId}_B08L9Q7W3D`;
    const multiDoc2 = `${multiOrderId}_B0B2K8N5TY`;

    const listRes = await api('/api/amazon/orders', { token: opsToken });
    assert.equal(listRes.status, 200);
    const byId = new Map(listRes.json.data.orders.map((o) => [o.id, o]));
    assert.equal(byId.get(enDocId)?.qty, 2);
    assert.equal(byId.get(arDocId)?.qty, 1);
    assert.equal(byId.get(multiDoc1)?.qty, 3);
    assert.equal(byId.get(multiDoc2)?.qty, 2);

    // 5. RBAC: Purchase user (no `ops` perm) CANNOT make an Ops decision (403)
    const purchaseAttempt = await api(`/api/amazon/orders/${encodeURIComponent(enDocId)}/decision`, {
      method: 'POST',
      token: purchaseToken,
      body: {
        decision: 'مطلوب شراء',
        expectedVersion: 1,
        opId: `pur_denied_${suffix}`,
      },
    });
    assert.equal(purchaseAttempt.status, 403);

    // 6. Idempotency: exact same opId sent twice executes ONLY ONCE
    const idemOpId = `idem_op_${suffix}`;
    const d1 = await api(`/api/amazon/orders/${encodeURIComponent(enDocId)}/decision`, {
      method: 'POST',
      token: opsToken,
      body: {
        decision: 'مطلوب شراء',
        expectedVersion: 1,
        opId: idemOpId,
      },
    });
    assert.equal(d1.status, 200);
    assert.equal(d1.json.data.duplicate, false);
    assert.equal(d1.json.data.order.version, 2);

    const d1Repeat = await api(`/api/amazon/orders/${encodeURIComponent(enDocId)}/decision`, {
      method: 'POST',
      token: opsToken,
      body: {
        decision: 'متوفر بالمخزن', // Even if payload differs, same opId MUST NOT re-execute!
        expectedVersion: 1,
        opId: idemOpId,
      },
    });
    assert.equal(d1Repeat.status, 200);
    assert.equal(d1Repeat.json.data.duplicate, true);
    assert.equal(d1Repeat.json.data.order.status, 'مطلوب شراء');
    assert.equal(d1Repeat.json.data.order.version, 2);

    // 7. Concurrent Race: TWO users deciding the SAME order simultaneously (expectedVersion: 1)
    const [raceOps, raceAdmin] = await Promise.all([
      api(`/api/amazon/orders/${encodeURIComponent(arDocId)}/decision`, {
        method: 'POST',
        token: opsToken,
        body: {
          decision: 'متوفر بالمخزن',
          expectedVersion: 1,
          opId: `race_ops_${suffix}`,
        },
      }),
      api(`/api/amazon/orders/${encodeURIComponent(arDocId)}/decision`, {
        method: 'POST',
        token: adminToken,
        body: {
          decision: 'ملغي',
          expectedVersion: 1,
          opId: `race_admin_${suffix}`,
        },
      }),
    ]);

    const statuses = [raceOps.status, raceAdmin.status].sort((a, b) => a - b);
    assert.deepEqual(
      statuses,
      [200, 409],
      `Expected exactly one 200 winner and one 409 conflict, got: ${JSON.stringify(statuses)}`
    );

    const winner = raceOps.status === 200 ? raceOps.json.data.order : raceAdmin.json.data.order;
    assert.equal(winner.version, 2);

    // Verify stored order matches winner and was NOT overwritten
    const afterRace = await api('/api/amazon/orders', { token: adminToken });
    const storedAr = afterRace.json.data.orders.find((o) => o.id === arDocId);
    assert.equal(storedAr.status, winner.status);
    assert.equal(storedAr.version, 2);

    // 8. Needs Review Queue: incomplete email (missing ASIN) MUST go to "يحتاج مراجعة" and NEVER be ignored
    const brokenEmailRes = await api('/api/amazon/orders/ingest-samples', {
      method: 'POST',
      token: opsToken,
      body: {
        emails: [
          {
            messageId: `broken-${suffix}`,
            subject: `Sold, ship now: 405-9999999-${suffix}`,
            receivedAt: '2026-12-29 12:00',
            body: `Order ID: 405-9999999-${suffix}\nProduct Name: Incomplete Order Without ASIN`,
          },
        ],
      },
    });
    assert.equal(brokenEmailRes.status, 200);
    assert.equal(brokenEmailRes.json.data.needsReviewCount, 1);

    const reviewList = await api('/api/amazon/orders/review-queue', { token: opsToken });
    assert.equal(reviewList.status, 200);
    const revItem = reviewList.json.data.items.find((r) => r.messageId === `broken-${suffix}`);
    assert.ok(revItem, 'Incomplete email MUST appear in order_email_review_queue');
    assert.equal(revItem.status, 'يحتاج مراجعة');

    const resolveRes = await api(
      `/api/amazon/orders/review-queue/${encodeURIComponent(revItem.id)}/resolve`,
      { method: 'POST', token: opsToken, body: {} }
    );
    assert.equal(resolveRes.status, 200);
    assert.equal(resolveRes.json.data.item.status, 'تمت المراجعة');

    // 9. Transactional Undo: reverts enDocId (v2 -> v3) and records OPS_DECISION_UNDO in audit_logs
    const undoRes = await api(`/api/amazon/orders/${encodeURIComponent(enDocId)}/undo`, {
      method: 'POST',
      token: opsToken,
      body: {
        targetStatus: 'قيد المراجعة',
        expectedVersion: 2,
        opId: `undo_op_${suffix}`,
      },
    });
    assert.equal(undoRes.status, 200);
    assert.equal(undoRes.json.data.order.status, 'قيد المراجعة');
    assert.equal(undoRes.json.data.order.version, 3);

    // Stale Undo attempt (expectedVersion: 2 when current is 3) MUST fail with 409 Conflict
    const staleUndo = await api(`/api/amazon/orders/${encodeURIComponent(enDocId)}/undo`, {
      method: 'POST',
      token: adminToken,
      body: {
        targetStatus: 'ملغي',
        expectedVersion: 2,
        opId: `stale_undo_${suffix}`,
      },
    });
    assert.equal(staleUndo.status, 409);

    // 10. Verify Audit Log contains all required actions including OPS_DECISION_UNDO & ORDER_EMAIL_NEEDS_REVIEW
    const audit = await api('/api/admin/audit', { token: adminToken });
    assert.equal(audit.status, 200);
    const actions = new Set(audit.json.data.logs.map((l) => l.action));
    assert.ok(actions.has('ORDERS_INGESTED'), 'Missing ORDERS_INGESTED audit event');
    assert.ok(actions.has('OPS_DECISION'), 'Missing OPS_DECISION audit event');
    assert.ok(actions.has('OPS_DECISION_CONFLICT'), 'Missing OPS_DECISION_CONFLICT audit event');
    assert.ok(actions.has('OPS_DECISION_UNDO'), 'Missing OPS_DECISION_UNDO audit event');
    assert.ok(actions.has('ORDER_EMAIL_NEEDS_REVIEW'), 'Missing ORDER_EMAIL_NEEDS_REVIEW audit event');
    assert.ok(actions.has('ACCESS_DENIED'), 'Missing ACCESS_DENIED audit event');

    console.log(
      'ALL PHASE 2 PART 1 TESTS PASSED ✅ (EN + AR + Multi-Item + Dedup + Needs Review + Idempotency + Concurrent 409 + Transactional Undo + RBAC + Audit Log)'
    );
  } finally {
    server.close();
  }
}

runPhase2Tests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('PHASE 2 PART 1 TEST FAILED ❌', err);
    process.exit(1);
  });
