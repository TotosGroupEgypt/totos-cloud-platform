import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8')
);

const adminApp = admin.apps.length
  ? admin.app()
  : admin.initializeApp({ projectId: firebaseConfig.projectId });

const db = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);
const authAdmin = admin.auth(adminApp);

const app = express();
app.use(express.json({ limit: '6mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PAYMENT_METHODS = ['تحويل بنكي', 'انستا باي', 'فودافون كاش', 'نقدي'];
const ORDER_STATUSES = [
  'قيد المراجعة',
  'متوفر بالمخزن',
  'مطلوب شراء',
  'تم الشراء',
  'تم الاستلام بالمخزن',
  'ملغي',
];
const SAFET_STATUSES = ['Open', 'Action Required', 'Under Review', 'Granted', 'Denied'];
const ALL_PERMS = [
  'admin',
  'hr',
  'ops',
  'procurement',
  'receiving',
  'warehouse',
  'pickup',
  'mgmt2027',
  'div_amazon_store',
  'div_scooter',
  'div_property',
  'div_lodge',
];

const TEAM_DEFAULTS = {
  ADMIN: Object.fromEntries(ALL_PERMS.map((k) => [k, true])),
  HR: { hr: true },
  OPS: { ops: true, receiving: true, warehouse: true, pickup: true, mgmt2027: true, div_amazon_store: true },
  PURCHASE: { procurement: true, div_amazon_store: true },
  DRIVERS: { div_scooter: true },
};

const BOOTSTRAP_ADMINS = new Set([
  'totos.group.egypt@gmail.com',
  'mohamed.aly.othman@gmail.com',
  'totos.group.server@gmail.com',
]);

function cairoTodayIso() {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(new Date());
}

function isCairoFriday(isoDate) {
  const d = new Date(`${isoDate || cairoTodayIso()}T12:00:00Z`);
  return d.getUTCDay() === 5;
}

function addDaysIso(isoDate, days) {
  const base = isoDate ? new Date(`${isoDate}T12:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) return cairoTodayIso();
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function daysBetweenIso(targetIso, fromIso = cairoTodayIso()) {
  if (!targetIso) return null;
  const a = new Date(`${targetIso}T00:00:00Z`);
  const b = new Date(`${fromIso}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}

function cleanStr(val, max = 240) {
  return String(val ?? '').trim().slice(0, max);
}

function toNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

async function recordAudit(user, division, action, summary) {
  try {
    await db.collection('audit_logs').add({
      action: cleanStr(action, 80),
      division: cleanStr(division, 60),
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorName: user.name || user.email || 'User',
      summary: cleanStr(summary, 500),
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Audit log write failed:', err.message);
  }
}

async function resolveUserProfile(decoded) {
  const ref = db.collection('users').doc(decoded.uid);
  const snap = await ref.get();
  const email = (decoded.email || '').toLowerCase();
  if (snap.exists) {
    const data = snap.data();
    return { id: snap.id, ...data };
  }
  const existingUsers = await db.collection('users').limit(1).get();
  const isFirst = existingUsers.empty || BOOTSTRAP_ADMINS.has(email);
  const team = isFirst ? 'ADMIN' : 'OPS';
  const profile = {
    uid: decoded.uid,
    email,
    name: cleanStr(decoded.name || email.split('@')[0] || 'مستخدم', 120),
    team,
    division: isFirst ? 'totos_corporate' : 'totos_amazon_store',
    status: 'active',
    phone: '',
    permissions: { ...(TEAM_DEFAULTS[team] || TEAM_DEFAULTS.OPS) },
    updatedAt: new Date().toISOString(),
  };
  await ref.set(profile);
  return profile;
}

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return res.status(401).json({ success: false, error: 'يجب تسجيل الدخول أولاً.' });
    const decoded = await authAdmin.verifyIdToken(token);
    const profile = await resolveUserProfile(decoded);
    if (profile.status === 'suspended') {
      return res.status(403).json({ success: false, error: 'هذا الحساب موقوف حالياً.' });
    }
    req.user = profile;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, error: 'جلسة الدخول غير صالحة أو منتهية.' });
  }
}

function hasPerm(user, ...perms) {
  if (!user) return false;
  if (user.team === 'ADMIN' || user.permissions?.admin) return true;
  return perms.some((p) => Boolean(user.permissions?.[p]));
}

function requirePerm(...perms) {
  return (req, res, next) => {
    if (!hasPerm(req.user, ...perms)) {
      return res.status(403).json({ success: false, error: 'ليست لديك صلاحية تنفيذ هذا الإجراء.' });
    }
    next();
  };
}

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
app.get('/api/bootstrap', requireAuth, async (req, res) => {
  try {
    const [ordersSnap, whSnap, empSnap, mgmtSnap, custodySnap, auditSnap] = await Promise.all([
      hasPerm(req.user, 'ops', 'procurement', 'receiving', 'div_amazon_store')
        ? db.collection('amazon_orders').limit(300).get()
        : Promise.resolve({ docs: [] }),
      hasPerm(req.user, 'warehouse', 'div_amazon_store')
        ? db.collection('amazon_warehouse').limit(300).get()
        : Promise.resolve({ docs: [] }),
      hasPerm(req.user, 'hr')
        ? db.collection('hr_employees').limit(200).get()
        : Promise.resolve({ docs: [] }),
      hasPerm(req.user, 'mgmt2027', 'pickup', 'ops')
        ? db.collection('amazon_mgmt2027').limit(300).get()
        : Promise.resolve({ docs: [] }),
      hasPerm(req.user, 'procurement', 'admin')
        ? db.collection('amazon_custody').limit(50).get()
        : Promise.resolve({ docs: [] }),
      hasPerm(req.user, 'admin')
        ? db.collection('audit_logs').orderBy('createdAt', 'desc').limit(12).get()
        : Promise.resolve({ docs: [] }),
    ]);

    const orders = ordersSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const wh = whSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const mgmt = mgmtSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const openCustody = custodySnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .find((c) => c.status === 'مفتوحة / جارية');

    res.json({
      success: true,
      user: req.user,
      today: cairoTodayIso(),
      isFriday: isCairoFriday(cairoTodayIso()),
      paymentMethods: PAYMENT_METHODS,
      orderStatuses: ORDER_STATUSES,
      safetStatuses: SAFET_STATUSES,
      divisions: [
        { id: 'totos_corporate', nameAr: 'Totos Group (الشركة الأم)', nameEn: 'Totos Group (Parent)', active: true },
        { id: 'totos_amazon_store', nameAr: 'Totos Amazon Store', nameEn: 'Totos Amazon Store', active: true },
        { id: 'totos_scooter', nameAr: 'Totos Scooter', nameEn: 'Totos Scooter', active: false, phase: 'المرحلة 2' },
        { id: 'totos_property', nameAr: 'Totos Property', nameEn: 'Totos Property', active: false, phase: 'المرحلة 2' },
        { id: 'totos_lodge', nameAr: 'Totos Lodge', nameEn: 'Totos Lodge', active: false, phase: 'المرحلة 2' },
      ],
      kpis: {
        pendingOrders: orders.filter((o) => o.status === 'قيد المراجعة').length,
        purchaseNeeded: orders.filter((o) => o.status === 'مطلوب شراء').length,
        awaitingReceiving: orders.filter((o) => o.status === 'تم الشراء').length,
        lowStock: wh.filter((p) => p.status !== 'متوفر').length,
        openSafeT: mgmt.filter((m) => m.tab === 'safet' && !['Granted', 'Denied'].includes(m.status)).length,
        openTasks: mgmt.filter((m) => m.tab === 'task_calendar' && !['Done', 'Cancelled'].includes(m.status)).length,
        activeEmployees: empSnap.docs.filter((d) => d.data().status === 'نشط').length,
        custodyBalance: openCustody ? toNum(openCustody.remainingBalance) : 0,
      },
      recentAudit: auditSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ======================== PRIVATE FILES (STRICTLY AUTHORIZED) ========================
app.post('/api/files', requireAuth, async (req, res) => {
  try {
    const { fileName, mimeType, dataUrl, division, requiredPerm } = req.body || {};
    const cleanData = String(dataUrl || '');
    if (!cleanData.startsWith('data:') || cleanData.length > 850000) {
      return res.status(400).json({ success: false, error: 'الملف غير صالح أو يتجاوز الحد المسموح (600KB).' });
    }
    const perm = ALL_PERMS.includes(requiredPerm) ? requiredPerm : 'admin';
    const docRef = await db.collection('private_files').add({
      ownerUid: req.user.uid,
      division: cleanStr(division || 'totos_corporate', 60),
      requiredPerm: perm,
      fileName: cleanStr(fileName || 'document', 160),
      mimeType: cleanStr(mimeType || 'image/jpeg', 60),
      dataUrl: cleanData,
      createdAt: new Date().toISOString(),
    });
    await recordAudit(req.user, division || 'totos_corporate', 'private_file_upload', `رفع ملف خاص: ${cleanStr(fileName, 80)}`);
    res.json({ success: true, fileId: docRef.id });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/files/:id', requireAuth, async (req, res) => {
  try {
    const snap = await db.collection('private_files').doc(req.params.id).get();
    if (!snap.exists) return res.status(404).json({ success: false, error: 'الملف غير موجود.' });
    const file = snap.data();
    const allowed = file.ownerUid === req.user.uid || hasPerm(req.user, 'admin', file.requiredPerm);
    if (!allowed) {
      return res.status(403).json({ success: false, error: 'غير مصرّح لك بعرض هذا الملف الخاص.' });
    }
    res.json({
      success: true,
      fileName: file.fileName,
      mimeType: file.mimeType,
      dataUrl: file.dataUrl,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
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
    res.status(500).json({ success: false, error: err.message });
  }
});

app.patch('/api/admin/users/:uid', requireAuth, requirePerm('admin'), async (req, res) => {
  try {
    const { team, status, division, name, phone, permissions } = req.body || {};
    const ref = db.collection('users').doc(req.params.uid);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ success: false, error: 'المستخدم غير موجود.' });
    const cleanPerms = {};
    ALL_PERMS.forEach((k) => {
      if (permissions && typeof permissions[k] === 'boolean') cleanPerms[k] = permissions[k];
      else if (team && TEAM_DEFAULTS[team]) cleanPerms[k] = Boolean(TEAM_DEFAULTS[team][k]);
    });
    const patch = {
      ...(name !== undefined ? { name: cleanStr(name, 120) } : {}),
      ...(phone !== undefined ? { phone: cleanStr(phone, 40) } : {}),
      ...(team ? { team: cleanStr(team, 40) } : {}),
      ...(division ? { division: cleanStr(division, 60) } : {}),
      ...(status === 'active' || status === 'suspended' ? { status } : {}),
      ...(Object.keys(cleanPerms).length ? { permissions: cleanPerms } : {}),
      updatedAt: new Date().toISOString(),
    };
    await ref.update(patch);
    await recordAudit(req.user, 'totos_corporate', 'admin_update_user', `تحديث صلاحيات المستخدم ${snap.data().email}`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/admin/audit', requireAuth, requirePerm('admin'), async (req, res) => {
  try {
    const division = cleanStr(req.query.division || '', 60);
    const snap = await db.collection('audit_logs').orderBy('createdAt', 'desc').limit(120).get();
    let logs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (division) logs = logs.filter((l) => l.division === division);
    res.json({ success: true, logs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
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
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/hr/employees', requireAuth, requirePerm('hr'), async (req, res) => {
  try {
    const b = req.body || {};
    const fullName = cleanStr(b.fullName, 140);
    if (!fullName) return res.status(400).json({ success: false, error: 'اسم الموظف مطلوب.' });
    const countSnap = await db.collection('hr_employees').get();
    const empCode = cleanStr(b.empCode, 30) || `TG-${String(countSnap.size + 1).padStart(3, '0')}`;
    const hireDate = cleanStr(b.hireDate, 20) || cairoTodayIso();
    const probationEnd = addDaysIso(hireDate, 90);
    const payMethod = PAYMENT_METHODS.includes(b.payMethod) ? b.payMethod : 'تحويل بنكي';
    const doc = {
      empCode,
      fullName,
      email: cleanStr(b.email, 200).toLowerCase(),
      phone: cleanStr(b.phone, 40),
      division: cleanStr(b.division || 'totos_amazon_store', 60),
      jobTitle: cleanStr(b.jobTitle, 100),
      hireDate,
      probationEnd,
      status: cleanStr(b.status || 'نشط', 30),
      baseSalary: toNum(b.baseSalary, 0),
      fixedAllowances: toNum(b.fixedAllowances, 0),
      payMethod,
      annualLeaveQuota: toNum(b.annualLeaveQuota, 21),
      casualLeaveQuota: toNum(b.casualLeaveQuota, 6),
      idDocFileId: cleanStr(b.idDocFileId, 120),
      updatedAt: new Date().toISOString(),
    };
    const ref = b.id ? db.collection('hr_employees').doc(b.id) : db.collection('hr_employees').doc();
    await ref.set(doc, { merge: true });
    await recordAudit(req.user, 'totos_corporate', 'hr_upsert_employee', `حفظ موظف: ${fullName} (${empCode})`);
    res.json({ success: true, id: ref.id, employee: { id: ref.id, ...doc } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/hr/leaves', requireAuth, async (req, res) => {
  try {
    const b = req.body || {};
    const startDate = cleanStr(b.startDate, 20) || cairoTodayIso();
    const endDate = cleanStr(b.endDate, 20) || startDate;
    const days = Math.max(1, (daysBetweenIso(endDate, startDate) ?? 0) + 1);
    const rec = {
      ownerUid: req.user.uid,
      empName: cleanStr(b.empName || req.user.name, 140),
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
    res.status(500).json({ success: false, error: err.message });
  }
});

app.patch('/api/hr/leaves/:id', requireAuth, requirePerm('hr'), async (req, res) => {
  try {
    const status = cleanStr(req.body?.status, 30);
    if (!['مقبولة', 'مرفوضة', 'قيد المراجعة'].includes(status)) {
      return res.status(400).json({ success: false, error: 'حالة غير صالحة.' });
    }
    await db.collection('hr_leaves').doc(req.params.id).update({
      status,
      reviewedBy: req.user.name,
      updatedAt: new Date().toISOString(),
    });
    await recordAudit(req.user, 'totos_corporate', 'hr_decide_leave', `تحديث حالة الإجازة إلى ${status}`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/hr/payroll', requireAuth, requirePerm('hr'), async (req, res) => {
  try {
    const b = req.body || {};
    const baseSalary = toNum(b.baseSalary, 0);
    const allowances = toNum(b.allowances, 0);
    const bonuses = toNum(b.bonuses, 0);
    const deductions = toNum(b.deductions, 0);
    const netSalary = Math.max(0, baseSalary + allowances + bonuses - deductions);
    const rec = {
      month: cleanStr(b.month || cairoTodayIso().slice(0, 7), 10),
      empCode: cleanStr(b.empCode, 30),
      empName: cleanStr(b.empName, 140),
      entryType: cleanStr(b.entryType || 'PAYSLIP', 20),
      baseSalary,
      allowances,
      bonuses,
      deductions,
      netSalary,
      status: cleanStr(b.status || 'قيد الصرف', 30),
      createdAt: new Date().toISOString(),
    };
    const ref = await db.collection('hr_payroll').add(rec);
    await recordAudit(req.user, 'totos_corporate', 'hr_add_payroll', `إضافة قيد راتب ${rec.empName} (${netSalary} ج.م)`);
    res.json({ success: true, id: ref.id, entry: { id: ref.id, ...rec } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/hr/assets', requireAuth, requirePerm('hr'), async (req, res) => {
  try {
    const b = req.body || {};
    const rec = {
      empCode: cleanStr(b.empCode, 30),
      empName: cleanStr(b.empName, 140),
      assetType: cleanStr(b.assetType, 80),
      description: cleanStr(b.description, 300),
      handoverDate: cleanStr(b.handoverDate || cairoTodayIso(), 20),
      status: 'مسلّمة',
      updatedAt: new Date().toISOString(),
    };
    const ref = await db.collection('hr_assets').add(rec);
    await recordAudit(req.user, 'totos_corporate', 'hr_assign_asset', `تسليم عهدة (${rec.assetType}) إلى ${rec.empName}`);
    res.json({ success: true, id: ref.id, asset: { id: ref.id, ...rec } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ======================== AMAZON STORE: ORDERS, SHOPPING & RECEIVING ========================
app.get('/api/amazon/orders', requireAuth, requirePerm('ops', 'procurement', 'receiving', 'div_amazon_store'), async (_req, res) => {
  try {
    const snap = await db.collection('amazon_orders').orderBy('createdAt', 'desc').limit(300).get();
    const orders = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const shoppingMap = new Map();
    orders
      .filter((o) => o.status === 'مطلوب شراء')
      .forEach((o) => {
        const rem = Math.max(0, toNum(o.qty, 1) - toNum(o.purchasedQty, 0));
        if (rem <= 0) return;
        const key = (o.asin || o.productName).toUpperCase();
        const cur = shoppingMap.get(key) || {
          asin: o.asin,
          productName: o.productName,
          totalQty: 0,
          orderIds: [],
          preferredStore: o.preferredStore || 'غير محدد',
          opsNotes: [],
          imageUrl: o.imageUrl || (o.asin ? `https://images-eu.ssl-images-amazon.com/images/P/${o.asin}.01._SCRM_.jpg` : ''),
        };
        cur.totalQty += rem;
        cur.orderIds.push(o.orderId);
        if (o.opsNotes) cur.opsNotes.push(o.opsNotes);
        shoppingMap.set(key, cur);
      });
    res.json({
      success: true,
      orders,
      shoppingList: Array.from(shoppingMap.values()),
      receivingList: orders.filter((o) => o.status === 'تم الشراء'),
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/amazon/orders', requireAuth, requirePerm('ops', 'div_amazon_store'), async (req, res) => {
  try {
    const b = req.body || {};
    const asin = cleanStr(b.asin, 20).toUpperCase();
    const orderId = cleanStr(b.orderId, 40) || `MAN-${Date.now().toString().slice(-7)}`;
    const productName = cleanStr(b.productName, 240);
    if (!productName) return res.status(400).json({ success: false, error: 'اسم المنتج مطلوب.' });
    const status = ORDER_STATUSES.includes(b.status) ? b.status : 'قيد المراجعة';
    const rec = {
      orderId,
      asin,
      productName,
      qty: Math.max(1, toNum(b.qty, 1)),
      purchasedQty: 0,
      shipBy: cleanStr(b.shipBy || addDaysIso(cairoTodayIso(), 2), 20),
      status,
      opsNotes: cleanStr(b.opsNotes, 400),
      preferredStore: cleanStr(b.preferredStore || 'غير محدد', 100),
      imageUrl: cleanStr(b.imageUrl, 400) || (asin ? `https://images-eu.ssl-images-amazon.com/images/P/${asin}.01._SCRM_.jpg` : ''),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const ref = await db.collection('amazon_orders').add(rec);
    await recordAudit(req.user, 'totos_amazon_store', 'amazon_create_order', `إضافة طلب ${orderId} (${productName})`);
    res.json({ success: true, id: ref.id, order: { id: ref.id, ...rec } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.patch('/api/amazon/orders/:id/decision', requireAuth, requirePerm('ops', 'receiving', 'div_amazon_store'), async (req, res) => {
  try {
    const { status, opsNotes, preferredStore } = req.body || {};
    if (status && !ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, error: 'حالة الطلب غير صالحة.' });
    }
    const ref = db.collection('amazon_orders').doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ success: false, error: 'الطلب غير موجود.' });
    const patch = {
      ...(status ? { status } : {}),
      ...(opsNotes !== undefined ? { opsNotes: cleanStr(opsNotes, 400) } : {}),
      ...(preferredStore !== undefined ? { preferredStore: cleanStr(preferredStore, 100) } : {}),
      ...(status === 'مطلوب شراء' ? { purchasedQty: 0 } : {}),
      updatedAt: new Date().toISOString(),
    };
    await ref.update(patch);
    await recordAudit(req.user, 'totos_amazon_store', 'ops_decision', `تحديث الطلب ${snap.data().orderId} → ${status || 'ملاحظة'}`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/amazon/shopping/purchase', requireAuth, requirePerm('procurement', 'div_amazon_store'), async (req, res) => {
  try {
    const asin = cleanStr(req.body?.asin, 20).toUpperCase();
    let remainingToBuy = Math.max(1, toNum(req.body?.qty, 1));
    const snap = await db
      .collection('amazon_orders')
      .where('asin', '==', asin)
      .where('status', '==', 'مطلوب شراء')
      .get();
    const docs = snap.docs.sort((a, b) => String(a.data().createdAt || '').localeCompare(String(b.data().createdAt || '')));
    const batch = db.batch();
    let updatedCount = 0;
    for (const d of docs) {
      if (remainingToBuy <= 0) break;
      const o = d.data();
      const needed = Math.max(0, toNum(o.qty, 1) - toNum(o.purchasedQty, 0));
      if (needed <= 0) continue;
      const take = Math.min(needed, remainingToBuy);
      const newPurchased = toNum(o.purchasedQty, 0) + take;
      const done = newPurchased >= toNum(o.qty, 1);
      batch.update(d.ref, {
        purchasedQty: newPurchased,
        status: done ? 'تم الشراء' : 'مطلوب شراء',
        updatedAt: new Date().toISOString(),
      });
      remainingToBuy -= take;
      updatedCount++;
    }
    await batch.commit();
    await recordAudit(req.user, 'totos_amazon_store', 'procurement_purchase', `تأكيد شراء ASIN ${asin} بواسطة مسئول المشتريات (${req.user.name})`);
    res.json({ success: true, updatedCount });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ======================== AMAZON STORE: CUSTODY ========================
app.get('/api/amazon/custody', requireAuth, requirePerm('procurement', 'admin', 'div_amazon_store'), async (_req, res) => {
  try {
    const snap = await db.collection('amazon_custody').orderBy('createdAt', 'desc').limit(60).get();
    res.json({ success: true, shifts: snap.docs.map((d) => ({ id: d.id, ...d.data() })), paymentMethods: PAYMENT_METHODS });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/amazon/custody/topup', requireAuth, requirePerm('admin'), async (req, res) => {
  try {
    const amount = toNum(req.body?.amount, 0);
    if (amount <= 0) return res.status(400).json({ success: false, error: 'المبلغ يجب أن يكون أكبر من صفر.' });
    const paymentMethod = PAYMENT_METHODS.includes(req.body?.paymentMethod) ? req.body.paymentMethod : 'تحويل بنكي';
    const officerName = cleanStr(req.body?.officerName || 'فريق المشتريات', 120);
    const notes = cleanStr(req.body?.notes, 300);
    const proofFileId = cleanStr(req.body?.proofFileId, 120);

    const result = await db.runTransaction(async (tx) => {
      const openSnap = await tx.get(db.collection('amazon_custody').where('status', '==', 'مفتوحة / جارية'));
      let carryover = 0;
      openSnap.docs.forEach((d) => {
        carryover += toNum(d.data().remainingBalance, 0);
        tx.update(d.ref, { status: 'تمت التسوية', closedAt: new Date().toISOString() });
      });
      const newCash = carryover + amount;
      const code = `CST-${cairoTodayIso().replace(/-/g, '')}-${crypto.randomInt(10, 99)}`;
      const newRef = db.collection('amazon_custody').doc();
      const shift = {
        custodyCode: code,
        officerName,
        cashReceived: newCash,
        addedAmount: amount,
        carryover,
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
    await recordAudit(req.user, 'totos_amazon_store', 'custody_topup', `شحن عهدة ${result.custodyCode} بمبلغ ${amount} ج.م (${paymentMethod})`);
    res.json({ success: true, shift: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/amazon/custody/expense', requireAuth, requirePerm('procurement', 'admin'), async (req, res) => {
  try {
    const amount = toNum(req.body?.amount, 0);
    if (amount <= 0) return res.status(400).json({ success: false, error: 'قيمة الريسيت يجب أن تكون أكبر من صفر.' });
    const store = cleanStr(req.body?.store || 'سوبر ماركت', 100);
    const proofFileId = cleanStr(req.body?.proofFileId, 120);
    const updated = await db.runTransaction(async (tx) => {
      const openSnap = await tx.get(db.collection('amazon_custody').where('status', '==', 'مفتوحة / جارية').limit(1));
      if (openSnap.empty) throw new Error('لا توجد عهدة مفتوحة حالياً.');
      const doc = openSnap.docs[0];
      const d = doc.data();
      const newSpent = toNum(d.totalSpent, 0) + amount;
      const newRem = toNum(d.cashReceived, 0) - newSpent;
      const exp = {
        id: crypto.randomUUID().slice(0, 8),
        store,
        amount,
        proofFileId,
        by: req.user.name,
        at: new Date().toISOString(),
      };
      tx.update(doc.ref, {
        totalSpent: newSpent,
        remainingBalance: newRem,
        expenses: [...(d.expenses || []), exp],
      });
      return { custodyCode: d.custodyCode, remainingBalance: newRem };
    });
    await recordAudit(req.user, 'totos_amazon_store', 'custody_expense', `تسجيل ريسيت ${store} بمبلغ ${amount} ج.م`);
    res.json({ success: true, ...updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ======================== AMAZON STORE: WAREHOUSE ========================
app.get('/api/amazon/warehouse', requireAuth, requirePerm('warehouse', 'ops', 'div_amazon_store'), async (_req, res) => {
  try {
    const snap = await db.collection('amazon_warehouse').limit(400).get();
    res.json({ success: true, products: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/amazon/warehouse/products', requireAuth, requirePerm('warehouse', 'div_amazon_store'), async (req, res) => {
  try {
    const b = req.body || {};
    const sku = cleanStr(b.sku, 60).toUpperCase() || `SKU-${Date.now().toString().slice(-6)}`;
    const nameAr = cleanStr(b.nameAr, 200);
    if (!nameAr) return res.status(400).json({ success: false, error: 'اسم المنتج مطلوب.' });
    const stock = Math.max(0, toNum(b.stock, 0));
    const reorderLevel = Math.max(0, toNum(b.reorderLevel, 3));
    const status = stock <= 0 ? 'نافد' : stock <= reorderLevel ? 'منخفض' : 'متوفر';
    const rec = {
      sku,
      nameAr,
      nameEn: cleanStr(b.nameEn, 200),
      barcode: cleanStr(b.barcode, 60),
      asin: cleanStr(b.asin, 20).toUpperCase(),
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
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/amazon/warehouse/move', requireAuth, requirePerm('warehouse', 'div_amazon_store'), async (req, res) => {
  try {
    const { sku, action, qty, note } = req.body || {};
    const count = Math.max(1, toNum(qty, 1));
    const ref = db.collection('amazon_warehouse').doc(cleanStr(sku, 60).toUpperCase());
    const out = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error('الصنف غير موجود في المخزن.');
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
    await recordAudit(req.user, 'totos_amazon_store', 'warehouse_move', `حركة مخزن (${action}) للصنف ${out.sku} × ${count} ${cleanStr(note, 100)}`);
    res.json({ success: true, ...out });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ======================== AMAZON STORE: MANAGEMENT 2027 ========================
async function syncRefusedDeliveryTask(orderId, deductionDate, actor) {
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
  const note = daysPassed >= 21 ? '⚠️ الأوردر مطلوب Safe-T (تجاوز 21 يوماً)' : 'متابعة مرتجع Refused Delivery (21 يوماً)';
  const payload = {
    tab: 'task_calendar',
    title: '↩️ Return Follow Up',
    orderId,
    date: followUpDate,
    status,
    priority: daysPassed >= 21 ? 'High' : 'Medium',
    assignedTo: actor.name || 'Mohamed',
    note,
    updatedAt: new Date().toISOString(),
  };
  if (existing.empty) await db.collection('amazon_mgmt2027').add(payload);
  else await existing.docs[0].ref.update(payload);
}

async function syncSafeTLifecycle(orderId, safetStatus, followUpDate, claimId, actor) {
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

  const batch = db.batch();
  let hasSafetTask = false;
  tasksSnap.docs.forEach((d) => {
    const t = d.data();
    if (t.title === '🛡️ Safe-T Follow Up') {
      hasSafetTask = true;
      batch.update(d.ref, {
        status: isClosed ? 'Done' : 'Pending',
        date: followUpDate || t.date,
        note: closeNote,
        updatedAt: new Date().toISOString(),
      });
    } else if (t.title === '↩️ Return Follow Up') {
      batch.update(d.ref, {
        status: isClosed ? 'Done' : 'In Progress',
        note: closeNote,
        updatedAt: new Date().toISOString(),
      });
    }
  });
  if (!hasSafetTask) {
    batch.set(db.collection('amazon_mgmt2027').doc(), {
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
    });
  }
  await batch.commit();
}

app.get('/api/amazon/mgmt2027', requireAuth, requirePerm('mgmt2027', 'pickup', 'ops', 'div_amazon_store'), async (_req, res) => {
  try {
    const snap = await db.collection('amazon_mgmt2027').limit(500).get();
    const today = cairoTodayIso();
    const all = snap.docs.map((d) => {
      const rec = { id: d.id, ...d.data() };
      if (rec.tab === 'safet') {
        rec.daysLeft = rec.status === 'Granted' ? '✅' : rec.status === 'Denied' ? '❌' : daysBetweenIso(rec.date, today);
      } else if (rec.tab === 'task_calendar') {
        rec.daysLeft = rec.status === 'Done' ? '✅' : rec.status === 'Cancelled' ? '❌' : daysBetweenIso(rec.date, today);
      } else if (rec.tab === 'deduction') {
        rec.daysPassed = Math.max(0, -(daysBetweenIso(rec.date, today) ?? 0));
      }
      return rec;
    });

    const sortOpenFirst = (list, closedStatuses) =>
      list.sort((a, b) => {
        const aClosed = closedStatuses.includes(a.status) ? 1 : 0;
        const bClosed = closedStatuses.includes(b.status) ? 1 : 0;
        if (aClosed !== bClosed) return aClosed - bClosed;
        const da = typeof a.daysLeft === 'number' ? a.daysLeft : 99999;
        const dbv = typeof b.daysLeft === 'number' ? b.daysLeft : 99999;
        return aClosed === 0 ? da - dbv : String(b.date || '').localeCompare(String(a.date || ''));
      });

    const safet = sortOpenFirst(all.filter((r) => r.tab === 'safet'), ['Granted', 'Denied']);
    const tasks = sortOpenFirst(all.filter((r) => r.tab === 'task_calendar'), ['Done', 'Cancelled']);
    const returns = all
      .filter((r) => r.tab === 'returns')
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    const deduction = all
      .filter((r) => r.tab === 'deduction')
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    const pickup = all
      .filter((r) => r.tab === 'pickup')
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    const products = all.filter((r) => r.tab === 'products');

    let todayPickup = pickup.find((p) => p.date === today) || {
      date: today,
      otp: '',
      ordersScanned: [],
      returnsCount: returns.filter((r) => r.date === today && !r.confirmed).length,
      status: isCairoFriday(today) ? 'Day Off' : 'Pending',
    };

    res.json({
      success: true,
      today,
      isFriday: isCairoFriday(today),
      todayPickup,
      tabs: { safet, task_calendar: tasks, returns, deduction, pickup, products },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/amazon/mgmt2027/:tab', requireAuth, requirePerm('mgmt2027', 'pickup', 'ops'), async (req, res) => {
  try {
    const tab = cleanStr(req.params.tab, 30);
    const b = req.body || {};
    const today = cairoTodayIso();
    if (!['safet', 'task_calendar', 'returns', 'deduction', 'pickup', 'products'].includes(tab)) {
      return res.status(400).json({ success: false, error: 'تبويب غير صالح.' });
    }
    if (tab === 'pickup' && isCairoFriday(b.date || today)) {
      return res.status(400).json({ success: false, error: 'يوم الجمعة إجازة رسمية (Day Off) ولا يُسجّل فيه PickUp.' });
    }
    const baseDate = cleanStr(b.date, 20) || (tab === 'safet' ? addDaysIso(today, 2) : today);
    const rec = {
      tab,
      orderId: cleanStr(b.orderId, 40),
      claimId: cleanStr(b.claimId, 40),
      title: cleanStr(b.title, 240),
      date: baseDate,
      status: cleanStr(b.status, 40) || (tab === 'safet' ? 'Open' : 'Pending'),
      assignedTo: cleanStr(b.assignedTo || req.user.name || 'Mohamed', 100),
      note: cleanStr(b.note, 500),
      refundReason: cleanStr(b.refundReason, 120),
      otp: cleanStr(b.otp, 20),
      confirmed: Boolean(b.confirmed),
      itemCost: toNum(b.itemCost, 0),
      sellingPrice: toNum(b.sellingPrice, 0),
      ordersScanned: Array.isArray(b.ordersScanned) ? b.ordersScanned.slice(0, 200) : [],
      updatedAt: new Date().toISOString(),
    };
    const ref = await db.collection('amazon_mgmt2027').add(rec);
    if (tab === 'deduction' && /refused\s*delivery/i.test(rec.refundReason)) {
      await syncRefusedDeliveryTask(rec.orderId, rec.date, req.user);
    }
    if (tab === 'safet') {
      await syncSafeTLifecycle(rec.orderId, rec.status, rec.date, rec.claimId, req.user);
    }
    await recordAudit(req.user, 'totos_amazon_store', `mgmt2027_create_${tab}`, `إضافة سجل ${tab}: ${rec.orderId || rec.title}`);
    res.json({ success: true, id: ref.id, record: { id: ref.id, ...rec } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.patch('/api/amazon/mgmt2027/:id', requireAuth, requirePerm('mgmt2027', 'pickup', 'ops'), async (req, res) => {
  try {
    const ref = db.collection('amazon_mgmt2027').doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ success: false, error: 'السجل غير موجود.' });
    const cur = snap.data();
    const b = req.body || {};
    const patch = { updatedAt: new Date().toISOString() };
    if (b.status !== undefined) patch.status = cleanStr(b.status, 40);
    if (b.date !== undefined) {
      patch.date = cleanStr(b.date, 20);
      if (cur.tab === 'safet' && !['Granted', 'Denied'].includes(patch.status || cur.status) && patch.date !== cur.date) {
        patch.status = 'Under Review';
      }
    }
    if (b.note !== undefined) patch.note = cleanStr(b.note, 500);
    if (b.confirmed !== undefined) {
      patch.confirmed = Boolean(b.confirmed);
      patch.status = patch.confirmed ? 'Confirmed' : 'Pending Confirmation';
    }
    if (b.otp !== undefined) patch.otp = cleanStr(b.otp, 20);
    if (Array.isArray(b.ordersScanned)) patch.ordersScanned = b.ordersScanned.slice(0, 200);

    await ref.update(patch);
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
      const batch = db.batch();
      tSnap.docs.forEach((d) => batch.update(d.ref, { status: 'Done', note: '✅ تم استلام المرتجع وتأكيده' }));
      await batch.commit();
    }
    await recordAudit(req.user, 'totos_amazon_store', `mgmt2027_update_${cur.tab}`, `تحديث ${cur.tab} (${cur.orderId || req.params.id})`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/amazon/mgmt2027/:id', requireAuth, requirePerm('mgmt2027', 'admin'), async (req, res) => {
  try {
    await db.collection('amazon_mgmt2027').doc(req.params.id).delete();
    await recordAudit(req.user, 'totos_amazon_store', 'mgmt2027_delete', `حذف سجل ${req.params.id}`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// SPA fallback
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = parseInt(process.env.PORT || '8080', 10);
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(PORT, HOST, () => {
  console.log(`Totos Group Platform listening at http://localhost:${PORT}`);
});
