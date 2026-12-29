import {
  PAYMENT_METHODS,
  cairoTodayIso,
  clampInt,
  clampNum,
  cleanStr,
  daysBetweenIso,
  db,
  hasPerm,
  isValidDocId,
  isValidIsoDate,
  nextSequentialCode,
  recordAudit,
  requireAuth,
  requirePerm,
  sendServerError,
  toNum,
  validPaymentMethod,
  verifyPrivateFileLink,
} from '../context.js';

const VALID_READINESS = ['جاهزة', 'مشغولة', 'تحتاج تنظيف', 'صيانة'];
const VALID_BOOKING_STATUSES = ['مؤكد', 'قيد الإقامة', 'تم المغادرة', 'ملغي'];
const ACTIVE_BOOKING_STATUSES = ['مؤكد', 'قيد الإقامة'];

export function hasBookingOverlap(existingBookings, checkIn, checkOut, excludeId = null) {
  return existingBookings.some((bk) => {
    if (excludeId && bk.id === excludeId) return false;
    if (!ACTIVE_BOOKING_STATUSES.includes(bk.status)) return false;
    return String(bk.checkIn) < String(checkOut) && String(bk.checkOut) > String(checkIn);
  });
}

export function computeBookingTotals({ checkIn, checkOut, nightlyRate, totalAmount, paidAmount }) {
  const nights = Math.max(1, daysBetweenIso(checkOut, checkIn) ?? 1);
  const rate = Math.max(0, toNum(nightlyRate, 0));
  const total =
    toNum(totalAmount, 0) > 0
      ? Number(toNum(totalAmount, 0).toFixed(2))
      : Number((nights * rate).toFixed(2));
  const paid = Math.max(0, Number(toNum(paidAmount, 0).toFixed(2)));
  const remaining = Math.max(0, Number((total - paid).toFixed(2)));
  return { nights, nightlyRate: rate, totalAmount: total, paidAmount: paid, remainingAmount: remaining };
}

export function resolveUnitReadinessOnBookingTransition(prevStatus, nextStatus) {
  if (nextStatus === 'قيد الإقامة') return 'مشغولة';
  if (nextStatus === 'تم المغادرة') return 'تحتاج تنظيف';
  if (nextStatus === 'ملغي' && prevStatus === 'قيد الإقامة') return 'جاهزة';
  return null;
}

export function registerLodgeRoutes(app) {
  app.get(
    '/api/lodge/overview',
    requireAuth,
    requirePerm('div_lodge', 'lodge_units', 'lodge_bookings', 'lodge_expenses'),
    async (req, res) => {
      try {
        const today = cairoTodayIso();
        const canUnits = hasPerm(req.user, 'lodge_units', 'lodge_bookings');
        const canBookings = hasPerm(req.user, 'lodge_bookings');
        const canExpenses = hasPerm(req.user, 'lodge_expenses');

        const [unitsSnap, bookingsSnap, expensesSnap] = await Promise.all([
          canUnits ? db.collection('lodge_units').limit(300).get() : Promise.resolve({ docs: [] }),
          canBookings ? db.collection('lodge_bookings').limit(300).get() : Promise.resolve({ docs: [] }),
          canExpenses ? db.collection('lodge_expenses').limit(300).get() : Promise.resolve({ docs: [] }),
        ]);

        const units = unitsSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(a.unitCode || a.id).localeCompare(String(b.unitCode || b.id)));

        const bookings = bookingsSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(b.checkIn || b.createdAt || '').localeCompare(String(a.checkIn || a.createdAt || '')));

        const expenses = expensesSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(b.date || b.createdAt || '').localeCompare(String(a.date || a.createdAt || '')));

        const nonCancelled = bookings.filter((bk) => bk.status !== 'ملغي');
        const totalRevenue = Number(nonCancelled.reduce((s, b) => s + toNum(b.totalAmount, 0), 0).toFixed(2));
        const collectedRevenue = Number(nonCancelled.reduce((s, b) => s + toNum(b.paidAmount, 0), 0).toFixed(2));
        const pendingReceivables = Number(
          nonCancelled.reduce((s, b) => s + Math.max(0, toNum(b.remainingAmount, 0)), 0).toFixed(2)
        );
        const totalExpenses = Number(expenses.reduce((s, e) => s + toNum(e.amount, 0), 0).toFixed(2));

        const summary = {
          totalUnits: units.length,
          readyUnits: units.filter((u) => u.readinessStatus === 'جاهزة').length,
          occupiedUnits: units.filter((u) => u.readinessStatus === 'مشغولة').length,
          cleaningUnits: units.filter((u) => u.readinessStatus === 'تحتاج تنظيف').length,
          maintenanceUnits: units.filter((u) => u.readinessStatus === 'صيانة').length,
          activeBookings: bookings.filter((b) => ACTIVE_BOOKING_STATUSES.includes(b.status)).length,
          todayCheckIns: bookings.filter((b) => b.checkIn === today && b.status !== 'ملغي').length,
          todayCheckOuts: bookings.filter((b) => b.checkOut === today && b.status !== 'ملغي').length,
          totalRevenue,
          collectedRevenue,
          pendingReceivables,
          totalExpenses,
          netProfit: Number((collectedRevenue - totalExpenses).toFixed(2)),
        };

        res.json({
          success: true,
          today,
          units,
          bookings,
          expenses,
          summary,
          paymentMethods: PAYMENT_METHODS,
        });
      } catch (err) {
        return sendServerError(res, 'lodge_overview', err);
      }
    }
  );

  app.post('/api/lodge/units', requireAuth, requirePerm('lodge_units'), async (req, res) => {
    try {
      const b = req.body || {};
      const name = cleanStr(b.name, 140);
      if (!name) return res.status(400).json({ success: false, error: 'اسم الوحدة مطلوب.' });
      let unitCode = cleanStr(b.unitCode, 30).toUpperCase();
      if (!unitCode) {
        const snap = await db.collection('lodge_units').limit(300).get();
        unitCode = nextSequentialCode(
          'LDG',
          snap.docs.map((d) => d.data().unitCode || d.id)
        );
      }
      if (!isValidDocId(unitCode)) {
        return res.status(400).json({ success: false, error: 'كود الوحدة غير صالح.' });
      }
      const ref = db.collection('lodge_units').doc(unitCode);
      const prevSnap = await ref.get();
      const prev = prevSnap.exists ? prevSnap.data() : {};
      const readinessStatus = VALID_READINESS.includes(b.readinessStatus)
        ? b.readinessStatus
        : prev.readinessStatus || 'جاهزة';
      const doc = {
        unitCode,
        name,
        unitType: cleanStr(b.unitType || prev.unitType || 'شاليه / جناح', 60),
        capacity: clampInt(b.capacity ?? prev.capacity, 1, 100, 2),
        nightlyRate: clampNum(b.nightlyRate ?? prev.nightlyRate, 0, 1000000, 0),
        readinessStatus,
        notes: cleanStr(b.notes ?? prev.notes, 400),
        updatedAt: new Date().toISOString(),
      };
      await ref.set(doc, { merge: true });
      await recordAudit(req.user, 'totos_lodge', 'lodge_save_unit', `حفظ وحدة ضيافة ${unitCode} (${name})`);
      res.json({ success: true, unit: { id: unitCode, ...doc } });
    } catch (err) {
      return sendServerError(res, 'lodge_units_post', err);
    }
  });

  app.patch(
    '/api/lodge/units/:code/readiness',
    requireAuth,
    requirePerm('lodge_units', 'lodge_bookings'),
    async (req, res) => {
      try {
        const code = cleanStr(req.params.code, 30).toUpperCase();
        if (!isValidDocId(code)) {
          return res.status(400).json({ success: false, error: 'كود الوحدة غير صالح.' });
        }
        const readinessStatus = cleanStr(req.body?.readinessStatus, 30);
        if (!VALID_READINESS.includes(readinessStatus)) {
          return res.status(400).json({ success: false, error: 'حالة الجاهزية غير صالحة.' });
        }
        const ref = db.collection('lodge_units').doc(code);
        const snap = await ref.get();
        if (!snap.exists) return res.status(404).json({ success: false, error: 'الوحدة غير موجودة.' });
        const patch = {
          readinessStatus,
          ...(req.body?.notes !== undefined ? { notes: cleanStr(req.body.notes, 400) } : {}),
          updatedAt: new Date().toISOString(),
        };
        await ref.update(patch);
        await recordAudit(
          req.user,
          'totos_lodge',
          'lodge_update_readiness',
          `تحديث جاهزية الوحدة ${code} → ${readinessStatus}`
        );
        res.json({ success: true });
      } catch (err) {
        return sendServerError(res, 'lodge_readiness_patch', err);
      }
    }
  );

  app.post('/api/lodge/bookings', requireAuth, requirePerm('lodge_bookings'), async (req, res) => {
    try {
      const b = req.body || {};
      const unitCode = cleanStr(b.unitCode, 30).toUpperCase();
      const guestName = cleanStr(b.guestName, 140);
      const checkIn = cleanStr(b.checkIn, 20);
      const checkOut = cleanStr(b.checkOut, 20);
      if (!unitCode || !isValidDocId(unitCode) || !guestName || !checkIn || !checkOut) {
        return res.status(400).json({
          success: false,
          error: 'الوحدة الصحيحة واسم النزيل وتاريخي الدخول والمغادرة مطلوبة.',
        });
      }
      if (!isValidIsoDate(checkIn) || !isValidIsoDate(checkOut)) {
        return res.status(400).json({
          success: false,
          error: 'تواريخ الدخول والمغادرة غير صالحة (YYYY-MM-DD).',
        });
      }
      if (checkOut <= checkIn) {
        return res.status(400).json({
          success: false,
          error: 'تاريخ المغادرة يجب أن يكون بعد تاريخ الدخول.',
        });
      }
      const status = VALID_BOOKING_STATUSES.includes(b.status) ? b.status : 'مؤكد';
      const paymentMethod = validPaymentMethod(b.paymentMethod, 'تحويل بنكي');
      const isAdmin = hasPerm(req.user, 'admin');

      const created = await db.runTransaction(async (tx) => {
        const unitRef = db.collection('lodge_units').doc(unitCode);
        const bookingsQuery = db.collection('lodge_bookings').where('unitCode', '==', unitCode);
        const [unitSnap, existingSnap, guestIdFileId, receiptFileId] = await Promise.all([
          tx.get(unitRef),
          tx.get(bookingsQuery),
          verifyPrivateFileLink(b.guestIdFileId, 'totos_lodge', 'lodge_bookings', req.user, tx),
          verifyPrivateFileLink(b.receiptFileId, 'totos_lodge', 'lodge_bookings', req.user, tx),
        ]);
        if (!unitSnap.exists) {
          const e = new Error('الوحدة غير موجودة.');
          e.statusCode = 404;
          throw e;
        }
        const existingBookings = existingSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (ACTIVE_BOOKING_STATUSES.includes(status) && hasBookingOverlap(existingBookings, checkIn, checkOut)) {
          const e = new Error('يوجد حجز متداخل لنفس الوحدة في هذه الفترة.');
          e.statusCode = 409;
          throw e;
        }
        const unit = unitSnap.data();
        const unitRate = toNum(unit.nightlyRate, 0);
        const canOverridePricing = isAdmin || unitRate <= 0;
        const effectiveRate =
          canOverridePricing && b.nightlyRate !== undefined && b.nightlyRate !== ''
            ? clampNum(b.nightlyRate, 0, 1000000, unitRate)
            : unitRate;
        const effectiveTotal = isAdmin ? clampNum(b.totalAmount, 0, 100000000, 0) : 0;

        const totals = computeBookingTotals({
          checkIn,
          checkOut,
          nightlyRate: effectiveRate,
          totalAmount: effectiveTotal,
          paidAmount: clampNum(b.paidAmount, 0, 100000000, 0),
        });

        const bookingRef = db.collection('lodge_bookings').doc();
        const now = new Date().toISOString();
        const rec = {
          unitCode,
          guestName,
          guestPhone: cleanStr(b.guestPhone, 40),
          guestsCount: clampInt(b.guestsCount, 1, 100, 1),
          source: cleanStr(b.source || 'حجز مباشر', 60),
          checkIn,
          checkOut,
          ...totals,
          paymentMethod,
          status,
          guestIdFileId,
          receiptFileId,
          notes: cleanStr(b.notes, 400),
          ...(status === 'قيد الإقامة' ? { checkedInAt: now } : {}),
          createdBy: req.user.name,
          createdAt: now,
          updatedAt: now,
        };
        tx.set(bookingRef, rec);

        if (status === 'قيد الإقامة') {
          tx.update(unitRef, { readinessStatus: 'مشغولة', updatedAt: now });
        }
        return { id: bookingRef.id, ...rec };
      });

      await recordAudit(
        req.user,
        'totos_lodge',
        'lodge_create_booking',
        `حجز الوحدة ${unitCode} للنزيل ${guestName} (${checkIn} ← ${checkOut})`
      );
      res.json({ success: true, booking: created });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'lodge_create_booking', err);
    }
  });

  app.patch('/api/lodge/bookings/:id', requireAuth, requirePerm('lodge_bookings'), async (req, res) => {
    try {
      if (!isValidDocId(req.params.id)) {
        return res.status(400).json({ success: false, error: 'معرّف الحجز غير صالح.' });
      }
      const b = req.body || {};
      if (b.status !== undefined && !VALID_BOOKING_STATUSES.includes(b.status)) {
        return res.status(400).json({ success: false, error: 'حالة الحجز غير صالحة.' });
      }
      const isAdmin = hasPerm(req.user, 'admin');
      const bookingRef = db.collection('lodge_bookings').doc(req.params.id);

      const updated = await db.runTransaction(async (tx) => {
        const snap = await tx.get(bookingRef);
        if (!snap.exists) {
          const e = new Error('الحجز غير موجود.');
          e.statusCode = 404;
          throw e;
        }
        const cur = snap.data();
        const unitRef = db.collection('lodge_units').doc(cur.unitCode);
        const nextStatus = b.status !== undefined ? b.status : cur.status;
        const reactivating =
          !ACTIVE_BOOKING_STATUSES.includes(cur.status) && ACTIVE_BOOKING_STATUSES.includes(nextStatus);

        const [unitSnap, siblingSnap, nextGuestIdFile, nextReceiptFile] = await Promise.all([
          tx.get(unitRef),
          reactivating
            ? tx.get(db.collection('lodge_bookings').where('unitCode', '==', cur.unitCode))
            : Promise.resolve(null),
          b.guestIdFileId !== undefined
            ? verifyPrivateFileLink(b.guestIdFileId, 'totos_lodge', 'lodge_bookings', req.user, tx)
            : Promise.resolve(undefined),
          b.receiptFileId !== undefined
            ? verifyPrivateFileLink(b.receiptFileId, 'totos_lodge', 'lodge_bookings', req.user, tx)
            : Promise.resolve(undefined),
        ]);

        if (reactivating && siblingSnap) {
          const existing = siblingSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
          if (hasBookingOverlap(existing, cur.checkIn, cur.checkOut, req.params.id)) {
            const e = new Error('لا يمكن إعادة تفعيل الحجز لتداخله مع حجز آخر لنفس الوحدة.');
            e.statusCode = 409;
            throw e;
          }
        }

        const now = new Date().toISOString();
        const totalAmount =
          isAdmin && b.totalAmount !== undefined
            ? clampNum(b.totalAmount, 0, 100000000, cur.totalAmount)
            : clampNum(cur.totalAmount, 0, 100000000, 0);
        const paidAmount = clampNum(b.paidAmount ?? cur.paidAmount, 0, 100000000, 0);
        const remainingAmount = Math.max(0, Number((totalAmount - paidAmount).toFixed(2)));

        const patch = {
          status: nextStatus,
          totalAmount,
          paidAmount,
          remainingAmount,
          paymentMethod: validPaymentMethod(b.paymentMethod || cur.paymentMethod, 'تحويل بنكي'),
          ...(nextReceiptFile !== undefined ? { receiptFileId: nextReceiptFile } : {}),
          ...(nextGuestIdFile !== undefined ? { guestIdFileId: nextGuestIdFile } : {}),
          ...(b.notes !== undefined ? { notes: cleanStr(b.notes, 400) } : {}),
          updatedAt: now,
        };
        if (nextStatus === 'قيد الإقامة' && cur.status !== 'قيد الإقامة') patch.checkedInAt = now;
        if (nextStatus === 'تم المغادرة' && cur.status !== 'تم المغادرة') patch.checkedOutAt = now;

        tx.update(bookingRef, patch);

        const nextReadiness = resolveUnitReadinessOnBookingTransition(cur.status, nextStatus);
        if (nextReadiness && unitSnap.exists) {
          tx.update(unitRef, { readinessStatus: nextReadiness, updatedAt: now });
        }

        return { unitCode: cur.unitCode, nextStatus, nextReadiness };
      });

      await recordAudit(
        req.user,
        'totos_lodge',
        'lodge_update_booking',
        `تحديث حجز ${updated.unitCode} → ${updated.nextStatus}${updated.nextReadiness ? ` (الوحدة: ${updated.nextReadiness})` : ''}`
      );
      res.json({ success: true, ...updated });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'lodge_update_booking', err);
    }
  });

  app.delete(
    '/api/lodge/bookings/:id',
    requireAuth,
    requirePerm('lodge_bookings', 'admin'),
    async (req, res) => {
      try {
        if (!isValidDocId(req.params.id)) {
          return res.status(400).json({ success: false, error: 'معرّف الحجز غير صالح.' });
        }
        const bookingRef = db.collection('lodge_bookings').doc(req.params.id);
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(bookingRef);
          if (!snap.exists) {
            const e = new Error('الحجز غير موجود.');
            e.statusCode = 404;
            throw e;
          }
          const cur = snap.data() || {};
          const unitRef =
            cur.unitCode && isValidDocId(cur.unitCode) ? db.collection('lodge_units').doc(cur.unitCode) : null;
          const fileIds = [cur.guestIdFileId, cur.receiptFileId]
            .map((id) => cleanStr(id, 140))
            .filter((id) => id && isValidDocId(id));
          const uniqueFileIds = Array.from(new Set(fileIds));

          const [unitSnap, ...fileSnaps] = await Promise.all([
            unitRef ? tx.get(unitRef) : Promise.resolve(null),
            ...uniqueFileIds.map((id) => tx.get(db.collection('private_files').doc(id))),
          ]);

          const refChecks = await Promise.all(
            uniqueFileIds.map(async (id) => {
              const [gSnap, rSnap, eSnap] = await Promise.all([
                tx.get(db.collection('lodge_bookings').where('guestIdFileId', '==', id).limit(2)),
                tx.get(db.collection('lodge_bookings').where('receiptFileId', '==', id).limit(2)),
                tx.get(db.collection('lodge_expenses').where('receiptFileId', '==', id).limit(2)),
              ]);
              const otherRefs =
                gSnap.docs.filter((d) => d.id !== req.params.id).length +
                rSnap.docs.filter((d) => d.id !== req.params.id).length +
                eSnap.docs.length;
              return { id, otherRefs };
            })
          );
          const unreferenced = new Set(refChecks.filter((x) => x.otherRefs === 0).map((x) => x.id));

          tx.delete(bookingRef);
          if (cur.status === 'قيد الإقامة' && unitRef && unitSnap?.exists) {
            tx.update(unitRef, { readinessStatus: 'جاهزة', updatedAt: new Date().toISOString() });
          }
          fileSnaps.forEach((fs) => {
            if (!fs.exists || !unreferenced.has(fs.id)) return;
            const fd = fs.data() || {};
            if (fd.division === 'totos_lodge' && fd.requiredPerm === 'lodge_bookings') {
              tx.delete(fs.ref);
            }
          });
        });
        await recordAudit(req.user, 'totos_lodge', 'lodge_delete_booking', `حذف حجز ${req.params.id}`);
        res.json({ success: true });
      } catch (err) {
        if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
        return sendServerError(res, 'lodge_bookings_delete', err);
      }
    }
  );

  app.post('/api/lodge/expenses', requireAuth, requirePerm('lodge_expenses'), async (req, res) => {
    try {
      const b = req.body || {};
      const amount = toNum(b.amount, 0);
      if (amount <= 0 || amount > 10000000) {
        return res.status(400).json({ success: false, error: 'قيمة المصروف يجب أن تكون بين 1 و10,000,000 ج.م.' });
      }
      const date = cleanStr(b.date, 20) || cairoTodayIso();
      if (!isValidIsoDate(date)) {
        return res.status(400).json({ success: false, error: 'التاريخ غير صالح (YYYY-MM-DD).' });
      }
      const paymentMethod = validPaymentMethod(b.paymentMethod, 'نقدي');

      const rec = await db.runTransaction(async (tx) => {
        const receiptFileId = await verifyPrivateFileLink(
          b.receiptFileId,
          'totos_lodge',
          'lodge_expenses',
          req.user,
          tx
        );
        const ref = db.collection('lodge_expenses').doc();
        const data = {
          unitCode: cleanStr(b.unitCode || 'عام', 30).toUpperCase(),
          date,
          category: cleanStr(b.category || 'نظافة وتجهيز', 60),
          description: cleanStr(b.description, 400),
          amount: Number(amount.toFixed(2)),
          paymentMethod,
          receiptFileId,
          createdBy: req.user.name,
          createdAt: new Date().toISOString(),
        };
        tx.set(ref, data);
        return { id: ref.id, ...data };
      });

      await recordAudit(
        req.user,
        'totos_lodge',
        'lodge_add_expense',
        `مصروف لودج (${rec.category} - ${rec.unitCode}): ${rec.amount} ج.م`
      );
      res.json({ success: true, id: rec.id, expense: rec });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'lodge_expenses_post', err);
    }
  });

  app.delete(
    '/api/lodge/expenses/:id',
    requireAuth,
    requirePerm('lodge_expenses', 'admin'),
    async (req, res) => {
      try {
        if (!isValidDocId(req.params.id)) {
          return res.status(400).json({ success: false, error: 'معرّف المصروف غير صالح.' });
        }
        const expRef = db.collection('lodge_expenses').doc(req.params.id);
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(expRef);
          if (!snap.exists) {
            const e = new Error('المصروف غير موجود.');
            e.statusCode = 404;
            throw e;
          }
          const cur = snap.data() || {};
          const fileId = cleanStr(cur.receiptFileId, 140);
          let fileSnap = null;
          if (fileId && isValidDocId(fileId)) {
            fileSnap = await tx.get(db.collection('private_files').doc(fileId));
          }
          let otherRefs = 0;
          if (fileId && isValidDocId(fileId)) {
            const [gSnap, rSnap, eSnap] = await Promise.all([
              tx.get(db.collection('lodge_bookings').where('guestIdFileId', '==', fileId).limit(2)),
              tx.get(db.collection('lodge_bookings').where('receiptFileId', '==', fileId).limit(2)),
              tx.get(db.collection('lodge_expenses').where('receiptFileId', '==', fileId).limit(2)),
            ]);
            otherRefs =
              gSnap.docs.length +
              rSnap.docs.length +
              eSnap.docs.filter((d) => d.id !== req.params.id).length;
          }
          tx.delete(expRef);
          if (fileSnap && fileSnap.exists && otherRefs === 0) {
            const fd = fileSnap.data() || {};
            if (fd.division === 'totos_lodge' && fd.requiredPerm === 'lodge_expenses') {
              tx.delete(fileSnap.ref);
            }
          }
        });
        await recordAudit(req.user, 'totos_lodge', 'lodge_delete_expense', `حذف مصروف لودج ${req.params.id}`);
        res.json({ success: true });
      } catch (err) {
        if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
        return sendServerError(res, 'lodge_expenses_delete', err);
      }
    }
  );
}
