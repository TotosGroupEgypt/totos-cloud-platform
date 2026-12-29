#!/usr/bin/env node
/**
 * Safe read-only migration from all 7 legacy Totos *_Clean Google Sheets into Firestore via Cloud Run.
 * NEVER writes to or modifies legacy Google Sheets.
 * Usage:
 *   node scripts/migrate-from-sheets.mjs --dry-run
 *   node scripts/migrate-from-sheets.mjs --apply
 *   node scripts/migrate-from-sheets.mjs --apply --all-products
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const PROJECT_ID = 'tuned-algebra-n3zd3';
const LIVE_URL = 'https://totos-group-erp.cloud.run';
const PAYMENT_METHODS = ['تحويل بنكي', 'انستا باي', 'فودافون كاش', 'نقدي'];

const SHEET_IDS = {
  amazon: '1N0W72bPjCxXC9aXSZMlnoaL8Phs-EI_Qf3eZP3dzrE0',
  mgmt2027: '1PWUB6IoeQsY8E6lbLXY1oyXsrn8ZTvUpubXUQo5rql4',
  warehouse: '16H772dQEv0ZVOKSpIONPoUMCA7tWD0o7l8K2wM5oWRM',
  hr: '1CTQiYVs8EPvoM6O7N5IvUrrIgEPpZ088JRJChcDWqhg',
  scooter: '1sQ3MTSwOXwDVL6Fy5wSzAk1G0T-IFilr1X_7324fO7U',
  property: '1wKinPzc8HGLBIv-Bx90gBn9MqtEzfgVx8Eq_knNkdRY',
  lodge: '1K4rtOeBWeQqMZrXWwQHw554cHXoUc3UYVLPWO_i_H8Q',
};

const isApply = process.argv.includes('--apply');
const allProducts = process.argv.includes('--all-products');

export function parseEgp(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '')
    .replace(/ج\.?م\.?|EGP|%|,/gi, '')
    .replace(/[^\d.-]/g, '')
    .trim();
  if (!cleaned || cleaned === '-' || cleaned === '.') return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function parseDateIso(val, fallback = '') {
  const s = String(val ?? '').trim();
  if (!s) return fallback;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const candidate = s.slice(0, 10);
    const d = new Date(`${candidate}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === candidate) return candidate;
  }
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmy) {
    const candidate = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    const d = new Date(`${candidate}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === candidate) return candidate;
  }
  return fallback;
}

export function normalizePaymentMethod(val) {
  const s = String(val ?? '').trim();
  if (PAYMENT_METHODS.includes(s)) return s;
  if (/insta/i.test(s)) return 'انستا باي';
  if (/vodafone|محفظ|فودافون/i.test(s)) return 'فودافون كاش';
  if (/bank|تحويل/i.test(s)) return 'تحويل بنكي';
  return 'نقدي';
}

function safeId(raw, prefix = 'mig') {
  const clean = String(raw ?? '')
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  if (clean && !/^__.*__$/.test(clean)) return clean;
  const hash = crypto.createHash('sha256').update(String(raw)).digest('hex').slice(0, 16);
  return `${prefix}_${hash}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const workbookCache = new Map();

function loadWorkbook(sheetId) {
  if (workbookCache.has(sheetId)) return workbookCache.get(sheetId);
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const out = execFileSync('gsheets', ['readonly', 'read-all', sheetId, '--json'], {
        encoding: 'utf8',
        maxBuffer: 40 * 1024 * 1024,
      });
      const map = {};
      const sections = out.split(/^---\s+(.+?)\s+---\s*$/m);
      for (let i = 1; i < sections.length; i += 2) {
        const title = sections[i].trim();
        const body = (sections[i + 1] || '').trim();
        if (!body || body === 'null') {
          map[title] = [];
          continue;
        }
        try {
          const parsed = JSON.parse(body);
          map[title] = Array.isArray(parsed) ? parsed : parsed?.values || [];
        } catch {
          map[title] = [];
        }
      }
      workbookCache.set(sheetId, map);
      return map;
    } catch (err) {
      const msg = String(err?.stderr || err?.message || '');
      if (attempt < 4 && /429|rate limit|quota/i.test(msg)) {
        execFileSync('sleep', [String(attempt * 15)]);
        continue;
      }
      throw err;
    }
  }
  return {};
}

function readSheet(sheetId, tab, _range = 'A1:AA') {
  const wb = loadWorkbook(sheetId);
  const rows = wb[tab] || [];
  return Array.isArray(rows)
    ? rows.slice(1).filter((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== ''))
    : [];
}

function buildPayload() {
  const now = new Date().toISOString();
  const buckets = {};
  const add = (col, id, data) => {
    if (!buckets[col]) buckets[col] = [];
    buckets[col].push({ id: safeId(id, col), data });
  };

  // 1) Amazon Store
  for (const r of readSheet(SHEET_IDS.amazon, '1_Orders_Intake', 'A1:L')) {
    const orderId = String(r[1] || '').trim();
    const asin = String(r[2] || '').trim().toUpperCase();
    if (!orderId || !asin) continue;
    add('amazon_orders', `${orderId}_${asin}`, {
      orderId,
      asin,
      productName: String(r[3] || asin).trim().slice(0, 240),
      qty: Math.max(1, Math.round(parseEgp(r[4]) || 1)),
      purchasedQty: Math.max(0, Math.round(parseEgp(r[11]))),
      shipBy: parseDateIso(r[7]),
      status: String(r[8] || 'قيد المراجعة').trim(),
      opsNotes: String(r[9] || '').trim().slice(0, 400),
      preferredStore: '',
      imageUrl: '',
      createdAt: parseDateIso(r[0]) ? `${parseDateIso(r[0])}T00:00:00.000Z` : now,
      updatedAt: now,
    });
  }

  const topUpsByCustody = new Map();
  for (const r of readSheet(SHEET_IDS.amazon, '6_Custody_TopUps', 'A1:G')) {
    const cid = String(r[1] || '').trim();
    if (!cid) continue;
    topUpsByCustody.set(cid, { method: normalizePaymentMethod(r[3]), amount: parseEgp(r[2]), notes: String(r[6] || '').trim() });
  }
  const purchasesByCustody = new Map();
  for (const r of readSheet(SHEET_IDS.amazon, '3_Purchases_Archive', 'A1:I')) {
    const cid = String(r[1] || '').trim();
    if (!cid) continue;
    if (!purchasesByCustody.has(cid)) purchasesByCustody.set(cid, []);
    purchasesByCustody.get(cid).push({
      date: parseDateIso(r[0]),
      asin: String(r[2] || '').trim(),
      desc: String(r[3] || '').trim().slice(0, 180),
      qty: Math.max(1, Math.round(parseEgp(r[4]) || 1)),
      amount: parseEgp(r[6]),
      by: String(r[8] || 'فريق المشتريات').trim().replace(/مندوب/g, 'مسئول'),
    });
  }
  for (const r of readSheet(SHEET_IDS.amazon, '4_Custody_Ledger', 'A1:I')) {
    const code = String(r[0] || '').trim();
    if (!code) continue;
    const topUp = topUpsByCustody.get(code) || {};
    const cashReceived = parseEgp(r[3]);
    const totalSpent = parseEgp(r[4]) + parseEgp(r[5]);
    add('amazon_custody', code, {
      custodyCode: code,
      officerName: String(r[2] || 'فريق المشتريات').trim().replace(/مندوب/g, 'مسئول'),
      cashReceived,
      addedAmount: topUp.amount || cashReceived,
      carryover: 0,
      totalSpent,
      remainingBalance: Math.max(0, parseEgp(r[6]) || cashReceived - totalSpent),
      paymentMethod: topUp.method || 'نقدي',
      notes: String(r[8] || topUp.notes || '').trim().slice(0, 300),
      status: String(r[7] || 'مفتوحة / جارية').trim(),
      proofFileId: '',
      expenses: (purchasesByCustody.get(code) || []).slice(0, 200),
      createdAt: parseDateIso(r[1]) ? `${parseDateIso(r[1])}T00:00:00.000Z` : now,
    });
  }

  // 2) Warehouse (join barcode map onto master products)
  const barcodeBySku = new Map();
  for (const r of readSheet(SHEET_IDS.warehouse, '2_Barcodes_Map', 'A1:G')) {
    const sku = String(r[1] || '').trim().toUpperCase();
    const barcode = String(r[0] || '').trim();
    if (sku && barcode && !barcodeBySku.has(sku)) barcodeBySku.set(sku, barcode);
  }
  for (const r of readSheet(SHEET_IDS.warehouse, '1_Master_Products', 'A1:J')) {
    const sku = String(r[0] || '').trim().toUpperCase();
    if (!sku) continue;
    const stock = Math.max(0, Math.round(parseEgp(r[4])));
    const reorderLevel = Math.max(0, Math.round(parseEgp(r[5]) || 1));
    add('amazon_warehouse', sku, {
      sku,
      nameAr: String(r[1] || sku).trim().slice(0, 200),
      nameEn: String(r[2] || '').trim().slice(0, 200),
      barcode: barcodeBySku.get(sku) || '',
      asin: /^B[0-9A-Z]{9}$/i.test(sku) ? sku : '',
      shelf: String(r[6] || 'A1').trim().slice(0, 30),
      stock,
      reorderLevel,
      status: stock <= 0 ? 'نافد' : stock <= reorderLevel ? 'منخفض' : 'متوفر',
      updatedAt: now,
    });
  }

  // 3) Management 2027
  for (const r of readSheet(SHEET_IDS.mgmt2027, '🗓️ Task Calendar', 'A1:K')) {
    const title = String(r[0] || '').trim();
    const refId = String(r[1] || '').trim();
    if (!title && !refId) continue;
    add('amazon_mgmt2027', `task_${refId || title}_${parseDateIso(r[3])}`, {
      tab: 'task_calendar',
      title: title.slice(0, 240),
      orderId: refId.slice(0, 40),
      date: parseDateIso(r[3]),
      status: String(r[4] || 'Pending').trim(),
      assignedTo: String(r[6] || 'Mohamed').trim().slice(0, 100),
      note: String(r[7] || '').trim().slice(0, 500),
      priority: String(r[8] || 'Medium').trim(),
      updatedAt: now,
    });
  }
  for (const r of readSheet(SHEET_IDS.mgmt2027, '🚚 PickUp', 'A1:J')) {
    const date = parseDateIso(r[0]);
    if (!date) continue;
    add('amazon_mgmt2027', `pickup_${date}`, {
      tab: 'pickup',
      date,
      otp: String(r[4] || '').trim().slice(0, 20),
      returnsCount: Math.max(0, Math.round(parseEgp(r[5]))),
      status: String(r[6] || 'Pending').trim(),
      note: String(r[7] || '').trim().slice(0, 500),
      ordersScanned: [],
      updatedAt: now,
    });
  }
  for (const r of readSheet(SHEET_IDS.mgmt2027, '↩️ Returns Manger', 'A1:M')) {
    const orderId = String(r[2] || '').trim();
    const tracking = String(r[3] || '').trim();
    if (!orderId && !tracking) continue;
    const rawStatus = String(r[5] || 'Pending Confirmation').trim();
    const confirmed = String(r[0] || '').toUpperCase() === 'TRUE' || rawStatus === 'Confirmed';
    add('amazon_mgmt2027', `ret_${tracking || orderId}`, {
      tab: 'returns',
      orderId: orderId.slice(0, 40),
      title: String(r[7] || tracking || orderId).trim().slice(0, 240),
      date: parseDateIso(r[1]),
      otp: String(r[4] || '').trim().slice(0, 20),
      confirmed,
      status: confirmed ? 'Confirmed' : rawStatus || 'Pending Confirmation',
      refundReason: String(r[8] || '').trim().slice(0, 120),
      note: tracking ? `تتبع: ${tracking}` : '',
      updatedAt: now,
    });
  }
  for (const r of readSheet(SHEET_IDS.mgmt2027, '🛡️ Safe-T', 'A1:I')) {
    const orderId = String(r[0] || '').trim();
    const claimId = String(r[4] || '').trim();
    if (!orderId && !claimId) continue;
    add('amazon_mgmt2027', `safet_${claimId || orderId}`, {
      tab: 'safet',
      orderId: orderId.slice(0, 40),
      claimId: claimId.slice(0, 40),
      status: String(r[1] || 'Open').trim(),
      date: parseDateIso(r[2]),
      title: String(r[6] || `Safe-T ${orderId}`).trim().slice(0, 240),
      note: String(r[6] || '').trim().slice(0, 500),
      assignedTo: 'Mohamed',
      updatedAt: now,
    });
  }
  for (const r of readSheet(SHEET_IDS.mgmt2027, '➖ Deduction', 'A1:R')) {
    const orderId = String(r[2] || '').trim();
    if (!orderId) continue;
    const asin = String(r[6] || '').trim();
    add('amazon_mgmt2027', `ded_${orderId}_${asin || parseDateIso(r[0])}`, {
      tab: 'deduction',
      orderId: orderId.slice(0, 40),
      date: parseDateIso(r[0]),
      title: String(r[5] || `Deduction ${orderId}`).trim().slice(0, 240),
      itemCost: parseEgp(r[4]),
      refundReason: String(r[12] || 'Refund').trim().slice(0, 120),
      status: String(r[14] || 'Pending').trim().slice(0, 40),
      note: `${asin ? `ASIN: ${asin} ` : ''}${String(r[15] || '').trim()}`.trim().slice(0, 500),
      updatedAt: now,
    });
  }
  const prodRows = readSheet(SHEET_IDS.mgmt2027, '📦 Products', 'A1:T');
  const validProds = prodRows
    .filter((r) => String(r[0] || '').trim() && (parseEgp(r[4]) > 0 || parseEgp(r[8]) > 0))
    .sort((a, b) => parseEgp(b[15]) - parseEgp(a[15]));
  const selectedProds = allProducts ? validProds : validProds.slice(0, 100);
  for (const r of selectedProds) {
    const asin = String(r[0] || '').trim().toUpperCase();
    add('amazon_mgmt2027', `prod_${asin}`, {
      tab: 'products',
      orderId: asin,
      title: String(r[2] || asin).trim().slice(0, 240),
      itemCost: parseEgp(r[4]),
      sellingPrice: parseEgp(r[8]),
      status: String(r[16] || 'Active').trim().slice(0, 40),
      note: `QTY: ${Math.max(0, Math.round(parseEgp(r[15])))} | ${String(r[3] || '').trim()}`.slice(0, 500),
      updatedAt: now,
    });
  }

  // 4) Scooter
  for (const r of readSheet(SHEET_IDS.scooter, '1_Scooters_Fleet', 'A1:W')) {
    const code = String(r[0] || '').trim().toUpperCase();
    if (!code) continue;
    add('scooter_fleet', code, {
      code,
      plateNumber: String(r[2] || '').trim(),
      model: `${String(r[3] || '').trim()} ${String(r[4] || '').trim()}`.trim() || String(r[1] || code),
      year: String(r[5] || '').trim(),
      color: String(r[6] || '').trim(),
      driverName: String(r[11] || '').trim(),
      status: String(r[21] || 'نشط').trim(),
      currentOdometer: Math.max(0, parseEgp(r[7])),
      oilIntervalKm: Math.max(100, parseEgp(r[9]) || 800),
      lastOilOdometer: Math.max(0, parseEgp(r[10])),
      lastOilDate: '',
      fuelType: String(r[8] || 'بنزين 95').trim(),
      licenseNumber: '',
      licenseExpiry: parseDateIso(r[14]),
      insuranceExpiry: parseDateIso(r[15]),
      driverLicenseNo: '',
      driverLicenseExpiry: '',
      licenseFileId: '',
      insuranceFileId: '',
      driverLicenseFileId: '',
      notes: String(r[22] || '').trim().slice(0, 500),
      updatedAt: now,
    });
  }
  for (const r of readSheet(SHEET_IDS.scooter, '2_Fuel_Logs', 'A1:T')) {
    const code = String(r[0] || '').trim();
    const scooterCode = String(r[2] || '').trim().toUpperCase();
    if (!code || !scooterCode) continue;
    const prevOdo = parseEgp(r[4]);
    const odo = parseEgp(r[3]);
    const distance = Math.max(0, parseEgp(r[5]) || Math.max(0, odo - prevOdo));
    const meterCost = Math.max(0, parseEgp(r[7]));
    const paidAmount = Math.max(meterCost, parseEgp(r[8]));
    const tip = Math.max(0, parseEgp(r[9]) || paidAmount - meterCost);
    const pricePerLiter = Math.max(1, parseEgp(r[10]) || 26.5);
    const liters = parseEgp(r[11]) || Number((meterCost / pricePerLiter).toFixed(2));
    const kmPerLiter = parseEgp(r[14]) || (liters > 0 && distance > 0 ? Number((distance / liters).toFixed(2)) : 0);
    const costPerKm = parseEgp(r[13]) || (distance > 0 ? Number((paidAmount / distance).toFixed(2)) : 0);
    add('scooter_fuel', code, {
      scooterCode,
      date: parseDateIso(r[1]),
      driverName: String(r[19] || '').trim(),
      station: `${String(r[15] || '').trim()} ${String(r[16] || '').trim()}`.trim(),
      fuelType: String(r[6] || 'بنزين 95').trim(),
      prevOdometer: prevOdo,
      odometer: odo,
      distance,
      meterCost,
      paidAmount,
      tip,
      pricePerLiter,
      liters,
      kmPerLiter,
      costPerKm,
      paymentMethod: 'نقدي',
      receiptFileId: '',
      notes: String(r[18] || '').trim().slice(0, 400),
      createdBy: String(r[19] || 'Migration').trim(),
      createdAt: now,
    });
  }
  for (const r of readSheet(SHEET_IDS.scooter, '3_Maintenance_Logs', 'A1:Q')) {
    const code = String(r[0] || '').trim();
    const scooterCode = String(r[2] || '').trim().toUpperCase();
    if (!code || !scooterCode) continue;
    const category = String(r[3] || 'صيانة دورية').trim();
    const partsCost = parseEgp(r[7]);
    const laborCost = parseEgp(r[8]);
    add('scooter_maintenance', code, {
      scooterCode,
      date: parseDateIso(r[1]),
      category,
      isOilChange: /زيت/i.test(category),
      description: `${String(r[4] || '').trim()} ${String(r[5] ? `(${r[5]})` : '')}`.trim().slice(0, 400),
      workshop: String(r[13] || '').trim().slice(0, 120),
      odometer: Math.max(0, parseEgp(r[6])),
      partsCost,
      laborCost,
      totalCost: parseEgp(r[9]) || partsCost + laborCost,
      paymentMethod: 'نقدي',
      receiptFileId: '',
      notes: String(r[15] || '').trim().slice(0, 400),
      createdBy: String(r[16] || 'Migration').trim(),
      createdAt: now,
    });
  }
  for (const r of readSheet(SHEET_IDS.scooter, '5_Spare_Parts_Catalog', 'A1:G')) {
    const partCode = String(r[0] || '').trim().toUpperCase();
    if (!partCode) continue;
    add('scooter_parts', partCode, {
      partCode,
      name: String(r[1] || partCode).trim().slice(0, 140),
      category: String(r[2] || 'عام').trim().slice(0, 60),
      compatibleModel: String(r[3] || '').trim().slice(0, 100),
      unitPrice: parseEgp(r[4]),
      qty: 0,
      minQty: 1,
      supplier: '',
      notes: String(r[6] || (r[5] ? `معدل التغيير: ${r[5]} كم` : '')).trim().slice(0, 300),
      updatedAt: now,
    });
  }
  const sRows = readSheet(SHEET_IDS.scooter, '6_Scooter_Settings', 'A1:D');
  const fuelPrices = { 'بنزين 92': 24.5, 'بنزين 95': 26.5 };
  let defaultOilIntervalKm = 800;
  for (const r of sRows) {
    const k = String(r[0] || '').trim();
    if (k === 'FUEL_PRICE_92' && parseEgp(r[1]) > 0) fuelPrices['بنزين 92'] = parseEgp(r[1]);
    if (k === 'FUEL_PRICE_95' && parseEgp(r[1]) > 0) fuelPrices['بنزين 95'] = parseEgp(r[1]);
    if (k === 'OIL_CHANGE_INTERVAL_KM' && parseEgp(r[1]) > 0) defaultOilIntervalKm = parseEgp(r[1]);
  }
  add('scooter_settings', 'default', {
    fuelPrices,
    defaultOilIntervalKm,
    licenseAlertDays: 30,
    stations: ['موبيل - الشاطبي', 'وطنية', 'توتال', 'أخرى'],
    maintenanceCategories: ['زيت محرك', 'إطارات', 'فرامل', 'قطع غيار', 'صيانة دورية', 'كهرباء'],
    expenseCategories: ['غسيل', 'جراج', 'أدوات سلامة', 'متنوع'],
    updatedBy: 'Migration',
    updatedAt: now,
  });

  // 5) HR, Property, Lodge (currently 0 rows in legacy sheets — full mappers ready)
  for (const r of readSheet(SHEET_IDS.hr, '1_Employees_Master', 'A1:AA')) {
    const empCode = String(r[0] || '').trim();
    if (!empCode) continue;
    add('hr_employees', empCode, {
      empCode,
      fullName: String(r[1] || empCode).trim().slice(0, 140),
      email: String(r[2] || '').trim().toLowerCase(),
      phone: String(r[6] || '').trim(),
      division: String(r[10] || 'totos_corporate').trim(),
      jobTitle: String(r[11] || '').trim(),
      status: 'نشط',
      idDocFileId: '',
      updatedAt: now,
    });
  }
  for (const r of readSheet(SHEET_IDS.property, '1_Units_Master', 'A1:J')) {
    const unitCode = String(r[0] || '').trim().toUpperCase();
    if (!unitCode) continue;
    add('property_units', unitCode, {
      unitCode,
      name: String(r[1] || unitCode).trim(),
      address: String(r[2] || '').trim(),
      propertyType: String(r[3] || 'شقة').trim(),
      areaSqm: parseEgp(r[4]),
      status: String(r[5] || 'شاغرة').trim(),
      expectedRent: parseEgp(r[6]),
      notes: String(r[8] || '').trim(),
      updatedAt: now,
    });
  }
  for (const r of readSheet(SHEET_IDS.lodge, '1_Lodge_Units', 'A1:H')) {
    const unitCode = String(r[0] || '').trim().toUpperCase();
    if (!unitCode) continue;
    add('lodge_units', unitCode, {
      unitCode,
      name: String(r[1] || unitCode).trim(),
      unitType: String(r[2] || 'غرفة').trim(),
      capacity: Math.max(1, Math.round(parseEgp(r[3]) || 2)),
      nightlyRate: parseEgp(r[4]),
      readinessStatus: String(r[5] || 'جاهزة').trim(),
      notes: String(r[6] || '').trim(),
      updatedAt: now,
    });
  }

  return buckets;
}

async function main() {
  const buckets = buildPayload();
  const summary = Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, v.length]));
  const total = Object.values(summary).reduce((a, b) => a + b, 0);
  console.log(JSON.stringify({ mode: isApply ? 'apply' : 'dry-run', total, summary }, null, 2));

  if (!isApply) return;

  const secret = execFileSync(
    'gcloud',
    ['secrets', 'versions', 'access', 'latest', '--secret=totos-migration-secret', `--project=${PROJECT_ID}`, `--billing-project=${PROJECT_ID}`, '--quiet'],
    { encoding: 'utf8' }
  ).trim();
  if (!secret) throw new Error('Missing migration secret in Secret Manager.');

  for (const [collection, records] of Object.entries(buckets)) {
    if (!records.length) continue;
    for (let i = 0; i < records.length; i += 100) {
      const chunk = records.slice(i, i + 100);
      const res = await fetch(`${LIVE_URL}/api/integrations/migrate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Totos-Sync-Secret': secret,
        },
        body: JSON.stringify({
          collection,
          records: chunk,
          resetCounter: i === 0,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(`Failed migrating ${collection} [${i}]: ${json.error || res.status}`);
      }
      console.log(`Migrated ${collection}: +${chunk.length} (total so far: ${json.totalImported})`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('Migration error:', err.message);
    process.exit(1);
  });
}
