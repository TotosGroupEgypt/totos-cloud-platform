import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '../..');
export const firebaseConfig = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'firebase-applet-config.json'), 'utf8')
);

const adminApp = admin.apps.length
  ? admin.app()
  : admin.initializeApp({ projectId: firebaseConfig.projectId });

export const db = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);
export const authAdmin = admin.auth(adminApp);

export const PAYMENT_METHODS = ['تحويل بنكي', 'انستا باي', 'فودافون كاش', 'نقدي'];

export const ORDER_STATUSES = [
  'قيد المراجعة',
  'متوفر بالمخزن',
  'مطلوب شراء',
  'تم الشراء',
  'تم الاستلام بالمخزن',
  'ملغي',
];

export const SAFET_STATUSES = [
  'Open',
  'Action Required',
  'Under Review',
  'Granted',
  'Denied',
];

export const VALID_DIVISIONS = new Set([
  'totos_corporate',
  'totos_amazon_store',
  'totos_scooter',
  'totos_property',
  'totos_lodge',
]);

export const ALLOWED_FILE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export const ALL_PERMS = [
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
  'scooter_fleet',
  'scooter_fuel',
  'scooter_maintenance',
  'scooter_licenses',
  'scooter_settings',
  'div_property',
  'property_units',
  'property_contracts',
  'property_rents',
  'property_docs',
  'div_lodge',
  'lodge_units',
  'lodge_bookings',
  'lodge_expenses',
];

export const PERM_TO_DIVISION = {
  hr: 'totos_corporate',
  ops: 'totos_amazon_store',
  procurement: 'totos_amazon_store',
  receiving: 'totos_amazon_store',
  warehouse: 'totos_amazon_store',
  pickup: 'totos_amazon_store',
  mgmt2027: 'totos_amazon_store',
  div_amazon_store: 'totos_amazon_store',
  div_scooter: 'totos_scooter',
  scooter_fleet: 'totos_scooter',
  scooter_fuel: 'totos_scooter',
  scooter_maintenance: 'totos_scooter',
  scooter_licenses: 'totos_scooter',
  scooter_settings: 'totos_scooter',
  div_property: 'totos_property',
  property_units: 'totos_property',
  property_contracts: 'totos_property',
  property_rents: 'totos_property',
  property_docs: 'totos_property',
  div_lodge: 'totos_lodge',
  lodge_units: 'totos_lodge',
  lodge_bookings: 'totos_lodge',
  lodge_expenses: 'totos_lodge',
};

export const TEAM_DEFAULTS = {
  ADMIN: Object.fromEntries(ALL_PERMS.map((k) => [k, true])),
  HR: { hr: true },
  OPS: {
    ops: true,
    receiving: true,
    warehouse: true,
    pickup: true,
    mgmt2027: true,
    div_amazon_store: true,
  },
  PURCHASE: { procurement: true, div_amazon_store: true },
  DRIVERS: {
    div_scooter: true,
    scooter_fleet: true,
    scooter_fuel: true,
    scooter_maintenance: true,
    scooter_licenses: true,
  },
  PROPERTY: {
    div_property: true,
    property_units: true,
    property_contracts: true,
    property_rents: true,
    property_docs: true,
  },
  LODGE: {
    div_lodge: true,
    lodge_units: true,
    lodge_bookings: true,
    lodge_expenses: true,
  },
  PENDING: {},
};

export function cleanStr(val, max = 240) {
  if (typeof val !== 'string' && typeof val !== 'number') return '';
  return String(val).trim().slice(0, max);
}

export const BOOTSTRAP_ADMIN_EMAIL = cleanStr(
  process.env.BOOTSTRAP_ADMIN_EMAIL || 'mohamed.aly.othman@gmail.com',
  200
).toLowerCase();

export function cairoTodayIso() {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(new Date());
}

export function isCairoFriday(isoDate) {
  const d = new Date(`${isoDate || cairoTodayIso()}T12:00:00Z`);
  return d.getUTCDay() === 5;
}

export function addDaysIso(isoDate, days) {
  const base = isoDate ? new Date(`${isoDate}T12:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) return cairoTodayIso();
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function daysBetweenIso(targetIso, fromIso = cairoTodayIso()) {
  if (!targetIso) return null;
  const a = new Date(`${targetIso}T00:00:00Z`);
  const b = new Date(`${fromIso}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}

export function toNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function clampInt(val, min, max, fallback = min) {
  const n = Math.floor(toNum(val, fallback));
  return Math.min(max, Math.max(min, n));
}

export function clampNum(val, min, max, fallback = min) {
  const n = toNum(val, fallback);
  return Math.min(max, Math.max(min, n));
}

export function validPaymentMethod(val, fallback = 'نقدي') {
  const s = cleanStr(val, 40);
  return PAYMENT_METHODS.includes(s) ? s : fallback;
}

export function isValidDocId(id) {
  return (
    typeof id === 'string' &&
    /^[A-Za-z0-9_-]{1,128}$/.test(id) &&
    !/^__.*__$/.test(id)
  );
}

export function assertValidDocId(id, label = 'المعرّف') {
  if (!isValidDocId(id)) {
    const err = new Error(`${label} غير صالح.`);
    err.statusCode = 400;
    throw err;
  }
  return id;
}

export function isValidIsoDate(val) {
  if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const parsed = new Date(`${val}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === val;
}

export function isValidAsin(val) {
  return typeof val === 'string' && /^[A-Z0-9]{6,20}$/.test(val);
}

export function isValidHttpsUrl(url) {
  if (url === undefined || url === null || String(url).trim() === '') return true;
  if (typeof url !== 'string') return false;
  const s = url.trim();
  return s.length <= 400 && /^https:\/\/[^\s"'<>]+$/i.test(s);
}

export function checkMagicBytes(mimeType, base64Body) {
  if (typeof base64Body !== 'string' || base64Body.length < 8) return false;
  let buf;
  try {
    buf = Buffer.from(base64Body.slice(0, 24), 'base64');
  } catch {
    return false;
  }
  if (buf.length < 4) return false;
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mimeType === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf.slice(0, 4).toString('ascii') === 'RIFF' &&
      buf.slice(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'application/pdf') {
    return buf.length >= 5 && buf.slice(0, 5).toString('ascii') === '%PDF-';
  }
  return false;
}

export function createRateLimiter({ windowMs, max }) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.user?.uid || req.ip || 'anon';
    const now = Date.now();
    if (hits.size > 500) {
      for (const [k, entry] of hits) {
        if (now > entry.resetAt) hits.delete(k);
      }
    }
    const cur = hits.get(key);
    if (!cur || now > cur.resetAt) {
      if (!cur && hits.size >= 2000) {
        const oldestKey = hits.keys().next().value;
        if (oldestKey !== undefined) hits.delete(oldestKey);
      }
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (cur.count >= max) {
      return res.status(429).json({
        success: false,
        error: 'تم تجاوز الحد المسموح للطلبات مؤقتاً، يرجى المحاولة بعد قليل.',
      });
    }
    cur.count += 1;
    return next();
  };
}

export function nextSequentialCode(prefix, existingCodes) {
  let maxNum = 0;
  const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  for (const code of existingCodes) {
    const m = String(code || '').match(re);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(3, '0')}`;
}

// Admin privilege is derived strictly from permissions.admin (never team label alone).
export function hasPerm(user, ...perms) {
  if (!user) return false;
  if (user.permissions?.admin === true) return true;
  return perms.filter(Boolean).some((p) => user.permissions?.[p] === true);
}

export function requirePerm(...perms) {
  return (req, res, next) => {
    if (!hasPerm(req.user, ...perms)) {
      return res.status(403).json({ success: false, error: 'ليست لديك صلاحية تنفيذ هذا الإجراء.' });
    }
    next();
  };
}

export async function verifyPrivateFileLink(fileId, expectedDivision, expectedPerm, user, tx = null) {
  const cleanId = cleanStr(fileId, 140);
  if (!cleanId) return '';
  assertValidDocId(cleanId, 'معرّف الملف الخاص');
  const ref = db.collection('private_files').doc(cleanId);
  const snap = tx ? await tx.get(ref) : await ref.get();
  if (!snap.exists) {
    const err = new Error('الملف الخاص غير موجود.');
    err.statusCode = 400;
    throw err;
  }
  const data = snap.data() || {};
  // Strictly enforce exact division and exact requiredPerm (no cross-perm bypass, even for admin).
  if (
    data.division !== expectedDivision ||
    data.requiredPerm !== expectedPerm ||
    !hasPerm(user, 'admin', data.requiredPerm)
  ) {
    const err = new Error('لا يمكن ربط ملف خاص لا يخص هذا القطاع أو الصلاحية.');
    err.statusCode = 403;
    throw err;
  }
  return cleanId;
}

export function sendServerError(res, context, err) {
  console.error(`[${context}]`, err);
  return res.status(500).json({ success: false, error: 'حدث خطأ داخلي في الخادم.' });
}

export async function recordAudit(user, division, action, summary) {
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

export async function resolveUserProfile(decoded) {
  const userRef = db.collection('users').doc(decoded.uid);
  const sentinelRef = db.collection('_system').doc('bootstrap');
  const email = (decoded.email || '').toLowerCase();
  const isVerifiedBootstrap =
    decoded.email_verified === true &&
    email === BOOTSTRAP_ADMIN_EMAIL &&
    decoded.firebase?.sign_in_provider === 'google.com';

  return db.runTransaction(async (tx) => {
    const [userSnap, sentinelSnap] = await Promise.all([tx.get(userRef), tx.get(sentinelRef)]);
    if (userSnap.exists) {
      return { id: userSnap.id, ...userSnap.data() };
    }
    const now = new Date().toISOString();
    const isAdmin = isVerifiedBootstrap && !sentinelSnap.exists;
    const profile = {
      uid: decoded.uid,
      email,
      name: cleanStr(decoded.name || email.split('@')[0] || 'مستخدم', 120),
      team: isAdmin ? 'ADMIN' : 'PENDING',
      division: 'totos_corporate',
      status: isAdmin ? 'active' : 'pending',
      phone: '',
      permissions: isAdmin ? { ...TEAM_DEFAULTS.ADMIN } : {},
      updatedAt: now,
    };
    tx.set(userRef, profile);
    if (isAdmin) {
      tx.set(sentinelRef, {
        adminUid: decoded.uid,
        adminEmail: email,
        initializedAt: now,
      });
    }
    return { id: decoded.uid, ...profile };
  });
}

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ success: false, error: 'يجب تسجيل الدخول أولاً.' });
  }
  let decoded;
  try {
    decoded = await authAdmin.verifyIdToken(token);
  } catch (err) {
    console.warn('[requireAuth] verifyIdToken failed:', err?.code || err?.message);
    return res.status(401).json({ success: false, error: 'جلسة الدخول غير صالحة أو منتهية.' });
  }
  if (decoded.firebase?.sign_in_provider !== 'google.com' || decoded.email_verified !== true) {
    return res.status(403).json({ success: false, error: 'يجب استخدام حساب Google موثّق.' });
  }
  let profile;
  try {
    profile = await resolveUserProfile(decoded);
  } catch (err) {
    console.error('[requireAuth] resolveUserProfile failed:', err?.code || err?.message);
    return res.status(500).json({ success: false, error: 'حدث خطأ مؤقت أثناء تحميل ملف المستخدم.' });
  }
  if (profile.status === 'suspended') {
    return res.status(403).json({ success: false, error: 'هذا الحساب موقوف حالياً.' });
  }
  if (profile.status !== 'active') {
    return res.status(403).json({
      success: false,
      error: 'حسابك بانتظار موافقة الإدارة وتفعيل الصلاحيات.',
    });
  }
  req.user = profile;
  next();
}
