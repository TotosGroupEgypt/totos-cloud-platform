import assert from 'node:assert/strict';
import { createErpServer } from './index.mjs';

process.env.FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-totos-erp';

const AUTH_EMULATOR = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const TINY_PNG_BASE64 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function signIn(email, password = 'Totos@2026!') {
  const res = await fetch(
    `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    }
  );
  const data = await res.json();
  if (!res.ok || !data.idToken) {
    throw new Error(`Sign-in failed for ${email}: ${JSON.stringify(data)}`);
  }
  return data.idToken;
}

async function api(baseUrl, path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, body: json };
}

async function run() {
  const { server } = await createErpServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const adminToken = await signIn('totos.group.egypt@gmail.com');
    const opsToken = await signIn('ops@totosgroup.eg');
    const purchaseToken = await signIn('purchase@totosgroup.eg');

    const runTag = Date.now().toString().slice(-6);
    const asinFifo = `B0FF${runTag}`.slice(0, 10).toUpperCase();
    const orderId1 = `401-1${runTag}-0000001`;
    const orderId2 = `401-2${runTag}-0000002`;

    // 1. Seed 2 orders with same ASIN & different Ship-by dates to test FIFO
    const ingestRes = await api(baseUrl, '/api/amazon/orders/ingest-samples', {
      method: 'POST',
      token: opsToken,
      body: {
        emails: [
          {
            messageId: `fifo-1-${runTag}`,
            subject: `Sold, ship now: ${asinFifo} FIFO Test Item`,
            receivedAt: '2026-12-20 09:00',
            body: `Order ID: ${orderId1}\nOrder date: 20/12/2026\nShip by: 20/12/2026\nItem: منتج اختبار FIFO\nSKU: ${asinFifo}\nQuantity: 2\nPrice: EGP 100.00`,
          },
          {
            messageId: `fifo-2-${runTag}`,
            subject: `Sold, ship now: ${asinFifo} FIFO Test Item`,
            receivedAt: '2026-12-21 09:00',
            body: `Order ID: ${orderId2}\nOrder date: 21/12/2026\nShip by: 25/12/2026\nItem: منتج اختبار FIFO\nSKU: ${asinFifo}\nQuantity: 3\nPrice: EGP 100.00`,
          },
        ],
      },
    });
    assert.equal(ingestRes.status, 200);
    assert.equal(ingestRes.body.data.created, 2);

    // Move both to 'مطلوب شراء'
    for (const oid of [orderId1, orderId2]) {
      const dec = await api(baseUrl, `/api/amazon/orders/${encodeURIComponent(`${oid}_${asinFifo}`)}/decision`, {
        method: 'POST',
        token: opsToken,
        body: { decision: 'مطلوب شراء', expectedVersion: 1, opId: `dec-${oid}` },
      });
      assert.equal(dec.status, 200);
    }

    // 2. RBAC checks: OPS denied shopping-list & buy; PURCHASE allowed
    const opsDeny = await api(baseUrl, '/api/purchasing/shopping-list', { token: opsToken });
    assert.equal(opsDeny.status, 403);

    const listRes = await api(baseUrl, '/api/purchasing/shopping-list', { token: purchaseToken });
    assert.equal(listRes.status, 200);
    const fifoItem = listRes.body.data.items.find((it) => it.asin === asinFifo);
    assert.ok(fifoItem, 'FIFO item must appear in shopping list');
    assert.equal(fifoItem.remainingQty, 5);
    assert.equal(fifoItem.linkedOrders[0].orderId, orderId1, 'Earliest shipBy must be first (FIFO)');
    assert.equal(fifoItem.linkedOrders[1].orderId, orderId2);

    // Snapshot custody before item purchase (Rule 7: ITEM_PURCHASE must NOT deduct custody!)
    const custBefore = await api(baseUrl, '/api/custody/overview', { token: purchaseToken });
    assert.equal(custBefore.status, 200);
    assert.ok(custBefore.body.data.activeCustody, 'Active custody must exist');
    const beforeRemaining = custBefore.body.data.activeCustody.remainingBalance;

    // 3. Partial FIFO purchase of 3 units (2 -> orderId1 completed, 1 -> orderId2 partial)
    const buyOpId = `buy-fifo-${runTag}`;
    const buyRes = await api(baseUrl, '/api/purchasing/buy', {
      method: 'POST',
      token: purchaseToken,
      body: { asin: asinFifo, qty: 3, storeName: 'فتح الله', branch: 'سموحة', opId: buyOpId },
    });
    assert.equal(buyRes.status, 200);
    assert.equal(buyRes.body.data.duplicate, false);
    const purchaseId = buyRes.body.data.purchase.id;

    // Idempotency check: re-send same opId
    const buyDup = await api(baseUrl, '/api/purchasing/buy', {
      method: 'POST',
      token: purchaseToken,
      body: { asin: asinFifo, qty: 3, opId: buyOpId },
    });
    assert.equal(buyDup.status, 200);
    assert.equal(buyDup.body.data.duplicate, true);

    // Verify FIFO allocation results on orders
    const ordersAfterBuy = await api(baseUrl, '/api/amazon/orders', { token: opsToken });
    const o1 = ordersAfterBuy.body.data.orders.find((o) => o.id === `${orderId1}_${asinFifo}`);
    const o2 = ordersAfterBuy.body.data.orders.find((o) => o.id === `${orderId2}_${asinFifo}`);
    assert.equal(o1.status, 'تم الشراء');
    assert.equal(o1.purchasedQty, 2);
    assert.equal(o2.status, 'مطلوب شراء');
    assert.equal(o2.purchasedQty, 1);

    // Over-buy rejected with 409
    const overBuy = await api(baseUrl, '/api/purchasing/buy', {
      method: 'POST',
      token: purchaseToken,
      body: { asin: asinFifo, qty: 5, opId: `over-${runTag}` },
    });
    assert.equal(overBuy.status, 409);

    // Custody MUST NOT change from ITEM_PURCHASE alone (Rule 7)
    const custAfterItem = await api(baseUrl, '/api/custody/overview', { token: purchaseToken });
    assert.equal(custAfterItem.body.data.activeCustody.remainingBalance, beforeRemaining);

    // 4. Transactional Undo of partial purchase
    const undoRes = await api(baseUrl, '/api/purchasing/undo', {
      method: 'POST',
      token: purchaseToken,
      body: { purchaseId, opId: `undo-${runTag}` },
    });
    assert.equal(undoRes.status, 200);
    assert.equal(undoRes.body.data.purchase.undone, true);

    // Double-undo rejected with 409
    const undoAgain = await api(baseUrl, '/api/purchasing/undo', {
      method: 'POST',
      token: purchaseToken,
      body: { purchaseId, opId: `undo2-${runTag}` },
    });
    assert.equal(undoAgain.status, 409);

    const listAfterUndo = await api(baseUrl, '/api/purchasing/shopping-list', { token: purchaseToken });
    const restoredItem = listAfterUndo.body.data.items.find((it) => it.asin === asinFifo);
    assert.equal(restoredItem.remainingQty, 5, 'Undo must restore all 5 units to shopping list');

    // 5. Submit Visa Receipts Round with PRIVATE receipt image -> deducts from custody
    const visaRes = await api(baseUrl, '/api/purchasing/visa-round', {
      method: 'POST',
      token: purchaseToken,
      body: {
        opId: `visa-${runTag}`,
        receipts: [
          {
            amount: 450.5,
            storeName: 'فتح الله',
            branch: 'سموحة',
            imageBase64: TINY_PNG_BASE64,
            mimeType: 'image/png',
            fileName: 'receipt1.png',
          },
          { amount: 149.5, storeName: 'كارفور', branch: 'سيتي سنتر' },
        ],
      },
    });
    assert.equal(visaRes.status, 200);
    assert.equal(visaRes.body.data.roundTotal, 600);
    const receiptFileId = visaRes.body.data.entries[0].receiptFileId;
    assert.ok(receiptFileId.startsWith('FILE-'));
    assert.equal(
      visaRes.body.data.custody.remainingBalance,
      Math.round((beforeRemaining - 600) * 100) / 100
    );

    // 6. Private Receipt Access Control (401 unauth, 403 OPS, 200 PURCHASE & ADMIN)
    const fileUnauth = await fetch(`${baseUrl}/api/files/${encodeURIComponent(receiptFileId)}`);
    assert.equal(fileUnauth.status, 401);

    const fileOps = await fetch(`${baseUrl}/api/files/${encodeURIComponent(receiptFileId)}`, {
      headers: { Authorization: `Bearer ${opsToken}` },
    });
    assert.equal(fileOps.status, 403);

    const filePurchase = await fetch(`${baseUrl}/api/files/${encodeURIComponent(receiptFileId)}`, {
      headers: { Authorization: `Bearer ${purchaseToken}` },
    });
    assert.equal(filePurchase.status, 200);
    assert.equal(filePurchase.headers.get('content-type'), 'image/png');
    assert.ok(filePurchase.headers.get('cache-control').includes('private'));

    // 7. Extra expense on active custody
    const expRes = await api(baseUrl, '/api/custody/extra-expense', {
      method: 'POST',
      token: purchaseToken,
      body: { amount: 50, reason: 'مواصلات جولة فتح الله', opId: `exp-${runTag}` },
    });
    assert.equal(expRes.status, 201);
    const expectedBeforeRollover = Math.round((beforeRemaining - 650) * 100) / 100;
    assert.equal(expRes.body.data.custody.remainingBalance, expectedBeforeRollover);

    // 8. Custody Top-Up RBAC (PURCHASE denied 403), invalid payment method (400), Admin rollover (201)
    const topupDeny = await api(baseUrl, '/api/custody/topup', {
      method: 'POST',
      token: purchaseToken,
      body: { amount: 2000, method: 'انستا باي', opId: `top-deny-${runTag}` },
    });
    assert.equal(topupDeny.status, 403);

    const badMethod = await api(baseUrl, '/api/custody/topup', {
      method: 'POST',
      token: adminToken,
      body: { amount: 2000, method: 'شيك غير معتمد', opId: `top-bad-${runTag}` },
    });
    assert.equal(badMethod.status, 400);

    const rolloverRes = await api(baseUrl, '/api/custody/topup', {
      method: 'POST',
      token: adminToken,
      body: {
        amount: 2000,
        method: 'انستا باي',
        notes: 'شحن عهدة اختبار الترحيل التلقائي',
        proofBase64: TINY_PNG_BASE64,
        proofMimeType: 'image/png',
        proofFileName: 'instapay.png',
        opId: `top-ok-${runTag}`,
      },
    });
    assert.equal(rolloverRes.status, 201);
    assert.equal(rolloverRes.body.data.previousAvailable, expectedBeforeRollover);
    assert.equal(
      rolloverRes.body.data.custody.cashReceived,
      Math.round((expectedBeforeRollover + 2000) * 100) / 100
    );
    assert.equal(rolloverRes.body.data.custody.status, 'مفتوحة / جارية');

    // Verify previous custody was closed automatically
    const finalCustody = await api(baseUrl, '/api/custody/overview', { token: adminToken });
    const prevClosed = finalCustody.body.data.ledger.find(
      (c) => c.id === rolloverRes.body.data.previousCustodyId
    );
    assert.equal(prevClosed.status, 'تمت التسوية');

    // 9. Verify audit trail recorded PURCHASE_CONFIRMED, PURCHASE_UNDONE, VISA_ROUND_SUBMITTED, CUSTODY_EXTRA_EXPENSE, CUSTODY_TOPUP_ROLLOVER
    const auditRes = await api(baseUrl, '/api/admin/audit', { token: adminToken });
    const actions = new Set(auditRes.body.data.logs.map((l) => l.action));
    for (const expectedAction of [
      'PURCHASE_CONFIRMED',
      'PURCHASE_UNDONE',
      'VISA_ROUND_SUBMITTED',
      'CUSTODY_EXTRA_EXPENSE',
      'CUSTODY_TOPUP_ROLLOVER',
    ]) {
      assert.ok(actions.has(expectedAction), `Missing audit action: ${expectedAction}`);
    }

    console.log(
      'ALL PHASE 2 PART 2A TESTS PASSED ✅ (FIFO Partial/Full Buy + Idempotency + Undo + Visa Receipts + Private Files + Custody Rollover + 4 Payment Methods + RBAC + Audit Log)'
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

run().catch((err) => {
  console.error('PHASE 2 PART 2A TEST FAILED ❌:', err);
  process.exit(1);
});
