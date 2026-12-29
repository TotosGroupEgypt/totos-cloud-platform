import crypto from 'node:crypto';
import {
  ORDER_STATUSES,
  PAYMENT_METHODS,
  SAFET_STATUSES,
  addDaysIso,
  cairoTodayIso,
  clampInt,
  clampNum,
  cleanStr,
  daysBetweenIso,
  db,
  hasPerm,
  isCairoFriday,
  isValidAsin,
  isValidDocId,
  isValidHttpsUrl,
  isValidIsoDate,
  recordAudit,
  requireAuth,
  requirePerm,
  sendServerError,
  toNum,
  validPaymentMethod,
  verifyPrivateFileLink,
} from '../context.js';

const VALID_WH_ACTIONS = new Set(['IN', 'OUT', 'DAMAGE', 'RETURN_GOOD', 'RETURN_DAMAGED']);
const RECEIVING_ALLOWED_STATUSES = new Set(['تم الاستلام بالمخزن', 'مطلوب شراء']);
const VALID_MGMT_TABS = new Set(['safet', 'task_calendar', 'returns', 'deduction', 'pickup', 'products']);
const VALID_STATUS_BY_TAB = {
  safet: SAFET_STATUSES,
  pickup: ['Pending', 'Done', 'Day Off'],
  returns: ['Pending Confirmation', 'Confirmed', 'Delivered', 'Returned'],
  task_calendar: ['Pending', 'In Progress', 'Done', 'Cancelled'],
  deduction: ['Pending', 'Resolved', 'Disputed', 'Closed'],
  products: ['Active', 'Inactive', 'Out of Stock'],
};

async function commitUpdatesChunked(updates) {
  for (let i = 0; i < updates.length; i += 450) {
    const batch = db.batch();
    for (const u of updates.slice(i, i + 450)) {
      if (u.type === 'set') batch.set(u.ref, u.data);
      else batch.update(u.ref, u.data);
    }
    await batch.commit();
  }
}

export async function syncRefusedDeliveryTask(orderId, deductionDate, actor) {
  if (!orderId) return;
  const followUpDate = addDaysIso(deductionDate || cairoTodayIso(), 21);
  const daysPassed = Math.max(0, -(daysBetweenIso(deductionDate || cairoTodayIso()) ?? 0));
  const existing = await db
    .collection('amazon_mgmt2027')
    .where('tab', '==', 'task_calendar')
    .where('orderId', '==', orderId)
    .where('title', '==', '↩️ Return Follow Up')
    .limit(1)
    .get();
  const status = daysPassed >= 21 ? 'Pending' : 'In Progress';
  const note =
    daysPassed >= 21
      ? '⚠️ الأوردر مطلوب Safe-T (تجاوز 21 يوماً)'
      : 'متابعة مرتجع Refused Delivery (21 يوماً)';
  const payload = {
    tab: 'task_calendar',
    title: '↩️ Return Follow Up',
    orderId,
    date: followUpDate,
    status,
    priority: daysPassed >= 21 ? 'High' : 'Medium',
    assignedTo: actor?.name || 'Mohamed',
    note,
    updatedAt: new Date().toISOString(),
  };
  if (existing.empty) await db.collection('amazon_mgmt2027').add(payload);
  else await existing.docs[0].ref.update(payload);
}

export async function syncSafeTLifecycle(orderId, safetStatus, followUpDate, claimId, actor) {
  if (!orderId) return;
  const tasksSnap = await db
    .collection('amazon_mgmt2027')
    .where('tab', '==', 'task_calendar')
    .where('orderId', '==', orderId)
    .get();

  const isClosed = safetStatus === 'Granted' || safetStatus === 'Denied';
  const closeNote =
    safetStatus === 'Granted'
      ? 'تم فتح مطالبة Safe-T وتم التعويض ✅'
      : safetStatus === 'Denied'
        ? 'تم فتح مطالبة Safe-T وتم الرفض ❌'
        : `تم فتح مطالبة Safe-T (${claimId || orderId})`;

  const ops = [];
  let hasSafetTask = false;
  tasksSnap.docs.forEach((d) => {
    const t = d.data();
    if (t.title === '🛡️ Safe-T Follow Up') {
      hasSafetTask = true;
      ops.push({
        type: 'update',
        ref: d.ref,
        data: {
          status: isClosed ? 'Done' : 'Pending',
          date: followUpDate || t.date,
          note: closeNote,
          updatedAt: new Date().toISOString(),
        },
      });
    } else if (t.title === '↩️ Return Follow Up') {
      ops.push({
        type: 'update',
        ref: d.ref,
        data: {
          status: isClosed ? 'Done' : 'In Progress',
          note: closeNote,
          updatedAt: new Date().toISOString(),
        },
      });
    }
  });
  if (!hasSafetTask) {
    ops.push({
      type: 'set',
      ref: db.collection('amazon_mgmt2027').doc(),
      data: {
        tab: 'task_calendar',
        title: '🛡️ Safe-T Follow Up',
        orderId,
        claimId: claimId || '',
        date: followUpDate || addDaysIso(cairoTodayIso(), 2),
        status: isClosed ? 'Done' : 'Pending',
        priority: 'High',
        assignedTo: actor.name || 'Mohamed',
        note: closeNote,
        updatedAt: new Date().toISOString(),
      },
    });
  }
  await commitUpdatesChunked(ops);
}

const ASIN_IMG_CACHE = new Map();
const ASIN_IMG_CACHE_MAX = 400;
const ASIN_IMG_TTL_MS = 24 * 60 * 60 * 1000;

function makeAsinPlaceholderSvg(asin) {
  const safe = String(asin || 'ITEM').replace(/[^A-Z0-9-]/gi, '').slice(0, 12);
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
      <rect width="240" height="240" rx="20" fill="#121722"/>
      <rect x="10" y="10" width="220" height="220" rx="14" fill="none" stroke="#f97316" stroke-opacity="0.35" stroke-width="2"/>
      <path d="M120 62l42 24v48l-42 24-42-24V86l42-24z" fill="none" stroke="#f97316" stroke-width="5" stroke-linejoin="round"/>
      <path d="M78 86l42 24 42-24M120 110v48" fill="none" stroke="#f97316" stroke-width="5" stroke-linejoin="round"/>
      <text x="120" y="196" text-anchor="middle" fill="#e2e8f0" font-family="sans-serif" font-size="16" font-weight="700">${safe}</text>
    </svg>`,
    'utf8'
  );
}

async function resolveAsinImage(asin) {
  const now = Date.now();
  const cached = ASIN_IMG_CACHE.get(asin);
  if (cached && now - cached.at < ASIN_IMG_TTL_MS) return cached;

  const candidates = [
    `https://images-eu.ssl-images-amazon.com/images/P/${asin}.01.LZZZZZZZ.jpg`,
    `https://images-eu.ssl-images-amazon.com/images/P/${asin}.01._SCRM_.jpg`,
    `https://images-eu.ssl-images-amazon.com/images/P/${asin}.01._SL500_.jpg`,
    `https://images-na.ssl-images-amazon.com/images/P/${asin}.01.LZZZZZZZ.jpg`,
  ];
  let result = null;
  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TotosGroupBot/1.0)' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const ct = String(res.headers.get('content-type') || '').toLowerCase();
      if (!ct.startsWith('image/')) continue;
      const arr = await res.arrayBuffer();
      // Reject Amazon's 43-byte 1x1 transparent GIF placeholder
      if (arr.byteLength < 1000) continue;
      result = { buf: Buffer.from(arr), contentType: ct.split(';')[0], at: now };
      break;
    } catch {
      // try next CDN variant
    }
  }
  if (!result) {
    result = { buf: makeAsinPlaceholderSvg(asin), contentType: 'image/svg+xml', at: now };
  }
  if (ASIN_IMG_CACHE.size >= ASIN_IMG_CACHE_MAX) {
    const firstKey = ASIN_IMG_CACHE.keys().next().value;
    if (firstKey) ASIN_IMG_CACHE.delete(firstKey);
  }
  ASIN_IMG_CACHE.set(asin, result);
  return result;
}

export function registerAmazonRoutes(app) {
  // ======================== SMART PRODUCT IMAGE RESOLVER ========================
  app.get('/api/amazon/image/:asin', async (req, res) => {
    const asin = cleanStr(req.params.asin, 20).toUpperCase();
    if (!isValidAsin(asin)) {
      return res.status(400).type('image/svg+xml').send(makeAsinPlaceholderSvg('ITEM'));
    }
    try {
      const resolved = await resolveAsinImage(asin);
      res.setHeader('Content-Type', resolved.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(resolved.buf);
    } catch {
      res.setHeader('Content-Type', 'image/svg+xml');
      return res.send(makeAsinPlaceholderSvg(asin));
    }
  });

  // ======================== ORDERS, SHOPPING & RECEIVING ========================
  app.get(
    '/api/amazon/orders',
    requireAuth,
    requirePerm('ops', 'procurement', 'receiving'),
    async (req, res) => {
      try {
        const canOps = hasPerm(req.user, 'ops');
        const canProc = hasPerm(req.user, 'procurement');
        const canRecv = hasPerm(req.user, 'receiving');

        const [snap, whSnap] = await Promise.all([
          db.collection('amazon_orders').orderBy('createdAt', 'desc').limit(300).get(),
          db.collection('amazon_warehouse').limit(400).get(),
        ]);
        const whByAsin = new Map();
        whSnap.docs.forEach((d) => {
          const w = d.data();
          const a = cleanStr(w.asin, 20).toUpperCase();
          if (a && !whByAsin.has(a)) {
            whByAsin.set(a, { nameAr: cleanStr(w.nameAr, 240), nameEn: cleanStr(w.nameEn, 240) });
          }
        });
        const hasArabic = (s) => /[\u0600-\u06FF]/.test(String(s || ''));
        const allOrders = snap.docs.map((d) => {
          const raw = { id: d.id, ...d.data() };
          const asin = cleanStr(raw.asin, 20).toUpperCase();
          const whMeta = asin ? whByAsin.get(asin) || {} : {};
          const smartImg = isValidAsin(asin) ? `/api/amazon/image/${asin}` : '';
          const rawImg = cleanStr(raw.imageUrl, 400);
          const useSmart = !rawImg || /images-eu\.ssl-images-amazon\.com\/images\/P\/.*_SCRM_\.jpg/i.test(rawImg);
          const nameAr = cleanStr(raw.nameAr, 240) || whMeta.nameAr || (hasArabic(raw.productName) ? cleanStr(raw.productName, 240) : '');
          const nameEn = cleanStr(raw.nameEn, 240) || whMeta.nameEn || (!hasArabic(raw.productName) ? cleanStr(raw.productName, 240) : '');
          return {
            ...raw,
            asin,
            nameAr,
            nameEn,
            imageUrl: useSmart ? smartImg : rawImg,
            amazonUrl: isValidAsin(asin) ? `https://www.amazon.eg/dp/${asin}` : '',
          };
        });

        let shoppingList = [];
        if (canOps || canProc) {
          const shoppingMap = new Map();
          allOrders
            .filter((o) => o.status === 'مطلوب شراء')
            .forEach((o) => {
              const rem = Math.max(0, toNum(o.qty, 1) - toNum(o.purchasedQty, 0));
              if (rem <= 0) return;
              const key = (o.asin || o.productName).toUpperCase();
              const cur = shoppingMap.get(key) || {
                asin: o.asin,
                productName: o.productName,
                nameAr: o.nameAr,
                nameEn: o.nameEn,
                amazonUrl: o.amazonUrl,
                totalQty: 0,
                orderIds: [],
                preferredStore: o.preferredStore || 'غير محدد',
                opsNotes: [],
                imageUrl: o.imageUrl,
              };
              cur.totalQty += rem;
              cur.orderIds.push(o.orderId);
              if (o.opsNotes) cur.opsNotes.push(o.opsNotes);
              shoppingMap.set(key, cur);
            });
          shoppingList = Array.from(shoppingMap.values());
        }

        res.json({
          success: true,
          orders: canOps ? allOrders : [],
          shoppingList,
          receivingList: canOps || canRecv ? allOrders.filter((o) => o.status === 'تم الشراء') : [],
        });
      } catch (err) {
        return sendServerError(res, 'amazon_orders_get', err);
      }
    }
  );

  app.post('/api/amazon/orders', requireAuth, requirePerm('ops'), async (req, res) => {
    try {
      const b = req.body || {};
      const asin = cleanStr(b.asin, 20).toUpperCase();
      if (asin && !isValidAsin(asin)) {
        return res.status(400).json({ success: false, error: 'رمز ASIN غير صالح.' });
      }
      const orderId = cleanStr(b.orderId, 40) || `MAN-${Date.now().toString().slice(-7)}`;
      const nameAr = cleanStr(b.nameAr, 240);
      const nameEn = cleanStr(b.nameEn, 240);
      const productName = cleanStr(b.productName, 240) || nameAr || nameEn;
      if (!productName) return res.status(400).json({ success: false, error: 'اسم المنتج مطلوب.' });
      if (!isValidHttpsUrl(b.imageUrl)) {
        return res.status(400).json({ success: false, error: 'رابط الصورة يجب أن يبدأ بـ https://' });
      }
      const shipBy = cleanStr(b.shipBy || addDaysIso(cairoTodayIso(), 2), 20);
      if (!isValidIsoDate(shipBy)) {
        return res.status(400).json({ success: false, error: 'تاريخ الشحن غير صالح (YYYY-MM-DD).' });
      }
      const status = ORDER_STATUSES.includes(b.status) ? b.status : 'قيد المراجعة';
      const rec = {
        orderId,
        asin,
        productName,
        nameAr,
        nameEn,
        qty: clampInt(b.qty, 1, 10000, 1),
        purchasedQty: 0,
        shipBy,
        status,
        opsNotes: cleanStr(b.opsNotes, 400),
        preferredStore: cleanStr(b.preferredStore || 'غير محدد', 100),
        imageUrl:
          cleanStr(b.imageUrl, 400) ||
          (isValidAsin(asin)
            ? `https://images-eu.ssl-images-amazon.com/images/P/${asin}.01._SCRM_.jpg`
            : ''),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const ref = await db.collection('amazon_orders').add(rec);
      await recordAudit(req.user, 'totos_amazon_store', 'amazon_create_order', `إضافة طلب ${orderId} (${productName})`);
      res.json({ success: true, id: ref.id, order: { id: ref.id, ...rec } });
    } catch (err) {
      return sendServerError(res, 'amazon_orders_post', err);
    }
  });

  app.patch(
    '/api/amazon/orders/:id/decision',
    requireAuth,
    requirePerm('ops', 'receiving'),
    async (req, res) => {
      try {
        if (!isValidDocId(req.params.id)) {
          return res.status(400).json({ success: false, error: 'معرّف الطلب غير صالح.' });
        }
        const { status, opsNotes, preferredStore, nameAr, nameEn } = req.body || {};
        if (status !== undefined && !ORDER_STATUSES.includes(status)) {
          return res.status(400).json({ success: false, error: 'حالة الطلب غير صالحة.' });
        }
        const isOps = hasPerm(req.user, 'ops');
        const ref = db.collection('amazon_orders').doc(req.params.id);

        const orderId = await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists) {
            const e = new Error('الطلب غير موجود.');
            e.statusCode = 404;
            throw e;
          }
          const cur = snap.data();
          if (!isOps) {
            if (cur.status !== 'تم الشراء' || !RECEIVING_ALLOWED_STATUSES.has(status)) {
              const e = new Error('صلاحية الاستلام تسمح فقط بقبول أو إرجاع الطلبات المشتراة.');
              e.statusCode = 403;
              throw e;
            }
          }
          const patch = {
            ...(status ? { status } : {}),
            ...(isOps && opsNotes !== undefined ? { opsNotes: cleanStr(opsNotes, 400) } : {}),
            ...(isOps && preferredStore !== undefined ? { preferredStore: cleanStr(preferredStore, 100) } : {}),
            ...(isOps && nameAr !== undefined ? { nameAr: cleanStr(nameAr, 240) } : {}),
            ...(isOps && nameEn !== undefined ? { nameEn: cleanStr(nameEn, 240) } : {}),
            ...(status === 'مطلوب شراء' ? { purchasedQty: 0 } : {}),
            updatedAt: new Date().toISOString(),
          };
          tx.update(ref, patch);
          return cur.orderId;
        });

        await recordAudit(
          req.user,
          'totos_amazon_store',
          'ops_decision',
          `تحديث الطلب ${orderId} → ${status || 'ملاحظة'}`
        );
        res.json({ success: true });
      } catch (err) {
        if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
        return sendServerError(res, 'amazon_order_decision', err);
      }
    }
  );

  app.post(
    '/api/amazon/shopping/purchase',
    requireAuth,
    requirePerm('procurement', 'admin'),
    async (req, res) => {
      try {
        const asin = cleanStr(req.body?.asin, 20).toUpperCase();
        if (!isValidAsin(asin)) {
          return res.status(400).json({ success: false, error: 'رمز ASIN مطلوب ويجب أن يكون صالحاً.' });
        }
        const qtyRequested = clampInt(req.body?.qty, 1, 10000, 1);

        const updatedCount = await db.runTransaction(async (tx) => {
          const snap = await tx.get(
            db
              .collection('amazon_orders')
              .where('asin', '==', asin)
              .where('status', '==', 'مطلوب شراء')
              .limit(200)
          );
          const docs = snap.docs.sort((a, b) =>
            String(a.data().createdAt || '').localeCompare(String(b.data().createdAt || ''))
          );
          let remainingToBuy = qtyRequested;
          let count = 0;
          const now = new Date().toISOString();
          for (const d of docs) {
            if (remainingToBuy <= 0) break;
            const o = d.data();
            const needed = Math.max(0, toNum(o.qty, 1) - toNum(o.purchasedQty, 0));
            if (needed <= 0) continue;
            const take = Math.min(needed, remainingToBuy);
            const newPurchased = toNum(o.purchasedQty, 0) + take;
            const done = newPurchased >= toNum(o.qty, 1);
            tx.update(d.ref, {
              purchasedQty: newPurchased,
              status: done ? 'تم الشراء' : 'مطلوب شراء',
              updatedAt: now,
            });
            remainingToBuy -= take;
            count += 1;
          }
          return count;
        });

        await recordAudit(
          req.user,
          'totos_amazon_store',
          'procurement_purchase',
          `تأكيد شراء ASIN ${asin} بواسطة مسئول المشتريات (${req.user.name})`
        );
        res.json({ success: true, updatedCount });
      } catch (err) {
        return sendServerError(res, 'amazon_purchase', err);
      }
    }
  );

  // ======================== CUSTODY ========================
  app.get('/api/amazon/custody', requireAuth, requirePerm('procurement', 'admin'), async (_req, res) => {
    try {
      const snap = await db.collection('amazon_custody').orderBy('createdAt', 'desc').limit(60).get();
      res.json({
        success: true,
        shifts: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
        paymentMethods: PAYMENT_METHODS,
      });
    } catch (err) {
      return sendServerError(res, 'amazon_custody_get', err);
    }
  });

  app.post('/api/amazon/custody/topup', requireAuth, requirePerm('admin'), async (req, res) => {
    try {
      const amount = toNum(req.body?.amount, 0);
      if (amount <= 0 || amount > 10000000) {
        return res.status(400).json({ success: false, error: 'المبلغ يجب أن يكون أكبر من صفر وأقل من 10,000,000.' });
      }
      const paymentMethod = validPaymentMethod(req.body?.paymentMethod, 'تحويل بنكي');
      const officerName = cleanStr(req.body?.officerName || 'فريق المشتريات', 120);
      const notes = cleanStr(req.body?.notes, 300);

      const result = await db.runTransaction(async (tx) => {
        const [openSnap, proofFileId] = await Promise.all([
          tx.get(db.collection('amazon_custody').where('status', '==', 'مفتوحة / جارية')),
          verifyPrivateFileLink(req.body?.proofFileId, 'totos_amazon_store', 'procurement', req.user, tx),
        ]);
        let carryover = 0;
        openSnap.docs.forEach((d) => {
          carryover += toNum(d.data().remainingBalance, 0);
          tx.update(d.ref, { status: 'تمت التسوية', closedAt: new Date().toISOString() });
        });
        const newCash = Number((carryover + amount).toFixed(2));
        const code = `CST-${cairoTodayIso().replace(/-/g, '')}-${crypto.randomInt(10, 99)}`;
        const newRef = db.collection('amazon_custody').doc();
        const shift = {
          custodyCode: code,
          officerName,
          cashReceived: newCash,
          addedAmount: Number(amount.toFixed(2)),
          carryover: Number(carryover.toFixed(2)),
          totalSpent: 0,
          remainingBalance: newCash,
          paymentMethod,
          notes,
          proofFileId,
          expenses: [],
          status: 'مفتوحة / جارية',
          createdAt: new Date().toISOString(),
        };
        tx.set(newRef, shift);
        return { id: newRef.id, ...shift };
      });
      await recordAudit(
        req.user,
        'totos_amazon_store',
        'custody_topup',
        `شحن عهدة ${result.custodyCode} بمبلغ ${amount} ج.م (${paymentMethod})`
      );
      res.json({ success: true, shift: result });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'amazon_custody_topup', err);
    }
  });

  app.post('/api/amazon/custody/expense', requireAuth, requirePerm('procurement', 'admin'), async (req, res) => {
    try {
      const amount = toNum(req.body?.amount, 0);
      if (amount <= 0 || amount > 10000000) {
        return res.status(400).json({ success: false, error: 'قيمة الريسيت غير صالحة.' });
      }
      const store = cleanStr(req.body?.store || 'سوبر ماركت', 100);
      const updated = await db.runTransaction(async (tx) => {
        const [openSnap, proofFileId] = await Promise.all([
          tx.get(db.collection('amazon_custody').where('status', '==', 'مفتوحة / جارية').limit(1)),
          verifyPrivateFileLink(req.body?.proofFileId, 'totos_amazon_store', 'procurement', req.user, tx),
        ]);
        if (openSnap.empty) {
          const e = new Error('لا توجد عهدة مفتوحة حالياً.');
          e.statusCode = 409;
          throw e;
        }
        const doc = openSnap.docs[0];
        const d = doc.data();
        const curExpenses = Array.isArray(d.expenses) ? d.expenses : [];
        if (curExpenses.length >= 200) {
          const e = new Error('تم الوصول للحد الأقصى لعدد الريسيتات في العهدة الحالية؛ يرجى تسوية العهدة وفتح أخرى.');
          e.statusCode = 400;
          throw e;
        }
        const newSpent = Number((toNum(d.totalSpent, 0) + amount).toFixed(2));
        const newRem = Number((toNum(d.cashReceived, 0) - newSpent).toFixed(2));
        const exp = {
          id: crypto.randomUUID().slice(0, 8),
          store,
          amount: Number(amount.toFixed(2)),
          proofFileId,
          by: req.user.name,
          at: new Date().toISOString(),
        };
        tx.update(doc.ref, {
          totalSpent: newSpent,
          remainingBalance: newRem,
          expenses: [...curExpenses, exp],
        });
        return { custodyCode: d.custodyCode, remainingBalance: newRem };
      });
      await recordAudit(
        req.user,
        'totos_amazon_store',
        'custody_expense',
        `تسجيل ريسيت ${store} بمبلغ ${amount} ج.م`
      );
      res.json({ success: true, ...updated });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'amazon_custody_expense', err);
    }
  });

  // ======================== WAREHOUSE ========================
  app.get('/api/amazon/warehouse', requireAuth, requirePerm('warehouse', 'ops'), async (_req, res) => {
    try {
      const snap = await db.collection('amazon_warehouse').limit(400).get();
      res.json({ success: true, products: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
    } catch (err) {
      return sendServerError(res, 'amazon_warehouse_get', err);
    }
  });

  app.post('/api/amazon/warehouse/products', requireAuth, requirePerm('warehouse'), async (req, res) => {
    try {
      const b = req.body || {};
      const sku = cleanStr(b.sku, 60).toUpperCase() || `SKU-${Date.now().toString().slice(-6)}`;
      if (!isValidDocId(sku)) {
        return res.status(400).json({ success: false, error: 'كود SKU غير صالح.' });
      }
      const nameAr = cleanStr(b.nameAr, 200);
      if (!nameAr) return res.status(400).json({ success: false, error: 'اسم المنتج مطلوب.' });
      const asin = cleanStr(b.asin, 20).toUpperCase();
      if (asin && !isValidAsin(asin)) {
        return res.status(400).json({ success: false, error: 'صيغة ASIN غير صالحة.' });
      }
      const stock = clampInt(b.stock, 0, 1000000, 0);
      const reorderLevel = clampInt(b.reorderLevel, 0, 1000000, 3);
      const status = stock <= 0 ? 'نافد' : stock <= reorderLevel ? 'منخفض' : 'متوفر';
      const rec = {
        sku,
        nameAr,
        nameEn: cleanStr(b.nameEn, 200),
        barcode: cleanStr(b.barcode, 60),
        asin,
        shelf: cleanStr(b.shelf || 'A1', 30).toUpperCase(),
        stock,
        reorderLevel,
        status,
        updatedAt: new Date().toISOString(),
      };
      const ref = db.collection('amazon_warehouse').doc(sku);
      await ref.set(rec, { merge: true });
      await recordAudit(req.user, 'totos_amazon_store', 'warehouse_save_product', `حفظ صنف بالمخزن ${sku} (${nameAr})`);
      res.json({ success: true, product: { id: sku, ...rec } });
    } catch (err) {
      return sendServerError(res, 'amazon_warehouse_save', err);
    }
  });

  app.post('/api/amazon/warehouse/move', requireAuth, requirePerm('warehouse'), async (req, res) => {
    try {
      const { sku, action, qty, note } = req.body || {};
      const cleanSku = cleanStr(sku, 60).toUpperCase();
      if (!isValidDocId(cleanSku)) {
        return res.status(400).json({ success: false, error: 'كود SKU غير صالح.' });
      }
      if (!VALID_WH_ACTIONS.has(String(action))) {
        return res.status(400).json({ success: false, error: 'نوع حركة المخزن غير صالح.' });
      }
      const count = clampInt(qty, 1, 100000, 1);
      const ref = db.collection('amazon_warehouse').doc(cleanSku);
      const out = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
          const e = new Error('الصنف غير موجود في المخزن.');
          e.statusCode = 404;
          throw e;
        }
        const d = snap.data();
        let delta = 0;
        if (action === 'IN' || action === 'RETURN_GOOD') delta = count;
        else if (action === 'OUT') delta = -count;
        else if (action === 'DAMAGE' || action === 'RETURN_DAMAGED') delta = 0;
        const newStock = Math.max(0, toNum(d.stock, 0) + delta);
        const status = newStock <= 0 ? 'نافد' : newStock <= toNum(d.reorderLevel, 3) ? 'منخفض' : 'متوفر';
        tx.update(ref, { stock: newStock, status, updatedAt: new Date().toISOString() });
        return { sku: d.sku, newStock, status };
      });
      await recordAudit(
        req.user,
        'totos_amazon_store',
        'warehouse_move',
        `حركة مخزن (${action}) للصنف ${out.sku} × ${count} ${cleanStr(note, 100)}`
      );
      res.json({ success: true, ...out });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'amazon_warehouse_move', err);
    }
  });

  // ======================== MANAGEMENT 2027 ========================
  app.get('/api/amazon/mgmt2027', requireAuth, requirePerm('mgmt2027', 'pickup', 'ops'), async (req, res) => {
    try {
      const canFull = hasPerm(req.user, 'mgmt2027', 'ops');
      const snap = await db.collection('amazon_mgmt2027').limit(500).get();
      const today = cairoTodayIso();
      const all = snap.docs.map((d) => {
        const rec = { id: d.id, ...d.data() };
        if (rec.tab === 'safet') {
          rec.daysLeft =
            rec.status === 'Granted'
              ? '✅'
              : rec.status === 'Denied'
                ? '❌'
                : daysBetweenIso(rec.date, today);
        } else if (rec.tab === 'task_calendar') {
          rec.daysLeft =
            rec.status === 'Done'
              ? '✅'
              : rec.status === 'Cancelled'
                ? '❌'
                : daysBetweenIso(rec.date, today);
        } else if (rec.tab === 'deduction') {
          rec.daysPassed = Math.max(0, -(daysBetweenIso(rec.date, today) ?? 0));
        }
        return rec;
      });

      const returns = all
        .filter((r) => r.tab === 'returns')
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      const pickup = all
        .filter((r) => r.tab === 'pickup')
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

      const todayPickup = pickup.find((p) => p.date === today) || {
        date: today,
        otp: '',
        ordersScanned: [],
        returnsCount: returns.filter((r) => r.date === today && !r.confirmed).length,
        status: isCairoFriday(today) ? 'Day Off' : 'Pending',
      };

      if (!canFull) {
        return res.json({
          success: true,
          today,
          isFriday: isCairoFriday(today),
          todayPickup,
          tabs: { safet: [], task_calendar: [], returns: [], deduction: [], pickup: [todayPickup], products: [] },
        });
      }

      const sortOpenFirst = (list, closedStatuses) =>
        list.sort((a, b) => {
          const aClosed = closedStatuses.includes(a.status) ? 1 : 0;
          const bClosed = closedStatuses.includes(b.status) ? 1 : 0;
          if (aClosed !== bClosed) return aClosed - bClosed;
          const da = typeof a.daysLeft === 'number' ? a.daysLeft : 99999;
          const dbv = typeof b.daysLeft === 'number' ? b.daysLeft : 99999;
          return aClosed === 0 ? da - dbv : String(b.date || '').localeCompare(String(a.date || ''));
        });

      const safet = sortOpenFirst(
        all.filter((r) => r.tab === 'safet'),
        ['Granted', 'Denied']
      );
      const tasks = sortOpenFirst(
        all.filter((r) => r.tab === 'task_calendar'),
        ['Done', 'Cancelled']
      );
      const deduction = all
        .filter((r) => r.tab === 'deduction')
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      const products = all.filter((r) => r.tab === 'products');

      res.json({
        success: true,
        today,
        isFriday: isCairoFriday(today),
        todayPickup,
        tabs: { safet, task_calendar: tasks, returns, deduction, pickup, products },
      });
    } catch (err) {
      return sendServerError(res, 'amazon_mgmt_get', err);
    }
  });

  app.post('/api/amazon/mgmt2027/:tab', requireAuth, requirePerm('mgmt2027', 'pickup', 'ops'), async (req, res) => {
    try {
      const tab = cleanStr(req.params.tab, 30);
      const b = req.body || {};
      const today = cairoTodayIso();
      if (!VALID_MGMT_TABS.has(tab)) {
        return res.status(400).json({ success: false, error: 'تبويب غير صالح.' });
      }
      if (tab !== 'pickup' && !hasPerm(req.user, 'mgmt2027', 'ops')) {
        return res.status(403).json({ success: false, error: 'ليست لديك صلاحية تعديل هذا التبويب.' });
      }
      const baseDate = cleanStr(b.date, 20) || (tab === 'safet' ? addDaysIso(today, 2) : today);
      if (!isValidIsoDate(baseDate)) {
        return res.status(400).json({ success: false, error: 'التاريخ غير صالح (YYYY-MM-DD).' });
      }
      if (tab === 'pickup' && isCairoFriday(baseDate)) {
        return res.status(400).json({
          success: false,
          error: 'يوم الجمعة إجازة رسمية (Day Off) ولا يُسجّل فيه PickUp.',
        });
      }
      const defaultStatus =
        tab === 'safet' ? 'Open' : tab === 'returns' ? 'Pending Confirmation' : tab === 'products' ? 'Active' : 'Pending';
      const status = cleanStr(b.status, 40) || defaultStatus;
      if (!VALID_STATUS_BY_TAB[tab].includes(status)) {
        return res.status(400).json({ success: false, error: 'حالة السجل غير صالحة لهذا التبويب.' });
      }
      const cleanScanned = Array.isArray(b.ordersScanned)
        ? b.ordersScanned.map((x) => cleanStr(x, 40)).filter(Boolean).slice(0, 200)
        : [];
      const finalConfirmed = tab === 'returns' ? Boolean(b.confirmed) || status === 'Confirmed' : false;
      const finalStatus = tab === 'returns' && finalConfirmed ? 'Confirmed' : status;
      const rec = {
        tab,
        orderId: cleanStr(b.orderId, 40),
        claimId: cleanStr(b.claimId, 40),
        title: cleanStr(b.title, 240),
        date: baseDate,
        status: finalStatus,
        assignedTo: cleanStr(b.assignedTo || req.user.name || 'Mohamed', 100),
        note: cleanStr(b.note, 500),
        refundReason: cleanStr(b.refundReason, 120),
        otp: cleanStr(b.otp, 20),
        confirmed: finalConfirmed,
        itemCost: clampNum(b.itemCost, 0, 10000000, 0),
        sellingPrice: clampNum(b.sellingPrice, 0, 10000000, 0),
        ordersScanned: cleanScanned,
        updatedAt: new Date().toISOString(),
      };
      let ref;
      let savedRec = rec;
      if (tab === 'pickup') {
        ref = db.collection('amazon_mgmt2027').doc(`pickup_${baseDate}`);
        savedRec = await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          const cur = snap.exists ? snap.data() : {};
          const merged = {
            ...rec,
            note: b.note !== undefined ? rec.note : cur.note || '',
            assignedTo: b.assignedTo !== undefined ? rec.assignedTo : cur.assignedTo || rec.assignedTo,
            title: b.title !== undefined ? rec.title : cur.title || '',
            orderId: b.orderId !== undefined ? rec.orderId : cur.orderId || '',
            claimId: b.claimId !== undefined ? rec.claimId : cur.claimId || '',
            returnsCount:
              b.returnsCount !== undefined ? clampInt(b.returnsCount, 0, 500, 0) : cur.returnsCount || 0,
            otp: b.otp !== undefined ? rec.otp : cur.otp || '',
            ordersScanned:
              Array.isArray(b.ordersScanned) ? cleanScanned : Array.isArray(cur.ordersScanned) ? cur.ordersScanned : [],
            status: b.status !== undefined ? status : cur.status || 'Pending',
          };
          tx.set(ref, merged, { merge: true });
          return merged;
        });
      } else {
        ref = await db.collection('amazon_mgmt2027').add(rec);
      }
      if (tab === 'deduction' && /refused\s*delivery/i.test(savedRec.refundReason)) {
        await syncRefusedDeliveryTask(savedRec.orderId, savedRec.date, req.user);
      }
      if (tab === 'safet') {
        await syncSafeTLifecycle(savedRec.orderId, savedRec.status, savedRec.date, savedRec.claimId, req.user);
      }
      await recordAudit(
        req.user,
        'totos_amazon_store',
        `mgmt2027_create_${tab}`,
        `إضافة سجل ${tab}: ${savedRec.orderId || savedRec.title}`
      );
      res.json({ success: true, id: ref.id, record: { id: ref.id, ...savedRec } });
    } catch (err) {
      return sendServerError(res, 'amazon_mgmt_post', err);
    }
  });

  app.patch('/api/amazon/mgmt2027/:id', requireAuth, requirePerm('mgmt2027', 'pickup', 'ops'), async (req, res) => {
    try {
      if (!isValidDocId(req.params.id)) {
        return res.status(400).json({ success: false, error: 'معرّف السجل غير صالح.' });
      }
      const ref = db.collection('amazon_mgmt2027').doc(req.params.id);
      const b = req.body || {};

      const { cur, patch } = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
          const e = new Error('السجل غير موجود.');
          e.statusCode = 404;
          throw e;
        }
        const curData = snap.data();
        if (curData.tab !== 'pickup' && !hasPerm(req.user, 'mgmt2027', 'ops')) {
          const e = new Error('ليست لديك صلاحية تعديل هذا التبويب.');
          e.statusCode = 403;
          throw e;
        }

        const nextPatch = { updatedAt: new Date().toISOString() };
        if (b.status !== undefined) {
          const nextStatus = cleanStr(b.status, 40);
          const allowed = VALID_STATUS_BY_TAB[curData.tab];
          if (!allowed || !allowed.includes(nextStatus)) {
            const e = new Error('حالة السجل غير صالحة لهذا التبويب.');
            e.statusCode = 400;
            throw e;
          }
          nextPatch.status = nextStatus;
        }
        if (b.date !== undefined) {
          const nextDate = cleanStr(b.date, 20);
          if (!isValidIsoDate(nextDate)) {
            const e = new Error('التاريخ غير صالح (YYYY-MM-DD).');
            e.statusCode = 400;
            throw e;
          }
          if (curData.tab === 'pickup') {
            const e = new Error('لا يمكن تغيير تاريخ سجل PickUp؛ أنشئ سجلاً للتاريخ المطلوب مباشرة.');
            e.statusCode = 400;
            throw e;
          }
          nextPatch.date = nextDate;
          if (
            curData.tab === 'safet' &&
            !['Granted', 'Denied'].includes(nextPatch.status || curData.status) &&
            nextPatch.date !== curData.date
          ) {
            nextPatch.status = 'Under Review';
          }
        }
        if (b.note !== undefined) nextPatch.note = cleanStr(b.note, 500);
        if (curData.tab === 'returns') {
          if (nextPatch.status === 'Confirmed') {
            nextPatch.confirmed = true;
          } else if (nextPatch.status !== undefined && b.confirmed === undefined) {
            nextPatch.confirmed = false;
          }
          if (b.confirmed !== undefined) {
            nextPatch.confirmed = Boolean(b.confirmed);
            nextPatch.status = nextPatch.confirmed ? 'Confirmed' : 'Pending Confirmation';
          }
        }
        if (curData.tab === 'pickup' && b.otp !== undefined) nextPatch.otp = cleanStr(b.otp, 20);
        if (curData.tab === 'pickup' && Array.isArray(b.ordersScanned)) {
          nextPatch.ordersScanned = b.ordersScanned.map((x) => cleanStr(x, 40)).filter(Boolean).slice(0, 200);
        }

        tx.update(ref, nextPatch);
        return { cur: curData, patch: nextPatch };
      });

      if (cur.tab === 'safet') {
        await syncSafeTLifecycle(cur.orderId, patch.status || cur.status, patch.date || cur.date, cur.claimId, req.user);
      }
      if (cur.tab === 'returns' && patch.confirmed && cur.orderId) {
        const tSnap = await db
          .collection('amazon_mgmt2027')
          .where('tab', '==', 'task_calendar')
          .where('orderId', '==', cur.orderId)
          .where('title', '==', '↩️ Return Follow Up')
          .get();
        const doneAt = new Date().toISOString();
        await commitUpdatesChunked(
          tSnap.docs.map((d) => ({
            type: 'update',
            ref: d.ref,
            data: { status: 'Done', note: '✅ تم استلام المرتجع وتأكيده', updatedAt: doneAt },
          }))
        );
      }
      await recordAudit(
        req.user,
        'totos_amazon_store',
        `mgmt2027_update_${cur.tab}`,
        `تحديث ${cur.tab} (${cur.orderId || req.params.id})`
      );
      res.json({ success: true });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'amazon_mgmt_patch', err);
    }
  });

  app.delete('/api/amazon/mgmt2027/:id', requireAuth, requirePerm('mgmt2027', 'admin'), async (req, res) => {
    try {
      if (!isValidDocId(req.params.id)) {
        return res.status(400).json({ success: false, error: 'معرّف السجل غير صالح.' });
      }
      const ref = db.collection('amazon_mgmt2027').doc(req.params.id);
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ success: false, error: 'السجل غير موجود.' });
      await ref.delete();
      await recordAudit(req.user, 'totos_amazon_store', 'mgmt2027_delete', `حذف سجل ${req.params.id}`);
      res.json({ success: true });
    } catch (err) {
      return sendServerError(res, 'amazon_mgmt_delete', err);
    }
  });
}
