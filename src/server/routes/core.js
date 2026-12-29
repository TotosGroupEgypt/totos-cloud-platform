import express from 'express';
import {
  ALLOWED_FILE_MIMES,
  ALL_PERMS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PERM_TO_DIVISION,
  SAFET_STATUSES,
  TEAM_DEFAULTS,
  VALID_DIVISIONS,
  addDaysIso,
  cairoTodayIso,
  checkMagicBytes,
  clampInt,
  clampNum,
  cleanStr,
  createRateLimiter,
  daysBetweenIso,
  db,
  firebaseConfig,
  hasPerm,
  isCairoFriday,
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
import { enrichScooter } from './scooter.js';

const DATA_URL_RE = /^data:(image\/jpeg|image\/png|image\/webp|application\/pdf);base64,([A-Za-z0-9+/=]+)$/;
const VALID_EMP_STATUSES = ['نشط', 'في إجازة', 'موقوف', 'منتهي الخدمة'];
const VALID_PAYROLL_TYPES = ['PAYSLIP', 'ADVANCE', 'BONUS', 'DEDUCTION'];
const VALID_PAYROLL_STATUSES = ['قيد الصرف', 'تم الصرف', 'ملغي'];

const bootstrapLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 60 });
const fileUploadLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 20 });

export function registerCoreRoutes(app) {
  // Public health & Firebase client config
  app.get('/api/health', (_req, res) => {
    res.json({ success: true, status: 'ok', time: new Date().toISOString() });
  });

  app.get('/api/client-config', (_req, res) => {
    res.json({
      apiKey: firebaseConfig.apiKey,
      authDomain: firebaseConfig.authDomain,
      projectId: firebaseConfig.projectId,
      appId: firebaseConfig.appId,
      firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
    });
  });

  // ======================== BOOTSTRAP ========================
  app.get('/api/bootstrap', requireAuth, bootstrapLimiter, async (req, res) => {
    try {
      const today = cairoTodayIso();
      const canScooterLicenses = hasPerm(req.user, 'scooter_licenses');
      const [
        ordersSnap,
        whSnap,
        empSnap,
        mgmtSnap,
        custodySnap,
        auditSnap,
        scooterFleetSnap,
        scooterSettingsSnap,
        propUnitsSnap,
        lodgeUnitsSnap,
        lodgeBookingsSnap,
      ] = await Promise.all([
        hasPerm(req.user, 'ops', 'procurement', 'receiving')
          ? db.collection('amazon_orders').limit(300).get()
          : Promise.resolve({ docs: [] }),
        hasPerm(req.user, 'warehouse', 'ops')
          ? db.collection('amazon_warehouse').limit(300).get()
          : Promise.resolve({ docs: [] }),
        hasPerm(req.user, 'hr')
          ? db.collection('hr_employees').limit(200).get()
          : Promise.resolve({ docs: [] }),
        hasPerm(req.user, 'mgmt2027', 'pickup', 'ops')
          ? db.collection('amazon_mgmt2027').limit(300).get()
          : Promise.resolve({ docs: [] }),
        hasPerm(req.user, 'procurement', 'admin')
          ? db.collection('amazon_custody').where('status', '==', 'مفتوحة / جارية').limit(1).get()
          : Promise.resolve({ docs: [] }),
        hasPerm(req.user, 'admin')
          ? db.collection('audit_logs').orderBy('createdAt', 'desc').limit(12).get()
          : Promise.resolve({ docs: [] }),
        hasPerm(req.user, 'div_scooter', 'scooter_fleet', 'scooter_fuel', 'scooter_maintenance', 'scooter_licenses')
          ? db.collection('scooter_fleet').limit(300).get()
          : Promise.resolve({ docs: [] }),
        hasPerm(req.user, 'div_scooter', 'scooter_fleet', 'scooter_fuel', 'scooter_maintenance', 'scooter_licenses')
          ? db.collection('scooter_settings').doc('default').get()
          : Promise.resolve({ exists: false, data: () => ({}) }),
        hasPerm(req.user, 'div_property', 'property_units', 'property_contracts', 'property_rents', 'property_docs')
          ? db.collection('property_units').limit(300).get()
          : Promise.resolve({ docs: [] }),
        hasPerm(req.user, 'div_lodge', 'lodge_units', 'lodge_bookings', 'lodge_expenses')
          ? db.collection('lodge_units').limit(300).get()
          : Promise.resolve({ docs: [] }),
        hasPerm(req.user, 'div_lodge', 'lodge_units', 'lodge_bookings', 'lodge_expenses')
          ? db.collection('lodge_bookings').limit(300).get()
          : Promise.resolve({ docs: [] }),
      ]);

      const orders = ordersSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const wh = whSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const mgmt = mgmtSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const openCustody = custodySnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .find((c) => c.status === 'مفتوحة / جارية');

      const scSettings = scooterSettingsSnap.exists ? scooterSettingsSnap.data() || {} : {};
      const licenseAlertDays = toNum(scSettings.licenseAlertDays, 30);
      const scooters = scooterFleetSnap.docs.map((d) =>
        enrichScooter({ id: d.id, ...d.data() }, scSettings, today)
      );
      const scooterAlerts = scooters.reduce((acc, s) => {
        let count = acc;
        if (s.oilStatus === 'متأخر' || s.oilStatus === 'قريب') count += 1;
        if (canScooterLicenses) {
          if (s.licenseDaysLeft !== null && s.licenseDaysLeft <= licenseAlertDays) count += 1;
          if (s.insuranceDaysLeft !== null && s.insuranceDaysLeft <= licenseAlertDays) count += 1;
          if (s.driverLicenseDaysLeft !== null && s.driverLicenseDaysLeft <= licenseAlertDays) count += 1;
        }
        return count;
      }, 0);

      const propUnits = propUnitsSnap.docs.map((d) => d.data());
      const lodgeUnits = lodgeUnitsSnap.docs.map((d) => d.data());
      const lodgeBookings = lodgeBookingsSnap.docs.map((d) => d.data());
      const canOps = hasPerm(req.user, 'ops');

      res.json({
        success: true,
        user: req.user,
        today,
        isFriday: isCairoFriday(today),
        paymentMethods: PAYMENT_METHODS,
        orderStatuses: ORDER_STATUSES,
        safetStatuses: SAFET_STATUSES,
        divisions: [
          { id: 'totos_corporate', nameAr: 'Totos Group (الشركة الأم)', nameEn: 'Totos Group (Parent)', active: true },
          { id: 'totos_amazon_store', nameAr: 'Totos Amazon Store', nameEn: 'Totos Amazon Store', active: true },
          { id: 'totos_scooter', nameAr: 'Totos Scooter', nameEn: 'Totos Scooter', active: true },
          { id: 'totos_property', nameAr: 'Totos Property', nameEn: 'Totos Property', active: true },
          { id: 'totos_lodge', nameAr: 'Totos Lodge', nameEn: 'Totos Lodge', active: true },
        ],
        kpis: {
          pendingOrders: canOps ? orders.filter((o) => o.status === 'قيد المراجعة').length : 0,
          purchaseNeeded: hasPerm(req.user, 'ops', 'procurement')
            ? orders.filter((o) => o.status === 'مطلوب شراء').length
            : 0,
          awaitingReceiving: hasPerm(req.user, 'ops', 'receiving')
            ? orders.filter((o) => o.status === 'تم الشراء').length
            : 0,
          lowStock: wh.filter((p) => p.status !== 'متوفر').length,
          openSafeT: hasPerm(req.user, 'mgmt2027', 'ops')
            ? mgmt.filter((m) => m.tab === 'safet' && !['Granted', 'Denied'].includes(m.status)).length
            : 0,
          openTasks: hasPerm(req.user, 'mgmt2027', 'ops')
            ? mgmt.filter((m) => m.tab === 'task_calendar' && !['Done', 'Cancelled'].includes(m.status)).length
            : 0,
          activeEmployees: empSnap.docs.filter((d) => d.data().status === 'نشط').length,
          custodyBalance: openCustody ? toNum(openCustody.remainingBalance) : 0,
          scooterActive: scooters.filter((s) => s.status === 'نشط').length,
          scooterAlerts,
          propertyOccupied: propUnits.filter((u) => u.status === 'مؤجرة').length,
          propertyTotal: propUnits.length,
          lodgeReady: lodgeUnits.filter((u) => u.readinessStatus === 'جاهزة').length,
          lodgeNeedsCleaning: lodgeUnits.filter((u) => u.readinessStatus === 'تحتاج تنظيف').length,
          lodgeActiveBookings: lodgeBookings.filter((b) => ['مؤكد', 'قيد الإقامة'].includes(b.status)).length,
        },
        recentAudit: auditSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      });
    } catch (err) {
      return sendServerError(res, 'bootstrap', err);
    }
  });

  // ======================== PRIVATE FILES (STRICTLY AUTHORIZED) ========================
  app.post('/api/files', requireAuth, fileUploadLimiter, express.json({ limit: '1.5mb' }), async (req, res) => {
    try {
      const { fileName, mimeType, dataUrl, division, requiredPerm } = req.body || {};
      const perm = cleanStr(requiredPerm, 40);
      if (!ALL_PERMS.includes(perm)) {
        return res.status(400).json({ success: false, error: 'صلاحية الملف غير صالحة.' });
      }
      if (!hasPerm(req.user, 'admin', perm)) {
        return res.status(403).json({ success: false, error: 'ليست لديك صلاحية رفع ملفات لهذا القطاع.' });
      }

      const requestedDiv = cleanStr(division, 60);
      let finalDivision = 'totos_corporate';
      if (perm === 'admin') {
        finalDivision = requestedDiv || 'totos_corporate';
        if (!VALID_DIVISIONS.has(finalDivision)) {
          return res.status(400).json({ success: false, error: 'معرّف القطاع غير صالح.' });
        }
      } else {
        finalDivision = PERM_TO_DIVISION[perm];
        if (requestedDiv && requestedDiv !== finalDivision) {
          return res.status(403).json({ success: false, error: 'القطاع لا يطابق صلاحية الملف.' });
        }
      }

      const cleanMime = cleanStr(mimeType, 60).toLowerCase();
      if (!ALLOWED_FILE_MIMES.has(cleanMime)) {
        return res.status(400).json({
          success: false,
          error: 'نوع الملف غير مدعوم. المسموح: JPEG, PNG, WebP, PDF فقط.',
        });
      }

      const cleanData = typeof dataUrl === 'string' ? dataUrl : '';
      const match = cleanData.match(DATA_URL_RE);
      if (!match || match[1] !== cleanMime || cleanData.length > 850000) {
        return res.status(400).json({
          success: false,
          error: 'محتوى الملف غير صالح أو لا يطابق النوع أو يتجاوز الحد المسموح (600KB).',
        });
      }
      if (!checkMagicBytes(cleanMime, match[2])) {
        return res.status(400).json({
          success: false,
          error: 'توقيع الملف الثنائي لا يطابق نوع الملف المعلن.',
        });
      }

      const docRef = await db.collection('private_files').add({
        ownerUid: req.user.uid,
        division: finalDivision,
        requiredPerm: perm,
        fileName: cleanStr(fileName || 'document', 160) || 'document',
        mimeType: cleanMime,
        dataUrl: cleanData,
        createdAt: new Date().toISOString(),
      });
      await recordAudit(
        req.user,
        finalDivision,
        'private_file_upload',
        `رفع ملف خاص: ${cleanStr(fileName, 80)}`
      );
      res.json({ success: true, fileId: docRef.id });
    } catch (err) {
      return sendServerError(res, 'files_upload', err);
    }
  });

  app.get('/api/files/:id', requireAuth, async (req, res) => {
    try {
      if (!isValidDocId(req.params.id)) {
        return res.status(400).json({ success: false, error: 'معرّف الملف غير صالح.' });
      }
      const snap = await db.collection('private_files').doc(req.params.id).get();
      if (!snap.exists) return res.status(404).json({ success: false, error: 'الملف غير موجود.' });
      const file = snap.data() || {};
      // Strictly require current admin or matching division permission (no stale ownerUid bypass).
      if (!hasPerm(req.user, 'admin', file.requiredPerm)) {
        return res.status(403).json({ success: false, error: 'غير مصرّح لك بعرض هذا الملف الخاص.' });
      }
      res.json({
        success: true,
        fileName: file.fileName,
        mimeType: file.mimeType,
        dataUrl: file.dataUrl,
      });
    } catch (err) {
      return sendServerError(res, 'files_get', err);
    }
  });

  // ======================== ADMIN: USERS, RBAC & AUDIT ========================
  app.get('/api/admin/users', requireAuth, requirePerm('admin'), async (_req, res) => {
    try {
      const snap = await db.collection('users').limit(200).get();
      res.json({
        success: true,
        users: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
        allPerms: ALL_PERMS,
        teamDefaults: TEAM_DEFAULTS,
      });
    } catch (err) {
      return sendServerError(res, 'admin_users_list', err);
    }
  });

  app.patch('/api/admin/users/:uid', requireAuth, requirePerm('admin'), async (req, res) => {
    try {
      if (!isValidDocId(req.params.uid)) {
        return res.status(400).json({ success: false, error: 'معرّف المستخدم غير صالح.' });
      }
      const { team, status, division, name, phone, permissions } = req.body || {};
      if (team !== undefined && !Object.prototype.hasOwnProperty.call(TEAM_DEFAULTS, String(team))) {
        return res.status(400).json({ success: false, error: 'الفريق المحدد غير صالح.' });
      }
      if (status !== undefined && !['active', 'pending', 'suspended'].includes(String(status))) {
        return res.status(400).json({ success: false, error: 'حالة المستخدم غير صالحة.' });
      }
      if (division !== undefined && !VALID_DIVISIONS.has(String(division))) {
        return res.status(400).json({ success: false, error: 'القطاع غير صالح.' });
      }
      if (
        team === 'ADMIN' &&
        permissions &&
        typeof permissions === 'object' &&
        !Array.isArray(permissions) &&
        permissions.admin === false
      ) {
        return res.status(400).json({
          success: false,
          error: 'لا يمكن تعيين الفريق ADMIN مع تعطيل صلاحية admin.',
        });
      }

      const targetEmail = await db.runTransaction(async (tx) => {
        const ref = db.collection('users').doc(req.params.uid);
        const [snap, adminSnap] = await Promise.all([
          tx.get(ref),
          tx.get(db.collection('users').where('permissions.admin', '==', true).limit(50)),
        ]);
        if (!snap.exists) {
          const e = new Error('المستخدم غير موجود.');
          e.statusCode = 404;
          throw e;
        }
        const cur = snap.data() || {};
        let nextPermissions = null;
        if (permissions && typeof permissions === 'object' && !Array.isArray(permissions)) {
          nextPermissions = {};
          ALL_PERMS.forEach((k) => {
            if (typeof permissions[k] === 'boolean') nextPermissions[k] = permissions[k];
          });
        } else if (team !== undefined) {
          nextPermissions = { ...(TEAM_DEFAULTS[team] || {}) };
        }

        const nextStatus = status !== undefined ? String(status) : cur.status;
        const nextTeam = team !== undefined ? String(team) : cur.team;
        const effectiveAdmin =
          nextPermissions !== null
            ? nextPermissions.admin === true
            : cur.permissions?.admin === true;

        if (nextTeam === 'ADMIN' && !effectiveAdmin) {
          const e = new Error('يجب أن يمتلك أعضاء فريق ADMIN صلاحية admin مفعّلة.');
          e.statusCode = 400;
          throw e;
        }

        const wasActiveAdmin = cur.status === 'active' && cur.permissions?.admin === true;
        const willBeActiveAdmin = nextStatus === 'active' && effectiveAdmin;
        if (wasActiveAdmin && !willBeActiveAdmin) {
          const otherActiveAdmins = adminSnap.docs.filter(
            (d) => d.id !== req.params.uid && d.data()?.status === 'active'
          );
          if (otherActiveAdmins.length === 0) {
            const e = new Error('لا يمكن تعطيل أو سحب صلاحية آخر مدير نظام نشط.');
            e.statusCode = 400;
            throw e;
          }
        }

        const patch = {
          ...(name !== undefined ? { name: cleanStr(name, 120) } : {}),
          ...(phone !== undefined ? { phone: cleanStr(phone, 40) } : {}),
          ...(team !== undefined ? { team: nextTeam } : {}),
          ...(division !== undefined ? { division: String(division) } : {}),
          ...(status !== undefined ? { status: nextStatus } : {}),
          ...(nextPermissions !== null ? { permissions: nextPermissions } : {}),
          updatedAt: new Date().toISOString(),
        };
        tx.update(ref, patch);
        return cur.email || req.params.uid;
      });

      await recordAudit(
        req.user,
        'totos_corporate',
        'admin_update_user',
        `تحديث صلاحيات المستخدم ${targetEmail}`
      );
      res.json({ success: true });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'admin_users_update', err);
    }
  });

  app.get('/api/admin/audit', requireAuth, requirePerm('admin'), async (req, res) => {
    try {
      const division = cleanStr(req.query.division || '', 60);
      if (division && !VALID_DIVISIONS.has(division)) {
        return res.status(400).json({ success: false, error: 'معرّف القطاع غير صالح.' });
      }
      const snap = division
        ? await db.collection('audit_logs').where('division', '==', division).limit(300).get()
        : await db.collection('audit_logs').orderBy('createdAt', 'desc').limit(150).get();
      const logs = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, 150);
      res.json({ success: true, logs });
    } catch (err) {
      return sendServerError(res, 'admin_audit', err);
    }
  });

  // ======================== CORPORATE HR ========================
  app.get('/api/hr/overview', requireAuth, async (req, res) => {
    try {
      const isHr = hasPerm(req.user, 'hr');
      if (!isHr) {
        const myLeaves = await db.collection('hr_leaves').where('ownerUid', '==', req.user.uid).limit(50).get();
        return res.json({
          success: true,
          selfServiceOnly: true,
          employees: [],
          leaves: myLeaves.docs.map((d) => ({ id: d.id, ...d.data() })),
          payroll: [],
          assets: [],
        });
      }
      const [eSnap, lSnap, pSnap, aSnap] = await Promise.all([
        db.collection('hr_employees').limit(200).get(),
        db.collection('hr_leaves').orderBy('createdAt', 'desc').limit(150).get(),
        db.collection('hr_payroll').orderBy('createdAt', 'desc').limit(150).get(),
        db.collection('hr_assets').limit(150).get(),
      ]);
      res.json({
        success: true,
        selfServiceOnly: false,
        employees: eSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        leaves: lSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        payroll: pSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        assets: aSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      });
    } catch (err) {
      return sendServerError(res, 'hr_overview', err);
    }
  });

  app.post('/api/hr/employees', requireAuth, requirePerm('hr'), async (req, res) => {
    try {
      const b = req.body || {};
      const fullName = cleanStr(b.fullName, 140);
      if (!fullName) return res.status(400).json({ success: false, error: 'اسم الموظف مطلوب.' });
      if (b.id !== undefined && b.id !== '' && !isValidDocId(String(b.id))) {
        return res.status(400).json({ success: false, error: 'معرّف الموظف غير صالح.' });
      }
      const rawHireDate = b.hireDate !== undefined && String(b.hireDate).trim() !== '' ? cleanStr(b.hireDate, 20) : '';
      if (rawHireDate && !isValidIsoDate(rawHireDate)) {
        return res.status(400).json({ success: false, error: 'تاريخ التعيين غير صالح (YYYY-MM-DD).' });
      }
      const rawStatus = b.status !== undefined && String(b.status).trim() !== '' ? cleanStr(b.status, 30) : '';
      if (rawStatus && !VALID_EMP_STATUSES.includes(rawStatus)) {
        return res.status(400).json({ success: false, error: 'حالة الموظف غير صالحة.' });
      }

      const existingSnap = await db.collection('hr_employees').limit(500).get();
      const autoEmpCode = nextSequentialCode(
        'TG',
        existingSnap.docs.map((d) => d.data().empCode)
      );

      const saved = await db.runTransaction(async (tx) => {
        const ref = b.id ? db.collection('hr_employees').doc(String(b.id)) : db.collection('hr_employees').doc();
        const [prevSnap, checkedFileId] = await Promise.all([
          b.id ? tx.get(ref) : Promise.resolve({ exists: false, data: () => ({}) }),
          b.idDocFileId !== undefined
            ? verifyPrivateFileLink(b.idDocFileId, 'totos_corporate', 'hr', req.user, tx)
            : Promise.resolve(undefined),
        ]);
        const prev = prevSnap.exists ? prevSnap.data() || {} : {};
        const hireDate = rawHireDate || prev.hireDate || cairoTodayIso();
        const status = rawStatus || prev.status || 'نشط';
        const empCode = cleanStr(b.empCode, 30) || prev.empCode || autoEmpCode;
        const division = VALID_DIVISIONS.has(String(b.division))
          ? String(b.division)
          : prev.division || 'totos_amazon_store';
        const doc = {
          empCode,
          fullName,
          email: cleanStr(b.email ?? prev.email, 200).toLowerCase(),
          phone: cleanStr(b.phone ?? prev.phone, 40),
          division,
          jobTitle: cleanStr(b.jobTitle ?? prev.jobTitle, 100),
          hireDate,
          probationEnd: addDaysIso(hireDate, 90),
          status,
          baseSalary: clampNum(b.baseSalary ?? prev.baseSalary, 0, 10000000, 0),
          fixedAllowances: clampNum(b.fixedAllowances ?? prev.fixedAllowances, 0, 10000000, 0),
          payMethod: validPaymentMethod(b.payMethod ?? prev.payMethod, 'تحويل بنكي'),
          annualLeaveQuota: clampInt(b.annualLeaveQuota ?? prev.annualLeaveQuota, 0, 365, 21),
          casualLeaveQuota: clampInt(b.casualLeaveQuota ?? prev.casualLeaveQuota, 0, 365, 6),
          idDocFileId: checkedFileId !== undefined ? checkedFileId : prev.idDocFileId || '',
          updatedAt: new Date().toISOString(),
        };
        tx.set(ref, doc, { merge: true });
        return { id: ref.id, ...doc };
      });

      await recordAudit(
        req.user,
        'totos_corporate',
        'hr_upsert_employee',
        `حفظ موظف: ${saved.fullName} (${saved.empCode})`
      );
      res.json({ success: true, id: saved.id, employee: saved });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'hr_employees_post', err);
    }
  });

  app.post('/api/hr/leaves', requireAuth, async (req, res) => {
    try {
      const b = req.body || {};
      const startDate = cleanStr(b.startDate, 20) || cairoTodayIso();
      const endDate = cleanStr(b.endDate, 20) || startDate;
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
        return res.status(400).json({ success: false, error: 'تواريخ الإجازة غير صالحة (YYYY-MM-DD).' });
      }
      if (endDate < startDate) {
        return res.status(400).json({ success: false, error: 'تاريخ نهاية الإجازة لا يمكن أن يسبق البداية.' });
      }
      const days = Math.max(1, (daysBetweenIso(endDate, startDate) ?? 0) + 1);
      const empName =
        hasPerm(req.user, 'hr') && cleanStr(b.empName, 140)
          ? cleanStr(b.empName, 140)
          : req.user.name;
      const rec = {
        ownerUid: req.user.uid,
        empName,
        leaveType: cleanStr(b.leaveType || 'إجازة سنوية', 40),
        startDate,
        endDate,
        days,
        reason: cleanStr(b.reason, 400),
        status: 'قيد المراجعة',
        createdAt: new Date().toISOString(),
      };
      const ref = await db.collection('hr_leaves').add(rec);
      await recordAudit(req.user, 'totos_corporate', 'hr_submit_leave', `طلب إجازة ${rec.empName} (${days} يوم)`);
      res.json({ success: true, id: ref.id, leave: { id: ref.id, ...rec } });
    } catch (err) {
      return sendServerError(res, 'hr_leaves_post', err);
    }
  });

  app.patch('/api/hr/leaves/:id', requireAuth, requirePerm('hr'), async (req, res) => {
    try {
      if (!isValidDocId(req.params.id)) {
        return res.status(400).json({ success: false, error: 'معرّف الإجازة غير صالح.' });
      }
      const status = cleanStr(req.body?.status, 30);
      if (!['مقبولة', 'مرفوضة', 'قيد المراجعة'].includes(status)) {
        return res.status(400).json({ success: false, error: 'حالة غير صالحة.' });
      }
      const ref = db.collection('hr_leaves').doc(req.params.id);
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
          const e = new Error('طلب الإجازة غير موجود.');
          e.statusCode = 404;
          throw e;
        }
        if (snap.data()?.ownerUid === req.user.uid && !hasPerm(req.user, 'admin')) {
          const e = new Error('لا يمكنك اعتماد أو رفض طلب الإجازة الخاص بك.');
          e.statusCode = 403;
          throw e;
        }
        tx.update(ref, {
          status,
          reviewedBy: req.user.name,
          updatedAt: new Date().toISOString(),
        });
      });
      await recordAudit(req.user, 'totos_corporate', 'hr_decide_leave', `تحديث حالة الإجازة إلى ${status}`);
      res.json({ success: true });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'hr_leaves_patch', err);
    }
  });

  app.post('/api/hr/payroll', requireAuth, requirePerm('hr'), async (req, res) => {
    try {
      const b = req.body || {};
      const empName = cleanStr(b.empName, 140);
      if (!empName) return res.status(400).json({ success: false, error: 'اسم الموظف مطلوب.' });
      const month = cleanStr(b.month || cairoTodayIso().slice(0, 7), 10);
      if (!/^\d{4}-\d{2}$/.test(month)) {
        return res.status(400).json({ success: false, error: 'الشهر يجب أن يكون بصيغة YYYY-MM.' });
      }
      const entryType = cleanStr(b.entryType || 'PAYSLIP', 20);
      if (!VALID_PAYROLL_TYPES.includes(entryType)) {
        return res.status(400).json({ success: false, error: 'نوع القيد غير صالح.' });
      }
      const status = cleanStr(b.status || 'قيد الصرف', 30);
      if (!VALID_PAYROLL_STATUSES.includes(status)) {
        return res.status(400).json({ success: false, error: 'حالة قيد الراتب غير صالحة.' });
      }
      const baseSalary = clampNum(b.baseSalary, 0, 10000000, 0);
      const allowances = clampNum(b.allowances, 0, 10000000, 0);
      const bonuses = clampNum(b.bonuses, 0, 10000000, 0);
      const deductions = clampNum(b.deductions, 0, 10000000, 0);
      const netSalary = Math.max(0, Number((baseSalary + allowances + bonuses - deductions).toFixed(2)));
      const rec = {
        month,
        empCode: cleanStr(b.empCode, 30),
        empName,
        entryType,
        baseSalary,
        allowances,
        bonuses,
        deductions,
        netSalary,
        status,
        createdAt: new Date().toISOString(),
      };
      const ref = await db.collection('hr_payroll').add(rec);
      await recordAudit(req.user, 'totos_corporate', 'hr_add_payroll', `إضافة قيد راتب ${rec.empName} (${netSalary} ج.م)`);
      res.json({ success: true, id: ref.id, entry: { id: ref.id, ...rec } });
    } catch (err) {
      return sendServerError(res, 'hr_payroll_post', err);
    }
  });

  app.post('/api/hr/assets', requireAuth, requirePerm('hr'), async (req, res) => {
    try {
      const b = req.body || {};
      const empName = cleanStr(b.empName, 140);
      const assetType = cleanStr(b.assetType, 80);
      if (!empName || !assetType) {
        return res.status(400).json({ success: false, error: 'اسم الموظف ونوع العهدة مطلوبان.' });
      }
      const handoverDate = cleanStr(b.handoverDate || cairoTodayIso(), 20);
      if (!isValidIsoDate(handoverDate)) {
        return res.status(400).json({ success: false, error: 'تاريخ التسليم غير صالح.' });
      }
      const rec = {
        empCode: cleanStr(b.empCode, 30),
        empName,
        assetType,
        description: cleanStr(b.description, 300),
        handoverDate,
        status: 'مسلّمة',
        updatedAt: new Date().toISOString(),
      };
      const ref = await db.collection('hr_assets').add(rec);
      await recordAudit(req.user, 'totos_corporate', 'hr_assign_asset', `تسليم عهدة (${rec.assetType}) إلى ${rec.empName}`);
      res.json({ success: true, id: ref.id, asset: { id: ref.id, ...rec } });
    } catch (err) {
      return sendServerError(res, 'hr_assets_post', err);
    }
  });
}
