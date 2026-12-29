import express from 'express';
import { OAuth2Client } from 'google-auth-library';
import {
  ORDER_STATUSES,
  SAFET_STATUSES,
  VALID_DIVISIONS,
  clampNum,
  cleanStr,
  createRateLimiter,
  db,
  isValidDocId,
  isValidHttpsUrl,
  isValidIsoDate,
  recordAudit,
  requireAuth,
  requirePerm,
  sendServerError,
  validPaymentMethod,
} from '../context.js';
import { getCairoParts, ingestEmailPayload, runGmailOAuthSync } from '../services/gmailParser.js';
import { ALLOWED_FUEL_KEYS, VALID_SCOOTER_STATUSES } from './scooter.js';
import {
  callTelegramApi,
  constantTimeEquals,
  handleTelegramUpdate,
  isStrongSecret,
  isTelegramTokenConfigured,
  verifyTelegramSecret,
} from '../services/telegramBot.js';

const oidcClient = new OAuth2Client();
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const DATE_FIELDS = new Set([
  'date',
  'shipBy',
  'hireDate',
  'probationEnd',
  'handoverDate',
  'startDate',
  'endDate',
  'checkIn',
  'checkOut',
  'dueDate',
  'paidDate',
  'lastOilDate',
  'licenseExpiry',
  'insuranceExpiry',
  'driverLicenseExpiry',
  'issueDate',
  'expiryDate',
]);

const NON_NEGATIVE_FIELDS = new Set([
  'qty', 'purchasedQty', 'stock', 'reorderLevel',
  'cashReceived', 'addedAmount', 'carryover', 'totalSpent', 'remainingBalance',
  'itemCost', 'sellingPrice', 'returnsCount',
  'baseSalary', 'fixedAllowances', 'allowances', 'bonuses', 'deductions', 'netSalary',
  'annualLeaveQuota', 'casualLeaveQuota', 'days',
  'currentOdometer', 'oilIntervalKm', 'lastOilOdometer', 'prevOdometer', 'odometer', 'distance',
  'meterCost', 'paidAmount', 'tip', 'pricePerLiter', 'liters', 'kmPerLiter', 'costPerKm',
  'partsCost', 'laborCost', 'totalCost', 'amount', 'unitPrice', 'minQty',
  'defaultOilIntervalKm', 'licenseAlertDays',
  'areaSqm', 'rooms', 'expectedRent', 'monthlyRent', 'depositAmount', 'annualIncreasePct', 'paymentDay',
  'amountDue', 'amountPaid', 'balance',
  'capacity', 'nightlyRate', 'guestsCount', 'nights', 'totalAmount', 'remainingAmount',
]);

const STRING_ARRAY_FIELDS = new Set([
  'ordersScanned',
  'stations',
  'maintenanceCategories',
  'expenseCategories',
]);

const MIGRATION_ALLOWED_FIELDS = {
  amazon_orders: new Set(['orderId', 'asin', 'productName', 'qty', 'purchasedQty', 'shipBy', 'status', 'opsNotes', 'preferredStore', 'imageUrl', 'createdAt', 'updatedAt']),
  amazon_custody: new Set(['custodyCode', 'officerName', 'cashReceived', 'addedAmount', 'carryover', 'totalSpent', 'remainingBalance', 'paymentMethod', 'notes', 'status', 'proofFileId', 'expenses', 'createdAt', 'closedAt']),
  amazon_warehouse: new Set(['sku', 'nameAr', 'nameEn', 'barcode', 'asin', 'shelf', 'stock', 'reorderLevel', 'status', 'updatedAt']),
  amazon_mgmt2027: new Set(['tab', 'orderId', 'claimId', 'title', 'date', 'status', 'priority', 'assignedTo', 'note', 'refundReason', 'otp', 'confirmed', 'itemCost', 'sellingPrice', 'ordersScanned', 'returnsCount', 'updatedAt']),
  hr_employees: new Set(['empCode', 'fullName', 'email', 'phone', 'division', 'jobTitle', 'hireDate', 'probationEnd', 'status', 'baseSalary', 'fixedAllowances', 'payMethod', 'annualLeaveQuota', 'casualLeaveQuota', 'idDocFileId', 'updatedAt']),
  hr_leaves: new Set(['ownerUid', 'empName', 'leaveType', 'startDate', 'endDate', 'days', 'reason', 'status', 'reviewedBy', 'createdAt', 'updatedAt']),
  hr_payroll: new Set(['month', 'empCode', 'empName', 'entryType', 'baseSalary', 'allowances', 'bonuses', 'deductions', 'netSalary', 'status', 'createdAt']),
  hr_assets: new Set(['empCode', 'empName', 'assetType', 'description', 'handoverDate', 'status', 'updatedAt']),
  scooter_fleet: new Set(['code', 'plateNumber', 'model', 'year', 'color', 'driverName', 'status', 'currentOdometer', 'oilIntervalKm', 'lastOilOdometer', 'lastOilDate', 'fuelType', 'licenseNumber', 'licenseExpiry', 'insuranceExpiry', 'driverLicenseNo', 'driverLicenseExpiry', 'licenseFileId', 'insuranceFileId', 'driverLicenseFileId', 'notes', 'updatedAt']),
  scooter_fuel: new Set(['scooterCode', 'date', 'driverName', 'station', 'fuelType', 'prevOdometer', 'odometer', 'distance', 'meterCost', 'paidAmount', 'tip', 'pricePerLiter', 'liters', 'kmPerLiter', 'costPerKm', 'paymentMethod', 'receiptFileId', 'notes', 'createdBy', 'createdAt']),
  scooter_maintenance: new Set(['scooterCode', 'date', 'category', 'isOilChange', 'description', 'workshop', 'odometer', 'partsCost', 'laborCost', 'totalCost', 'paymentMethod', 'receiptFileId', 'notes', 'createdBy', 'createdAt']),
  scooter_expenses: new Set(['scooterCode', 'date', 'category', 'description', 'amount', 'paymentMethod', 'receiptFileId', 'createdBy', 'createdAt']),
  scooter_parts: new Set(['partCode', 'name', 'category', 'compatibleModel', 'unitPrice', 'qty', 'minQty', 'supplier', 'notes', 'updatedAt']),
  scooter_settings: new Set(['fuelPrices', 'defaultOilIntervalKm', 'licenseAlertDays', 'stations', 'maintenanceCategories', 'expenseCategories', 'updatedBy', 'updatedAt']),
  property_units: new Set(['unitCode', 'name', 'propertyType', 'address', 'areaSqm', 'floor', 'rooms', 'status', 'expectedRent', 'ownerName', 'notes', 'updatedAt']),
  property_contracts: new Set(['unitCode', 'tenantName', 'tenantPhone', 'tenantNationalId', 'startDate', 'endDate', 'monthlyRent', 'depositAmount', 'annualIncreasePct', 'paymentDay', 'paymentMethod', 'status', 'contractFileId', 'tenantIdFileId', 'notes', 'createdBy', 'createdAt', 'updatedAt']),
  property_rents: new Set(['unitCode', 'contractId', 'tenantName', 'month', 'dueDate', 'paidDate', 'amountDue', 'amountPaid', 'balance', 'paymentMethod', 'status', 'receiptFileId', 'notes', 'createdBy', 'createdAt', 'updatedAt']),
  lodge_units: new Set(['unitCode', 'name', 'unitType', 'capacity', 'nightlyRate', 'readinessStatus', 'notes', 'updatedAt']),
  lodge_bookings: new Set(['unitCode', 'guestName', 'guestPhone', 'guestsCount', 'source', 'checkIn', 'checkOut', 'nights', 'nightlyRate', 'totalAmount', 'paidAmount', 'remainingAmount', 'paymentMethod', 'status', 'guestIdFileId', 'receiptFileId', 'notes', 'checkedInAt', 'checkedOutAt', 'createdBy', 'createdAt', 'updatedAt']),
  lodge_expenses: new Set(['unitCode', 'date', 'category', 'description', 'amount', 'paymentMethod', 'receiptFileId', 'createdBy', 'createdAt']),
};

const VALID_MGMT_TABS = new Set(['safet', 'task_calendar', 'returns', 'deduction', 'pickup', 'products']);
const ALLOWED_FUEL_KEY_SET = new Set(ALLOWED_FUEL_KEYS);
const VALID_MIG_STATUS_BY_TAB = {
  safet: SAFET_STATUSES,
  pickup: ['Pending', 'Done', 'Day Off'],
  returns: ['Pending Confirmation', 'Confirmed', 'Delivered', 'Returned'],
  task_calendar: ['Pending', 'In Progress', 'Done', 'Cancelled'],
  deduction: ['Pending', 'Resolved', 'Disputed', 'Closed'],
  products: ['Active', 'Inactive', 'Out of Stock'],
};
const VALID_MIG_EMP_STATUSES = ['نشط', 'في إجازة', 'موقوف', 'منتهي الخدمة'];
const VALID_MIG_PROP_UNIT_STATUSES = ['شاغرة', 'مؤجرة', 'صيانة'];
const VALID_MIG_CONTRACT_STATUSES = ['ساري', 'منتهي', 'ملغي'];
const VALID_MIG_LODGE_READINESS = ['جاهزة', 'مشغولة', 'تحتاج تنظيف', 'صيانة'];
const VALID_MIG_LODGE_BOOKING_STATUSES = ['مؤكد', 'قيد الإقامة', 'تم المغادرة', 'ملغي'];
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeNested(val, depth = 0, keyName = '') {
  if (depth > 2) return null;
  if (/FileId$/i.test(keyName)) return '';
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return cleanStr(val, 400);
  if (typeof val === 'number') {
    return NON_NEGATIVE_FIELDS.has(keyName)
      ? clampNum(val, 0, 100000000, 0)
      : clampNum(val, -100000000, 100000000, 0);
  }
  if (typeof val === 'boolean') return val;
  if (Array.isArray(val)) {
    if (STRING_ARRAY_FIELDS.has(keyName)) {
      return val
        .slice(0, 200)
        .filter((item) => typeof item === 'string' || typeof item === 'number')
        .map((item) => cleanStr(item, 120))
        .filter(Boolean);
    }
    return val
      .slice(0, 200)
      .map((item) => sanitizeNested(item, depth + 1, ''))
      .filter((item) => item !== null);
  }
  if (typeof val === 'object') {
    const cleanObj = Object.create(null);
    let count = 0;
    for (const [k, v] of Object.entries(val)) {
      if (count >= 40) break;
      if (FORBIDDEN_KEYS.has(k) || !/^[A-Za-z0-9_\u0600-\u06FF\s-]{1,40}$/.test(k)) continue;
      if (/FileId$/i.test(k)) {
        cleanObj[k] = '';
        count += 1;
        continue;
      }
      const sanitized = sanitizeNested(v, depth + 1, k);
      if (sanitized !== null) {
        cleanObj[k] = sanitized;
        count += 1;
      }
    }
    return { ...cleanObj };
  }
  return null;
}

export function sanitizeMigrationDoc(collection, raw) {
  const allow = MIGRATION_ALLOWED_FIELDS[collection];
  if (!allow) throw new Error('المجموعة غير مسموح بنقلها.');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('صيغة السجل غير صالحة.');
  }
  const out = {};
  for (const [key, val] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(key) || !allow.has(key)) continue;
    if (/FileId$/i.test(key)) {
      out[key] = '';
      continue;
    }
    if (key === 'paymentMethod' || key === 'payMethod') {
      out[key] = validPaymentMethod(val, 'نقدي');
      continue;
    }
    if (key === 'imageUrl') {
      out[key] = typeof val === 'string' && isValidHttpsUrl(val) ? cleanStr(val, 400) : '';
      continue;
    }
    if (DATE_FIELDS.has(key)) {
      out[key] = typeof val === 'string' && isValidIsoDate(val) ? val : '';
      continue;
    }
    const cleanVal = sanitizeNested(val, 0, key);
    if (cleanVal !== null) out[key] = cleanVal;
  }
  if (collection === 'scooter_settings' && out.fuelPrices && typeof out.fuelPrices === 'object' && !Array.isArray(out.fuelPrices)) {
    const clampedPrices = {};
    for (const [k, v] of Object.entries(out.fuelPrices)) {
      if (ALLOWED_FUEL_KEY_SET.has(k)) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0 && n <= 500) {
          clampedPrices[k] = Number(n.toFixed(2));
        }
      }
    }
    out.fuelPrices = clampedPrices;
  }
  if (collection === 'amazon_custody' && Array.isArray(out.expenses)) {
    out.expenses = out.expenses.map((exp) => {
      if (!exp || typeof exp !== 'object' || Array.isArray(exp)) return exp;
      if (exp.date !== undefined) {
        return { ...exp, date: typeof exp.date === 'string' && isValidIsoDate(exp.date) ? exp.date : '' };
      }
      return exp;
    });
  }
  if (collection === 'amazon_orders' && (!out.status || !ORDER_STATUSES.includes(out.status))) {
    out.status = 'قيد المراجعة';
  }
  if (collection === 'amazon_mgmt2027') {
    if (!VALID_MGMT_TABS.has(out.tab)) throw new Error('تبويب Management 2027 غير صالح.');
    const allowedStatuses = VALID_MIG_STATUS_BY_TAB[out.tab];
    if (!out.status || !allowedStatuses.includes(out.status)) {
      out.status =
        out.tab === 'safet'
          ? 'Open'
          : out.tab === 'returns'
            ? 'Pending Confirmation'
            : out.tab === 'products'
              ? 'Active'
              : 'Pending';
    }
    if (out.tab === 'returns') {
      if (out.confirmed === true || out.status === 'Confirmed') {
        out.confirmed = true;
        out.status = 'Confirmed';
      } else {
        out.confirmed = false;
      }
    }
  }
  if (collection === 'hr_employees') {
    if (!out.status || !VALID_MIG_EMP_STATUSES.includes(out.status)) out.status = 'نشط';
    if (!out.division || !VALID_DIVISIONS.has(out.division)) out.division = 'totos_amazon_store';
  }
  if (collection === 'scooter_fleet' && (!out.status || !VALID_SCOOTER_STATUSES.includes(out.status))) {
    out.status = 'نشط';
  }
  if (collection === 'property_units' && (!out.status || !VALID_MIG_PROP_UNIT_STATUSES.includes(out.status))) {
    out.status = 'شاغرة';
  }
  if (collection === 'property_contracts' && (!out.status || !VALID_MIG_CONTRACT_STATUSES.includes(out.status))) {
    out.status = 'ساري';
  }
  if (collection === 'lodge_units' && (!out.readinessStatus || !VALID_MIG_LODGE_READINESS.includes(out.readinessStatus))) {
    out.readinessStatus = 'جاهزة';
  }
  if (collection === 'lodge_bookings' && (!out.status || !VALID_MIG_LODGE_BOOKING_STATUSES.includes(out.status))) {
    out.status = 'مؤكد';
  }
  return out;
}

async function verifySchedulerOidc(authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const expectedAud = cleanStr(process.env.SCHEDULER_EXPECTED_AUDIENCE || '', 200);
  const expectedSa = cleanStr(process.env.SCHEDULER_SA_EMAIL || '', 200).toLowerCase();
  if (!expectedAud || !expectedSa) return false;
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return false;
  try {
    const ticket = await oidcClient.verifyIdToken({ idToken, audience: expectedAud });
    const payload = ticket.getPayload();
    if (!payload) return false;
    const issOk = payload.iss === 'https://accounts.google.com' || payload.iss === 'accounts.google.com';
    const audOk = payload.aud === expectedAud;
    const expOk = typeof payload.exp === 'number' && payload.exp > Math.floor(Date.now() / 1000);
    const emailOk = String(payload.email || '').toLowerCase() === expectedSa && payload.email_verified === true;
    return Boolean(issOk && audOk && expOk && emailOk);
  } catch {
    return false;
  }
}

function parseValidatedUserIdList(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return { ok: true, value: '' };
  const tokens = s.split(',').map((x) => x.trim()).filter(Boolean);
  if (tokens.length > 10) return { ok: false, error: 'الحد الأقصى 10 معرّفات لكل دور.' };
  for (const t of tokens) {
    if (!/^\d{4,20}$/.test(t)) {
      return { ok: false, error: `معرّف مستخدم تليجرام غير صالح: ${cleanStr(t, 40)}` };
    }
  }
  return { ok: true, value: tokens.join(',') };
}

function requireMigrationSecret(req, res, next) {
  const header = String(req.headers['x-totos-sync-secret'] || '').trim();
  const envSecret = String(process.env.MIGRATION_SECRET || '').trim();
  if (!isStrongSecret(envSecret) || !constantTimeEquals(header, envSecret)) {
    return res.status(401).json({ success: false, error: 'طلب النقل غير مصرح به.' });
  }
  req.user = { uid: 'system-migration', email: 'system@totos.local', name: 'Legacy Migration' };
  return next();
}

function requireIngestSecret(req, res, next) {
  const header = String(req.headers['x-totos-sync-secret'] || '').trim();
  const envSecret = String(process.env.INTEGRATION_SYNC_SECRET || '').trim();
  if (!isStrongSecret(envSecret) || !constantTimeEquals(header, envSecret)) {
    return res.status(401).json({ success: false, error: 'طلب الاستيراد غير مصرح به.' });
  }
  req.user = { uid: 'system-ingest', email: 'system@totos.local', name: 'Gmail Ingest' };
  return next();
}

// Cloud Scheduler endpoint accepts verified OIDC identity ONLY (not shared ingest secret).
async function requireSchedulerOidcOnly(req, res, next) {
  const okOidc = await verifySchedulerOidc(req.headers.authorization || '');
  if (okOidc) {
    req.user = {
      uid: 'cloud-scheduler',
      email: process.env.SCHEDULER_SA_EMAIL || 'scheduler@totos.local',
      name: 'Cloud Scheduler',
    };
    return next();
  }
  return res.status(401).json({ success: false, error: 'طلب الجدولة غير مصرح به.' });
}

export function registerIntegrationRoutes(app) {
  const ipPreAuthLimiter = createRateLimiter({ windowMs: 60000, max: 300 });
  const syncLimiter = createRateLimiter({ windowMs: 60000, max: 60 });
  const webhookLimiter = createRateLimiter({ windowMs: 60000, max: 120 });
  const migrateJson = express.json({ limit: '1mb' });

  // ======================== ADMIN STATUS & CONFIG ========================
  app.get('/api/integrations/status', requireAuth, requirePerm('admin'), async (_req, res) => {
    try {
      const [gSnap, tSnap, mSnap] = await Promise.all([
        db.collection('integration_settings').doc('gmail').get(),
        db.collection('integration_settings').doc('telegram').get(),
        db.collection('integration_settings').doc('migration').get(),
      ]);
      const g = gSnap.exists ? gSnap.data() : {};
      const t = tSnap.exists ? tSnap.data() : {};
      const m = mSnap.exists ? mSnap.data() : {};
      const gmailOAuthReady = Boolean(
        process.env.GMAIL_OAUTH_CLIENT_ID &&
          process.env.GMAIL_OAUTH_CLIENT_SECRET &&
          process.env.GMAIL_OAUTH_REFRESH_TOKEN
      );
      const tgTokenReady = isTelegramTokenConfigured();
      res.json({
        success: true,
        gmail: {
          enabled: g.enabled !== false,
          targetEmail: cleanStr(g.targetEmail || 'totos.group.server@gmail.com', 160),
          defaultAssignee: cleanStr(g.defaultAssignee || 'Mohamed', 100),
          oauthConfigured: gmailOAuthReady,
          mode: gmailOAuthReady && g.enabled !== false ? 'active' : 'standby',
          lastSyncAt: g.lastSyncAt || '',
          lastStatus: g.lastStatus || 'standby',
          lastMessage: g.lastMessage || 'وضع التوازي الآمن',
          totalImported: g.totalImported || 0,
        },
        telegram: {
          enabled: t.enabled !== false,
          adminChatId: cleanStr(t.adminChatId || '', 220),
          opsChatId: cleanStr(t.opsChatId || '', 220),
          runnerChatId: cleanStr(t.runnerChatId || '', 220),
          allowedGroupId: cleanStr(t.allowedGroupId || '', 40),
          tokenConfigured: tgTokenReady,
          webhookSecretConfigured: isStrongSecret(process.env.TELEGRAM_WEBHOOK_SECRET),
          mode: tgTokenReady && t.enabled !== false ? 'active' : 'standby',
        },
        migration: {
          lastRunAt: m.lastRunAt || '',
          totalImported: m.totalImported || 0,
          counts: m.counts || {},
        },
      });
    } catch (err) {
      return sendServerError(res, 'integrations_status', err);
    }
  });

  app.patch('/api/integrations/config', requireAuth, requirePerm('admin'), async (req, res) => {
    try {
      const b = req.body || {};
      const now = new Date().toISOString();
      let gPatch = null;
      let tPatch = null;

      if (b.gmail && typeof b.gmail === 'object') {
        gPatch = { updatedAt: now };
        if (b.gmail.enabled !== undefined) gPatch.enabled = Boolean(b.gmail.enabled);
        if (b.gmail.targetEmail !== undefined) {
          const targetEmail = cleanStr(b.gmail.targetEmail, 160);
          if (!EMAIL_RE.test(targetEmail)) {
            return res.status(400).json({ success: false, error: 'صيغة بريد المزامنة غير صالحة.' });
          }
          gPatch.targetEmail = targetEmail.toLowerCase();
        }
        if (b.gmail.defaultAssignee !== undefined) {
          gPatch.defaultAssignee = cleanStr(b.gmail.defaultAssignee || 'Mohamed', 100);
        }
      }
      if (b.telegram && typeof b.telegram === 'object') {
        tPatch = { updatedAt: now };
        if (b.telegram.enabled !== undefined) tPatch.enabled = Boolean(b.telegram.enabled);
        for (const field of ['adminChatId', 'opsChatId', 'runnerChatId']) {
          if (b.telegram[field] !== undefined) {
            const parsed = parseValidatedUserIdList(b.telegram[field]);
            if (!parsed.ok) return res.status(400).json({ success: false, error: parsed.error });
            tPatch[field] = parsed.value;
          }
        }
        if (b.telegram.allowedGroupId !== undefined) {
          const groupRaw = cleanStr(b.telegram.allowedGroupId, 40);
          if (groupRaw && !/^-100\d{5,20}$/.test(groupRaw)) {
            return res.status(400).json({ success: false, error: 'صيغة معرّف المجموعة غير صالحة (يجب أن يبدأ بـ -100).' });
          }
          tPatch.allowedGroupId = groupRaw;
        }
      }

      if (gPatch || tPatch) {
        const batch = db.batch();
        if (gPatch) batch.set(db.collection('integration_settings').doc('gmail'), gPatch, { merge: true });
        if (tPatch) batch.set(db.collection('integration_settings').doc('telegram'), tPatch, { merge: true });
        await batch.commit();
      }
      await recordAudit(req.user, 'totos_corporate', 'integrations_config_update', 'تحديث إعدادات التكامل والمزامنة');
      res.json({ success: true });
    } catch (err) {
      return sendServerError(res, 'integrations_config_patch', err);
    }
  });

  // ======================== GMAIL SYNC & INGEST ========================
  app.post('/api/integrations/gmail/sync', requireAuth, requirePerm('admin'), syncLimiter, async (req, res) => {
    try {
      const b = req.body || {};
      if (b.sampleEmail && typeof b.sampleEmail === 'object') {
        const rawFrom = String(b.sampleEmail.from ?? '');
        const rawAuthResults = String(b.sampleEmail.authResults ?? '');
        if (rawFrom.length > 320 || rawAuthResults.length > 4096) {
          return res.status(400).json({
            success: false,
            error: 'تجاوزت ترويسة المرسل أو Authentication-Results الحد الأقصى المسموح.',
          });
        }
        const result = await ingestEmailPayload(
          {
            messageId: cleanStr(b.sampleEmail.messageId, 160),
            from: cleanStr(rawFrom, 320),
            authResults: cleanStr(rawAuthResults, 4096),
            subject: cleanStr(b.sampleEmail.subject, 300),
            body: cleanStr(b.sampleEmail.body, 8000),
            dateIso: cleanStr(b.sampleEmail.dateIso, 60),
          },
          req.user,
          { dryRun: Boolean(b.dryRun), trustedSource: 'admin_manual' }
        );
        return res.json({ success: true, ...result });
      }
      const job = ['all', 'orders', 'mgmt2027', 'pickup_otp'].includes(b.job) ? b.job : 'all';
      const out = await runGmailOAuthSync({ job, actor: req.user });
      return res.json(out);
    } catch (err) {
      return sendServerError(res, 'gmail_manual_sync', err);
    }
  });

  app.post('/api/integrations/gmail/scheduled-sync', ipPreAuthLimiter, requireSchedulerOidcOnly, syncLimiter, async (req, res) => {
    try {
      const job = ['all', 'orders', 'mgmt2027', 'pickup_otp'].includes(req.body?.job) ? req.body.job : 'all';
      const cairo = getCairoParts();
      if (job !== 'pickup_otp' && cairo.hour >= 2 && cairo.hour < 8 && cairo.minute > 15) {
        return res.json({ success: true, skipped: true, reason: 'quiet_hours' });
      }
      const out = await runGmailOAuthSync({ job, actor: req.user });
      return res.json(out);
    } catch (err) {
      return sendServerError(res, 'gmail_scheduled_sync', err);
    }
  });

  app.post('/api/integrations/gmail/ingest', ipPreAuthLimiter, requireIngestSecret, syncLimiter, async (req, res) => {
    try {
      const rawEmails = Array.isArray(req.body?.emails) ? req.body.emails.slice(0, 50) : [];
      if (!rawEmails.length) {
        return res.status(400).json({ success: false, error: 'لا توجد رسائل للاستيراد.' });
      }
      const results = { imported: 0, duplicate: 0, ignored: 0, skipped: 0, rejected: 0 };
      for (const em of rawEmails) {
        if (!em || typeof em !== 'object' || Array.isArray(em)) {
          results.rejected += 1;
          continue;
        }
        const rawFrom = String(em.from ?? '');
        const rawAuthResults = String(em.authResults ?? '');
        if (rawFrom.length > 320 || rawAuthResults.length > 4096) {
          results.rejected += 1;
          continue;
        }
        const safeEmail = {
          messageId: cleanStr(em.messageId, 160),
          from: cleanStr(rawFrom, 320),
          authResults: cleanStr(rawAuthResults, 4096),
          subject: cleanStr(em.subject, 300),
          body: cleanStr(em.body, 8000),
          dateIso: cleanStr(em.dateIso, 60),
        };
        const out = await ingestEmailPayload(safeEmail, req.user, {
          dryRun: Boolean(req.body?.dryRun),
          trustedSource: 'verified_ingest',
        });
        if (String(out.status).startsWith('rejected')) results.rejected += 1;
        else if (results[out.status] !== undefined) results[out.status] += 1;
      }
      return res.json({ success: true, processed: rawEmails.length, results });
    } catch (err) {
      return sendServerError(res, 'gmail_ingest', err);
    }
  });

  // ======================== TELEGRAM WEBHOOK & TEST ========================
  app.post('/api/integrations/telegram/webhook', ipPreAuthLimiter, (req, res, next) => {
    if (!verifyTelegramSecret(req.headers['x-telegram-bot-api-secret-token'])) {
      return res.status(403).json({ ok: false, error: 'forbidden' });
    }
    return next();
  }, webhookLimiter, async (req, res) => {
    try {
      const result = await handleTelegramUpdate(req.body);
      return res.json(result);
    } catch (err) {
      console.error('[telegram_webhook]', err?.message);
      return res.status(200).json({ ok: true });
    }
  });

  app.post('/api/integrations/telegram/test', requireAuth, requirePerm('admin'), async (_req, res) => {
    try {
      const tSnap = await db.collection('integration_settings').doc('telegram').get();
      const cfg = tSnap.exists ? tSnap.data() : {};
      if (!isTelegramTokenConfigured()) {
        return res.json({
          success: true,
          standby: true,
          message: 'بوت تليجرام جاهز في وضع التوازي الآمن بانتظار إضافة رمز البوت الجديد (لعدم المساس بالبوت القديم).',
        });
      }
      const firstAdminId = String(cfg.adminChatId || '').split(',').map((s) => s.trim()).find((s) => /^\d{4,20}$/.test(s));
      if (!firstAdminId) {
        return res.status(400).json({ success: false, error: 'يرجى حفظ معرّف مستخدم الإدارة أولاً.' });
      }
      const out = await callTelegramApi('sendMessage', {
        chat_id: firstAdminId,
        text: `✅ رسالة اختبار من منصة Totos Group (${new Date().toISOString().slice(0, 16).replace('T', ' ')})`,
      });
      return res.json({ success: Boolean(out.ok), standby: Boolean(out.standby), result: out });
    } catch (err) {
      return sendServerError(res, 'telegram_test', err);
    }
  });

  // ======================== SAFE LEGACY MIGRATION ========================
  app.post('/api/integrations/migrate', ipPreAuthLimiter, requireMigrationSecret, syncLimiter, migrateJson, async (req, res) => {
    try {
      const collection = cleanStr(req.body?.collection, 40);
      const records = Array.isArray(req.body?.records) ? req.body.records : [];
      const dryRun = Boolean(req.body?.dryRun);
      if (!MIGRATION_ALLOWED_FIELDS[collection]) {
        return res.status(400).json({ success: false, error: 'المجموعة غير مسموح بنقلها.' });
      }
      if (records.length === 0 || records.length > 100) {
        return res.status(400).json({ success: false, error: 'حجم الدفعة يجب أن يكون بين 1 و100 سجل.' });
      }
      let prepared;
      try {
        prepared = records.map((entry) => {
          const docId = cleanStr(entry?.id, 128);
          if (!isValidDocId(docId)) {
            const e = new Error(`معرّف غير صالح: ${docId}`);
            e.statusCode = 400;
            throw e;
          }
          return { id: docId, data: sanitizeMigrationDoc(collection, entry?.data) };
        });
      } catch (valErr) {
        return res.status(400).json({ success: false, error: valErr.message });
      }
      if (dryRun) {
        return res.json({ success: true, dryRun: true, collection, count: prepared.length });
      }
      const batch = db.batch();
      for (const item of prepared) {
        batch.set(db.collection(collection).doc(item.id), item.data, { merge: true });
      }
      await batch.commit();

      const migRef = db.collection('integration_settings').doc('migration');
      const now = new Date().toISOString();
      const totalImported = await db.runTransaction(async (tx) => {
        const snap = await tx.get(migRef);
        const prev = snap.exists ? snap.data() : {};
        const counts = { ...(prev.counts || {}) };
        counts[collection] = req.body?.resetCounter
          ? prepared.length
          : (Number(counts[collection]) || 0) + prepared.length;
        const total = Object.values(counts).reduce((a, b) => a + (Number(b) || 0), 0);
        tx.set(migRef, { lastRunAt: now, totalImported: total, counts, updatedAt: now }, { merge: true });
        return total;
      });

      await recordAudit(req.user, 'totos_corporate', 'migration_batch', `نقل ${prepared.length} سجل إلى ${collection}`);
      return res.json({ success: true, collection, imported: prepared.length, totalImported });
    } catch (err) {
      return sendServerError(res, 'integrations_migrate', err);
    }
  });
}
