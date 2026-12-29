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

const VALID_UNIT_STATUSES = ['شاغرة', 'مؤجرة', 'صيانة'];
const VALID_CONTRACT_STATUSES = ['ساري', 'منتهي', 'ملغي'];

export function computeRentState(amountDue, amountPaid, explicitStatus) {
  const due = Math.max(0, Number(toNum(amountDue, 0).toFixed(2)));
  const paid = Math.max(0, Number(toNum(amountPaid, 0).toFixed(2)));
  const balance = Math.max(0, Number((due - paid).toFixed(2)));
  let status = 'مستحق';
  if (due > 0 && paid >= due) status = 'مدفوع';
  else if (paid > 0) status = 'مدفوع جزئياً';
  else if (cleanStr(explicitStatus, 30) === 'متأخر') status = 'متأخر';
  return { amountDue: due, amountPaid: paid, balance, status };
}

export function computeContractExpiry(endDate, status, today = cairoTodayIso()) {
  const daysToExpiry = daysBetweenIso(endDate, today);
  const expiryAlert =
    status === 'ساري' && daysToExpiry !== null
      ? daysToExpiry < 0
        ? 'منتهي'
        : daysToExpiry <= 30
          ? 'قريب'
          : 'جيد'
      : '—';
  return { daysToExpiry, expiryAlert };
}

export function hasContractOverlap(existingContracts, startDate, endDate, excludeId = null) {
  const effEnd = endDate || '9999-12-31';
  return existingContracts.some((c) => {
    if (excludeId && c.id === excludeId) return false;
    if (c.status !== 'ساري') return false;
    const cEnd = c.endDate || '9999-12-31';
    return String(c.startDate) <= String(effEnd) && String(cEnd) >= String(startDate);
  });
}

export function registerPropertyRoutes(app) {
  app.get(
    '/api/property/overview',
    requireAuth,
    requirePerm(
      'div_property',
      'property_units',
      'property_contracts',
      'property_rents',
      'property_docs'
    ),
    async (req, res) => {
      try {
        const today = cairoTodayIso();
        const curMonth = today.slice(0, 7);
        const canUnits = hasPerm(
          req.user,
          'property_units',
          'property_contracts',
          'property_rents',
          'property_docs'
        );
        const canContracts = hasPerm(req.user, 'property_contracts');
        const canRents = hasPerm(req.user, 'property_rents');
        const canDocs = hasPerm(req.user, 'property_docs');

        const [unitsSnap, contractsSnap, rentsSnap, docsSnap] = await Promise.all([
          canUnits ? db.collection('property_units').limit(300).get() : Promise.resolve({ docs: [] }),
          canContracts ? db.collection('property_contracts').limit(300).get() : Promise.resolve({ docs: [] }),
          canRents ? db.collection('property_rents').limit(300).get() : Promise.resolve({ docs: [] }),
          canDocs ? db.collection('property_documents').limit(300).get() : Promise.resolve({ docs: [] }),
        ]);

        const units = unitsSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(a.unitCode || a.id).localeCompare(String(b.unitCode || b.id)));

        const contracts = contractsSnap.docs
          .map((d) => {
            const c = { id: d.id, ...d.data() };
            return { ...c, ...computeContractExpiry(c.endDate, c.status, today) };
          })
          .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

        const rents = rentsSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) =>
            String(b.month || b.dueDate || '').localeCompare(String(a.month || a.dueDate || ''))
          );

        const documents = docsSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

        const activeContractsList = contracts.filter((c) => c.status === 'ساري');
        const expectedMonthlyRent = Number(
          activeContractsList.reduce((s, c) => s + toNum(c.monthlyRent, 0), 0).toFixed(2)
        );
        const collectedThisMonth = Number(
          rents
            .filter((r) => String(r.month || r.paidDate || '').startsWith(curMonth))
            .reduce((s, r) => s + toNum(r.amountPaid, 0), 0)
            .toFixed(2)
        );
        const pendingRentsTotal = Number(
          rents.reduce((s, r) => s + Math.max(0, toNum(r.balance, 0)), 0).toFixed(2)
        );

        const summary = {
          totalUnits: units.length,
          occupiedUnits: units.filter((u) => u.status === 'مؤجرة').length,
          vacantUnits: units.filter((u) => u.status === 'شاغرة').length,
          maintenanceUnits: units.filter((u) => u.status === 'صيانة').length,
          activeContracts: activeContractsList.length,
          expiringContracts: activeContractsList.filter(
            (c) => c.expiryAlert === 'قريب' || c.expiryAlert === 'منتهي'
          ).length,
          expectedMonthlyRent,
          collectedThisMonth,
          pendingRentsTotal,
          documentsCount: documents.length,
        };

        res.json({
          success: true,
          today,
          units,
          contracts,
          rents,
          documents,
          summary,
          paymentMethods: PAYMENT_METHODS,
        });
      } catch (err) {
        return sendServerError(res, 'property_overview', err);
      }
    }
  );

  app.post('/api/property/units', requireAuth, requirePerm('property_units'), async (req, res) => {
    try {
      const b = req.body || {};
      const name = cleanStr(b.name, 140);
      if (!name) return res.status(400).json({ success: false, error: 'اسم الوحدة مطلوب.' });
      let unitCode = cleanStr(b.unitCode, 30).toUpperCase();
      if (!unitCode) {
        const snap = await db.collection('property_units').limit(300).get();
        unitCode = nextSequentialCode(
          'PRP',
          snap.docs.map((d) => d.data().unitCode || d.id)
        );
      }
      if (!isValidDocId(unitCode)) {
        return res.status(400).json({ success: false, error: 'كود الوحدة غير صالح.' });
      }
      const ref = db.collection('property_units').doc(unitCode);
      const prevSnap = await ref.get();
      const prev = prevSnap.exists ? prevSnap.data() : {};
      const status = VALID_UNIT_STATUSES.includes(b.status) ? b.status : prev.status || 'شاغرة';
      const doc = {
        unitCode,
        name,
        propertyType: cleanStr(b.propertyType || prev.propertyType || 'شقة', 50),
        address: cleanStr(b.address ?? prev.address, 240),
        areaSqm: clampNum(b.areaSqm ?? prev.areaSqm, 0, 1000000, 0),
        floor: cleanStr(b.floor ?? prev.floor, 20),
        rooms: clampInt(b.rooms ?? prev.rooms, 0, 500, 0),
        status,
        expectedRent: clampNum(b.expectedRent ?? prev.expectedRent, 0, 100000000, 0),
        ownerName: cleanStr(b.ownerName ?? prev.ownerName, 120),
        notes: cleanStr(b.notes ?? prev.notes, 500),
        updatedAt: new Date().toISOString(),
      };
      await ref.set(doc, { merge: true });
      await recordAudit(req.user, 'totos_property', 'property_save_unit', `حفظ وحدة عقارية ${unitCode} (${name})`);
      res.json({ success: true, unit: { id: unitCode, ...doc } });
    } catch (err) {
      return sendServerError(res, 'property_units_post', err);
    }
  });

  app.post('/api/property/contracts', requireAuth, requirePerm('property_contracts'), async (req, res) => {
    try {
      const b = req.body || {};
      const unitCode = cleanStr(b.unitCode, 30).toUpperCase();
      const tenantName = cleanStr(b.tenantName, 140);
      if (!unitCode || !tenantName || !isValidDocId(unitCode)) {
        return res.status(400).json({ success: false, error: 'كود الوحدة الصحيح واسم المستأجر مطلوبان.' });
      }
      const startDate = cleanStr(b.startDate, 20) || cairoTodayIso();
      const endDate = cleanStr(b.endDate, 20);
      if (!isValidIsoDate(startDate) || (endDate && !isValidIsoDate(endDate))) {
        return res.status(400).json({ success: false, error: 'تواريخ العقد غير صالحة (YYYY-MM-DD).' });
      }
      if (endDate && endDate < startDate) {
        return res.status(400).json({ success: false, error: 'تاريخ نهاية العقد لا يمكن أن يسبق البداية.' });
      }
      const status = VALID_CONTRACT_STATUSES.includes(b.status) ? b.status : 'ساري';
      const paymentMethod = validPaymentMethod(b.paymentMethod, 'تحويل بنكي');

      const created = await db.runTransaction(async (tx) => {
        const unitRef = db.collection('property_units').doc(unitCode);
        const [unitSnap, existingSnap, contractFileId, tenantIdFileId] = await Promise.all([
          tx.get(unitRef),
          tx.get(db.collection('property_contracts').where('unitCode', '==', unitCode)),
          verifyPrivateFileLink(b.contractFileId, 'totos_property', 'property_contracts', req.user, tx),
          verifyPrivateFileLink(b.tenantIdFileId, 'totos_property', 'property_contracts', req.user, tx),
        ]);
        if (!unitSnap.exists) {
          const e = new Error('الوحدة العقارية غير موجودة.');
          e.statusCode = 404;
          throw e;
        }
        const existingContracts = existingSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (status === 'ساري' && hasContractOverlap(existingContracts, startDate, endDate)) {
          const e = new Error('يوجد عقد سارٍ متداخل لنفس الوحدة في هذه الفترة.');
          e.statusCode = 409;
          throw e;
        }

        const contractRef = db.collection('property_contracts').doc();
        const rec = {
          unitCode,
          tenantName,
          tenantPhone: cleanStr(b.tenantPhone, 40),
          tenantNationalId: cleanStr(b.tenantNationalId, 40),
          startDate,
          endDate,
          monthlyRent: clampNum(b.monthlyRent, 0, 100000000, 0),
          depositAmount: clampNum(b.depositAmount, 0, 100000000, 0),
          annualIncreasePct: clampNum(b.annualIncreasePct, 0, 100, 0),
          paymentDay: clampInt(b.paymentDay, 1, 31, 1),
          paymentMethod,
          status,
          contractFileId,
          tenantIdFileId,
          notes: cleanStr(b.notes, 500),
          createdBy: req.user.name,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        tx.set(contractRef, rec);

        if (status === 'ساري') {
          tx.update(unitRef, { status: 'مؤجرة', updatedAt: new Date().toISOString() });
        }
        return { id: contractRef.id, ...rec };
      });

      await recordAudit(
        req.user,
        'totos_property',
        'property_create_contract',
        `إنشاء عقد للوحدة ${unitCode} - المستأجر ${tenantName}`
      );
      res.json({ success: true, contract: created });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'property_create_contract', err);
    }
  });

  app.patch('/api/property/contracts/:id', requireAuth, requirePerm('property_contracts'), async (req, res) => {
    try {
      if (!isValidDocId(req.params.id)) {
        return res.status(400).json({ success: false, error: 'معرّف العقد غير صالح.' });
      }
      const b = req.body || {};
      if (b.status !== undefined && !VALID_CONTRACT_STATUSES.includes(b.status)) {
        return res.status(400).json({ success: false, error: 'حالة العقد غير صالحة.' });
      }
      if (b.endDate !== undefined && cleanStr(b.endDate, 20) !== '' && !isValidIsoDate(cleanStr(b.endDate, 20))) {
        return res.status(400).json({ success: false, error: 'تاريخ نهاية العقد غير صالح (YYYY-MM-DD).' });
      }

      const contractRef = db.collection('property_contracts').doc(req.params.id);

      const result = await db.runTransaction(async (tx) => {
        const snap = await tx.get(contractRef);
        if (!snap.exists) {
          const e = new Error('العقد غير موجود.');
          e.statusCode = 404;
          throw e;
        }
        const cur = snap.data();

        const [siblingSnap, unitSnap, nextContractFile, nextTenantIdFile] = await Promise.all([
          tx.get(db.collection('property_contracts').where('unitCode', '==', cur.unitCode)),
          tx.get(db.collection('property_units').doc(cur.unitCode)),
          b.contractFileId !== undefined
            ? verifyPrivateFileLink(b.contractFileId, 'totos_property', 'property_contracts', req.user, tx)
            : Promise.resolve(undefined),
          b.tenantIdFileId !== undefined
            ? verifyPrivateFileLink(b.tenantIdFileId, 'totos_property', 'property_contracts', req.user, tx)
            : Promise.resolve(undefined),
        ]);

        const nextEndDate = b.endDate !== undefined ? cleanStr(b.endDate, 20) : cur.endDate || '';
        if (nextEndDate && cur.startDate && nextEndDate < cur.startDate) {
          const e = new Error('تاريخ نهاية العقد لا يمكن أن يسبق البداية.');
          e.statusCode = 400;
          throw e;
        }

        const nextStatus = b.status !== undefined ? b.status : cur.status;
        const siblingContracts = siblingSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (nextStatus === 'ساري' && hasContractOverlap(siblingContracts, cur.startDate, nextEndDate, req.params.id)) {
          const e = new Error('يوجد عقد سارٍ متداخل لنفس الوحدة.');
          e.statusCode = 409;
          throw e;
        }

        const unitRef = db.collection('property_units').doc(cur.unitCode);
        const patch = { updatedAt: new Date().toISOString() };
        if (b.status !== undefined) patch.status = b.status;
        if (b.endDate !== undefined) patch.endDate = nextEndDate;
        if (b.monthlyRent !== undefined) patch.monthlyRent = clampNum(b.monthlyRent, 0, 100000000, 0);
        if (b.paymentMethod !== undefined) {
          patch.paymentMethod = validPaymentMethod(b.paymentMethod, cur.paymentMethod || 'تحويل بنكي');
        }
        if (nextContractFile !== undefined) patch.contractFileId = nextContractFile;
        if (nextTenantIdFile !== undefined) patch.tenantIdFileId = nextTenantIdFile;
        if (b.notes !== undefined) patch.notes = cleanStr(b.notes, 500);

        tx.update(contractRef, patch);

        if (unitSnap.exists) {
          if (nextStatus === 'ساري') {
            tx.update(unitRef, { status: 'مؤجرة', updatedAt: new Date().toISOString() });
          } else if (nextStatus === 'منتهي' || nextStatus === 'ملغي') {
            const hasOtherActive = siblingContracts.some((d) => d.id !== req.params.id && d.status === 'ساري');
            if (!hasOtherActive) {
              tx.update(unitRef, { status: 'شاغرة', updatedAt: new Date().toISOString() });
            }
          }
        }
        return { unitCode: cur.unitCode, nextStatus };
      });

      await recordAudit(
        req.user,
        'totos_property',
        'property_update_contract',
        `تحديث عقد الوحدة ${result.unitCode} → ${result.nextStatus}`
      );
      res.json({ success: true });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'property_update_contract', err);
    }
  });

  app.post('/api/property/rents', requireAuth, requirePerm('property_rents'), async (req, res) => {
    try {
      const b = req.body || {};
      const unitCode = cleanStr(b.unitCode, 30).toUpperCase();
      const amountDue = toNum(b.amountDue, 0);
      if (!unitCode || !isValidDocId(unitCode) || amountDue <= 0 || amountDue > 100000000) {
        return res.status(400).json({ success: false, error: 'كود الوحدة الصحيح وقيمة الإيجار المستحق مطلوبان.' });
      }
      const month = cleanStr(b.month || cairoTodayIso().slice(0, 7), 10);
      if (!/^\d{4}-\d{2}$/.test(month)) {
        return res.status(400).json({ success: false, error: 'الشهر يجب أن يكون بصيغة YYYY-MM.' });
      }
      const dueDate = cleanStr(b.dueDate, 20) || cairoTodayIso();
      const rawPaidDate = cleanStr(b.paidDate, 20);
      if (!isValidIsoDate(dueDate) || (rawPaidDate && !isValidIsoDate(rawPaidDate))) {
        return res.status(400).json({ success: false, error: 'تواريخ الإيجار غير صالحة (YYYY-MM-DD).' });
      }
      const paymentMethod = validPaymentMethod(b.paymentMethod, 'تحويل بنكي');
      const state = computeRentState(clampNum(amountDue, 0, 100000000, 0), clampNum(b.amountPaid, 0, 100000000, 0), b.status);

      const saved = await db.runTransaction(async (tx) => {
        const receiptFileId = await verifyPrivateFileLink(
          b.receiptFileId,
          'totos_property',
          'property_rents',
          req.user,
          tx
        );
        const ref = db.collection('property_rents').doc();
        const rec = {
          unitCode,
          contractId: cleanStr(b.contractId, 80),
          tenantName: cleanStr(b.tenantName, 140),
          month,
          dueDate,
          paidDate: rawPaidDate || (state.amountPaid > 0 ? cairoTodayIso() : ''),
          ...state,
          paymentMethod,
          receiptFileId,
          notes: cleanStr(b.notes, 400),
          createdBy: req.user.name,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        tx.set(ref, rec);
        return { id: ref.id, ...rec };
      });

      await recordAudit(
        req.user,
        'totos_property',
        'property_add_rent',
        `تسجيل إيجار ${unitCode} (${saved.month}): مدفوع ${saved.amountPaid} / ${saved.amountDue} ج.م`
      );
      res.json({ success: true, id: saved.id, rent: saved });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'property_rents_post', err);
    }
  });

  app.patch('/api/property/rents/:id', requireAuth, requirePerm('property_rents'), async (req, res) => {
    try {
      if (!isValidDocId(req.params.id)) {
        return res.status(400).json({ success: false, error: 'معرّف الإيجار غير صالح.' });
      }
      const b = req.body || {};
      const rawPaidDate = b.paidDate !== undefined ? cleanStr(b.paidDate, 20) : undefined;
      if (rawPaidDate && !isValidIsoDate(rawPaidDate)) {
        return res.status(400).json({ success: false, error: 'تاريخ السداد غير صالح (YYYY-MM-DD).' });
      }
      const ref = db.collection('property_rents').doc(req.params.id);

      const meta = await db.runTransaction(async (tx) => {
        const [snap, receiptFileId] = await Promise.all([
          tx.get(ref),
          b.receiptFileId !== undefined
            ? verifyPrivateFileLink(b.receiptFileId, 'totos_property', 'property_rents', req.user, tx)
            : Promise.resolve(undefined),
        ]);
        if (!snap.exists) {
          const e = new Error('سجل الإيجار غير موجود.');
          e.statusCode = 404;
          throw e;
        }
        const cur = snap.data();
        const amountDue =
          b.amountDue !== undefined
            ? clampNum(b.amountDue, 0, 100000000, cur.amountDue)
            : clampNum(cur.amountDue, 0, 100000000, 0);
        const amountPaid =
          b.amountPaid !== undefined
            ? clampNum(b.amountPaid, 0, 100000000, 0)
            : clampNum(cur.amountPaid, 0, 100000000, 0);
        const state = computeRentState(amountDue, amountPaid, b.status);
        const patch = {
          ...state,
          paidDate: rawPaidDate || cur.paidDate || (state.amountPaid > 0 ? cairoTodayIso() : ''),
          paymentMethod: validPaymentMethod(b.paymentMethod || cur.paymentMethod, 'تحويل بنكي'),
          ...(receiptFileId !== undefined ? { receiptFileId } : {}),
          ...(b.notes !== undefined ? { notes: cleanStr(b.notes, 400) } : {}),
          updatedAt: new Date().toISOString(),
        };
        tx.update(ref, patch);
        return { unitCode: cur.unitCode, month: cur.month, status: patch.status };
      });

      await recordAudit(
        req.user,
        'totos_property',
        'property_update_rent',
        `تحديث تحصيل إيجار ${meta.unitCode} (${meta.month}) → ${meta.status}`
      );
      res.json({ success: true });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'property_rents_patch', err);
    }
  });

  app.post('/api/property/documents', requireAuth, requirePerm('property_docs'), async (req, res) => {
    try {
      const b = req.body || {};
      const title = cleanStr(b.title, 160);
      if (!title || !b.fileId) {
        return res.status(400).json({ success: false, error: 'عنوان المستند والملف الخاص (PRIVATE) مطلوبان.' });
      }
      const issueDate = cleanStr(b.issueDate, 20);
      const expiryDate = cleanStr(b.expiryDate, 20);
      if ((issueDate && !isValidIsoDate(issueDate)) || (expiryDate && !isValidIsoDate(expiryDate))) {
        return res.status(400).json({ success: false, error: 'تواريخ المستند غير صالحة (YYYY-MM-DD).' });
      }

      const saved = await db.runTransaction(async (tx) => {
        const fileId = await verifyPrivateFileLink(b.fileId, 'totos_property', 'property_docs', req.user, tx);
        const ref = db.collection('property_documents').doc();
        const rec = {
          unitCode: cleanStr(b.unitCode, 30).toUpperCase(),
          contractId: cleanStr(b.contractId, 80),
          docType: cleanStr(b.docType || 'مستند عقاري', 60),
          title,
          issueDate,
          expiryDate,
          fileId,
          notes: cleanStr(b.notes, 400),
          uploadedBy: req.user.name,
          createdAt: new Date().toISOString(),
        };
        tx.set(ref, rec);
        return { id: ref.id, ...rec };
      });

      await recordAudit(
        req.user,
        'totos_property',
        'property_add_document',
        `إضافة مستند عقاري خاص: ${title} (${saved.unitCode || 'عام'})`
      );
      res.json({ success: true, id: saved.id, document: saved });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'property_documents_post', err);
    }
  });

  app.delete(
    '/api/property/documents/:id',
    requireAuth,
    requirePerm('property_docs', 'admin'),
    async (req, res) => {
      try {
        if (!isValidDocId(req.params.id)) {
          return res.status(400).json({ success: false, error: 'معرّف المستند غير صالح.' });
        }
        const docRef = db.collection('property_documents').doc(req.params.id);

        const deletedTitle = await db.runTransaction(async (tx) => {
          const snap = await tx.get(docRef);
          if (!snap.exists) {
            const e = new Error('المستند غير موجود.');
            e.statusCode = 404;
            throw e;
          }
          const docData = snap.data() || {};
          const fileId = cleanStr(docData.fileId, 140);

          let canDeletePrivateFile = false;
          let fileRef = null;
          if (fileId && isValidDocId(fileId)) {
            fileRef = db.collection('private_files').doc(fileId);
            const [fileSnap, docRefsSnap, cFileSnap, tFileSnap, rFileSnap] = await Promise.all([
              tx.get(fileRef),
              tx.get(db.collection('property_documents').where('fileId', '==', fileId).limit(2)),
              tx.get(db.collection('property_contracts').where('contractFileId', '==', fileId).limit(1)),
              tx.get(db.collection('property_contracts').where('tenantIdFileId', '==', fileId).limit(1)),
              tx.get(db.collection('property_rents').where('receiptFileId', '==', fileId).limit(1)),
            ]);
            const otherRefExists =
              docRefsSnap.docs.some((d) => d.id !== req.params.id) ||
              !cFileSnap.empty ||
              !tFileSnap.empty ||
              !rFileSnap.empty;
            if (fileSnap.exists && !otherRefExists) {
              const fd = fileSnap.data() || {};
              if (fd.division === 'totos_property' && fd.requiredPerm === 'property_docs') {
                canDeletePrivateFile = true;
              }
            }
          }

          tx.delete(docRef);
          if (canDeletePrivateFile && fileRef) {
            tx.delete(fileRef);
          }
          return docData.title || req.params.id;
        });

        await recordAudit(
          req.user,
          'totos_property',
          'property_delete_document',
          `حذف المستند العقاري الخاص: ${deletedTitle}`
        );
        res.json({ success: true });
      } catch (err) {
        if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
        return sendServerError(res, 'property_documents_delete', err);
      }
    }
  );
}
