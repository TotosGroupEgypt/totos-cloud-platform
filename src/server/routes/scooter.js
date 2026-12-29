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

export const ALLOWED_FUEL_KEYS = ['بنزين 80', 'بنزين 92', 'بنزين 95'];
export const VALID_SCOOTER_STATUSES = ['نشط', 'في الصيانة', 'متوقف'];
const LICENSE_FIELD_KEYS = [
  'licenseNumber',
  'licenseExpiry',
  'insuranceExpiry',
  'driverLicenseNo',
  'driverLicenseExpiry',
  'licenseFileId',
  'insuranceFileId',
  'driverLicenseFileId',
];

export const DEFAULT_SCOOTER_SETTINGS = {
  fuelPrices: {
    'بنزين 80': 13.75,
    'بنزين 92': 15.25,
    'بنزين 95': 17.0,
  },
  defaultOilIntervalKm: 1000,
  licenseAlertDays: 30,
  stations: ['وطنية', 'توتال', 'شيل أوت', 'موبيل', 'مصر للبترول', 'أخرى'],
  maintenanceCategories: [
    'زيت محرك',
    'فرامل',
    'إطارات',
    'كهرباء',
    'سير وبكر',
    'موتور',
    'صيانة دورية',
    'أخرى',
  ],
  expenseCategories: [
    'غسيل',
    'مخالفات',
    'ركنة / جراج',
    'رسوم تجديد ترخيص',
    'تأمين',
    'إكسسوارات',
    'أخرى',
  ],
};

function sanitizeStringList(arr, fallback, maxItems = 50, maxLen = 60) {
  if (!Array.isArray(arr)) return fallback;
  const out = arr
    .map((x) => cleanStr(x, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
  return out.length ? out : fallback;
}

function mergeSettings(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const fuelPrices = { ...DEFAULT_SCOOTER_SETTINGS.fuelPrices };
  if (data.fuelPrices && typeof data.fuelPrices === 'object') {
    for (const k of ALLOWED_FUEL_KEYS) {
      const n = Number(data.fuelPrices[k]);
      if (Number.isFinite(n) && n > 0 && n <= 500) {
        fuelPrices[k] = Number(n.toFixed(2));
      }
    }
  }
  return {
    fuelPrices,
    defaultOilIntervalKm: clampInt(
      data.defaultOilIntervalKm,
      100,
      50000,
      DEFAULT_SCOOTER_SETTINGS.defaultOilIntervalKm
    ),
    licenseAlertDays: clampInt(
      data.licenseAlertDays,
      1,
      365,
      DEFAULT_SCOOTER_SETTINGS.licenseAlertDays
    ),
    stations: sanitizeStringList(data.stations, DEFAULT_SCOOTER_SETTINGS.stations),
    maintenanceCategories: sanitizeStringList(
      data.maintenanceCategories,
      DEFAULT_SCOOTER_SETTINGS.maintenanceCategories
    ),
    expenseCategories: sanitizeStringList(
      data.expenseCategories,
      DEFAULT_SCOOTER_SETTINGS.expenseCategories
    ),
  };
}

export function enrichScooter(scooter, rawSettings = {}, today = cairoTodayIso()) {
  const settings = mergeSettings(rawSettings);
  const currentOdometer = Math.max(0, toNum(scooter.currentOdometer, 0));
  const lastOilOdometer = Math.max(0, toNum(scooter.lastOilOdometer, 0));
  const oilIntervalKm = Math.max(100, toNum(scooter.oilIntervalKm, settings.defaultOilIntervalKm));
  const kmSinceOil = Math.max(0, currentOdometer - lastOilOdometer);
  const oilRemainingKm = oilIntervalKm - kmSinceOil;
  const oilStatus = oilRemainingKm <= 0 ? 'متأخر' : oilRemainingKm <= 200 ? 'قريب' : 'جيد';

  return {
    ...scooter,
    currentOdometer,
    lastOilOdometer,
    oilIntervalKm,
    kmSinceOil,
    oilRemainingKm,
    oilStatus,
    licenseDaysLeft: daysBetweenIso(scooter.licenseExpiry, today),
    insuranceDaysLeft: daysBetweenIso(scooter.insuranceExpiry, today),
    driverLicenseDaysLeft: daysBetweenIso(scooter.driverLicenseExpiry, today),
  };
}

function stripScooterLicenseFields(s) {
  const {
    licenseNumber: _ln,
    licenseExpiry: _le,
    insuranceExpiry: _ie,
    driverLicenseNo: _dln,
    driverLicenseExpiry: _dle,
    licenseFileId: _lf,
    insuranceFileId: _if,
    driverLicenseFileId: _dlf,
    licenseDaysLeft: _ld,
    insuranceDaysLeft: _id,
    driverLicenseDaysLeft: _dld,
    ...rest
  } = s;
  return rest;
}

export function computeFuelMetrics({
  prevOdometer,
  odometer,
  meterCost,
  paidAmount,
  pricePerLiter,
  fuelType,
  settings,
}) {
  const cleanOdo = Math.max(0, toNum(odometer, 0));
  const cleanPrev = Math.max(0, toNum(prevOdometer, 0));
  const distance = Math.max(0, cleanOdo - cleanPrev);
  const cleanMeter = Math.max(0, toNum(meterCost, 0));
  const cleanPaid = toNum(paidAmount, 0) > 0 ? toNum(paidAmount, 0) : cleanMeter;
  const tip = Math.max(0, Number((cleanPaid - cleanMeter).toFixed(2)));
  const merged = mergeSettings(settings);
  const unitPrice =
    toNum(pricePerLiter, 0) > 0
      ? toNum(pricePerLiter, 0)
      : toNum(merged.fuelPrices?.[fuelType], 15.25);
  const liters = unitPrice > 0 ? Number((cleanMeter / unitPrice).toFixed(2)) : 0;
  const kmPerLiter = distance > 0 && liters > 0 ? Number((distance / liters).toFixed(2)) : 0;
  const costPerKm = distance > 0 ? Number((cleanPaid / distance).toFixed(2)) : 0;

  return {
    prevOdometer: cleanPrev,
    odometer: cleanOdo,
    distance,
    meterCost: cleanMeter,
    paidAmount: cleanPaid,
    tip,
    pricePerLiter: unitPrice,
    liters,
    kmPerLiter,
    costPerKm,
  };
}

function buildAlerts(fleet, parts, settings, perms = { oil: true, license: true, part: true }) {
  const alerts = [];
  const alertDays = settings.licenseAlertDays;

  for (const s of fleet) {
    if (perms.oil) {
      if (s.oilStatus === 'متأخر') {
        alerts.push({
          type: 'oil',
          severity: 'danger',
          target: s.code,
          message: `السكوتر ${s.code} تجاوز موعد تغيير الزيت بمقدار ${Math.abs(s.oilRemainingKm)} كم.`,
        });
      } else if (s.oilStatus === 'قريب') {
        alerts.push({
          type: 'oil',
          severity: 'warning',
          target: s.code,
          message: `السكوتر ${s.code} اقترب من تغيير الزيت (متبقي ${s.oilRemainingKm} كم).`,
        });
      }
    }

    if (perms.license) {
      const docChecks = [
        ['رخصة السكوتر', s.licenseDaysLeft, s.licenseExpiry],
        ['التأمين', s.insuranceDaysLeft, s.insuranceExpiry],
        ['رخصة السائق', s.driverLicenseDaysLeft, s.driverLicenseExpiry],
      ];
      for (const [label, daysLeft, expDate] of docChecks) {
        if (daysLeft === null || !expDate) continue;
        if (daysLeft < 0) {
          alerts.push({
            type: 'license',
            severity: 'danger',
            target: s.code,
            message: `${label} للسكوتر ${s.code} منتهية منذ ${Math.abs(daysLeft)} يوم (${expDate}).`,
          });
        } else if (daysLeft <= alertDays) {
          alerts.push({
            type: 'license',
            severity: 'warning',
            target: s.code,
            message: `${label} للسكوتر ${s.code} تنتهي خلال ${daysLeft} يوم (${expDate}).`,
          });
        }
      }
    }
  }

  if (perms.part) {
    for (const p of parts) {
      const qty = toNum(p.qty, 0);
      const minQty = toNum(p.minQty, 0);
      if (qty <= minQty) {
        alerts.push({
          type: 'part',
          severity: qty <= 0 ? 'danger' : 'warning',
          target: p.partCode || p.id,
          message: `قطعة الغيار "${p.name}" ${qty <= 0 ? 'نافدة' : `منخفضة (${qty} متبقي / الحد ${minQty})`}.`,
        });
      }
    }
  }

  return alerts;
}

export function registerScooterRoutes(app) {
  app.get(
    '/api/scooter/overview',
    requireAuth,
    requirePerm(
      'div_scooter',
      'scooter_fleet',
      'scooter_fuel',
      'scooter_maintenance',
      'scooter_licenses',
      'scooter_settings'
    ),
    async (req, res) => {
      try {
        const today = cairoTodayIso();
        const canFleet = hasPerm(
          req.user,
          'scooter_fleet',
          'scooter_fuel',
          'scooter_maintenance',
          'scooter_licenses',
          'scooter_settings'
        );
        const canFuel = hasPerm(req.user, 'scooter_fuel');
        const canMaint = hasPerm(req.user, 'scooter_maintenance');
        const canLicenses = hasPerm(req.user, 'scooter_licenses');
        const canSettings = hasPerm(req.user, 'scooter_settings');
        const canMaintOrSettings = canMaint || canSettings;

        const [fleetSnap, fuelSnap, maintSnap, expSnap, partsSnap, settingsSnap] = await Promise.all([
          canFleet ? db.collection('scooter_fleet').limit(300).get() : Promise.resolve({ docs: [] }),
          canFuel ? db.collection('scooter_fuel').limit(300).get() : Promise.resolve({ docs: [] }),
          canMaintOrSettings
            ? db.collection('scooter_maintenance').limit(300).get()
            : Promise.resolve({ docs: [] }),
          canMaintOrSettings
            ? db.collection('scooter_expenses').limit(300).get()
            : Promise.resolve({ docs: [] }),
          canMaintOrSettings
            ? db.collection('scooter_parts').limit(300).get()
            : Promise.resolve({ docs: [] }),
          db.collection('scooter_settings').doc('default').get(),
        ]);

        const rawSettings = settingsSnap.exists ? settingsSnap.data() : {};
        const mergedSettings = mergeSettings(rawSettings);
        const settingsOut = canSettings
          ? {
              ...mergedSettings,
              ...(rawSettings.updatedBy ? { updatedBy: rawSettings.updatedBy } : {}),
              ...(rawSettings.updatedAt ? { updatedAt: rawSettings.updatedAt } : {}),
            }
          : mergedSettings;

        const fullFleet = fleetSnap.docs
          .map((d) => enrichScooter({ id: d.id, ...d.data() }, mergedSettings, today))
          .sort((a, b) => String(a.code || a.id).localeCompare(String(b.code || b.id)));

        const sortByDateDesc = (a, b) =>
          String(b.date || b.createdAt || '').localeCompare(String(a.date || a.createdAt || '')) ||
          String(b.createdAt || '').localeCompare(String(a.createdAt || ''));

        const fuelLogs = fuelSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(sortByDateDesc);
        const maintenanceLogs = maintSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(sortByDateDesc);
        const expenses = expSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(sortByDateDesc);
        const parts = partsSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

        const alerts = buildAlerts(fullFleet, parts, mergedSettings, {
          oil: canFleet || canMaint,
          license: canLicenses,
          part: canMaintOrSettings,
        });

        const fleet = canLicenses ? fullFleet : fullFleet.map(stripScooterLicenseFields);

        const totalFuelCost = Number(fuelLogs.reduce((s, x) => s + toNum(x.paidAmount, 0), 0).toFixed(2));
        const totalLiters = Number(fuelLogs.reduce((s, x) => s + toNum(x.liters, 0), 0).toFixed(2));
        const totalDistance = Number(fuelLogs.reduce((s, x) => s + toNum(x.distance, 0), 0).toFixed(2));
        const totalMaintenanceCost = Number(
          maintenanceLogs.reduce((s, x) => s + toNum(x.totalCost, 0), 0).toFixed(2)
        );
        const totalOtherExpenses = Number(expenses.reduce((s, x) => s + toNum(x.amount, 0), 0).toFixed(2));

        const summary = {
          totalScooters: fleet.length,
          activeScooters: fleet.filter((s) => s.status === 'نشط').length,
          totalFuelCost,
          totalLiters,
          totalDistance,
          avgKmPerLiter: totalLiters > 0 ? Number((totalDistance / totalLiters).toFixed(2)) : 0,
          avgCostPerKm: totalDistance > 0 ? Number((totalFuelCost / totalDistance).toFixed(2)) : 0,
          totalMaintenanceCost,
          totalOtherExpenses,
          totalFleetSpend: Number((totalFuelCost + totalMaintenanceCost + totalOtherExpenses).toFixed(2)),
          oilDueCount: fullFleet.filter((s) => s.oilStatus === 'متأخر' || s.oilStatus === 'قريب').length,
          expiringDocsCount: alerts.filter((a) => a.type === 'license').length,
          lowPartsCount: alerts.filter((a) => a.type === 'part').length,
        };

        res.json({
          success: true,
          today,
          fleet,
          fuelLogs,
          maintenanceLogs,
          expenses,
          parts,
          settings: settingsOut,
          alerts,
          summary,
          paymentMethods: PAYMENT_METHODS,
        });
      } catch (err) {
        return sendServerError(res, 'scooter_overview', err);
      }
    }
  );

  app.post('/api/scooter/fleet', requireAuth, requirePerm('scooter_fleet'), async (req, res) => {
    try {
      const b = req.body || {};
      let code = cleanStr(b.code, 30).toUpperCase();
      if (!code) {
        const existingSnap = await db.collection('scooter_fleet').limit(300).get();
        code = nextSequentialCode(
          'SCT',
          existingSnap.docs.map((d) => d.data().code || d.id)
        );
      }
      if (!isValidDocId(code)) {
        return res.status(400).json({ success: false, error: 'كود السكوتر غير صالح.' });
      }

      const canLicenses = hasPerm(req.user, 'scooter_licenses');
      const touchesLicenseField = LICENSE_FIELD_KEYS.some((k) => b[k] !== undefined);
      if (touchesLicenseField && !canLicenses) {
        return res.status(403).json({
          success: false,
          error: 'ليست لديك صلاحية تعديل بيانات أو مرفقات التراخيص والتأمين.',
        });
      }

      for (const dk of ['lastOilDate', 'licenseExpiry', 'insuranceExpiry', 'driverLicenseExpiry']) {
        if (b[dk] !== undefined && cleanStr(b[dk], 20) !== '' && !isValidIsoDate(cleanStr(b[dk], 20))) {
          return res.status(400).json({ success: false, error: `التاريخ ${dk} غير صالح (YYYY-MM-DD).` });
        }
      }

      const saved = await db.runTransaction(async (tx) => {
        const ref = db.collection('scooter_fleet').doc(code);
        const [prevSnap, licenseFileId, insuranceFileId, driverLicenseFileId] = await Promise.all([
          tx.get(ref),
          canLicenses && b.licenseFileId !== undefined
            ? verifyPrivateFileLink(b.licenseFileId, 'totos_scooter', 'scooter_licenses', req.user, tx)
            : Promise.resolve(undefined),
          canLicenses && b.insuranceFileId !== undefined
            ? verifyPrivateFileLink(b.insuranceFileId, 'totos_scooter', 'scooter_licenses', req.user, tx)
            : Promise.resolve(undefined),
          canLicenses && b.driverLicenseFileId !== undefined
            ? verifyPrivateFileLink(b.driverLicenseFileId, 'totos_scooter', 'scooter_licenses', req.user, tx)
            : Promise.resolve(undefined),
        ]);
        const prev = prevSnap.exists ? prevSnap.data() || {} : {};
        const status = VALID_SCOOTER_STATUSES.includes(b.status) ? b.status : prev.status || 'نشط';

        const doc = {
          code,
          plateNumber: cleanStr(b.plateNumber ?? prev.plateNumber, 40),
          model: cleanStr(b.model ?? prev.model, 100),
          year: cleanStr(b.year ?? prev.year, 10),
          color: cleanStr(b.color ?? prev.color, 40),
          driverName: cleanStr(b.driverName ?? prev.driverName, 120),
          status,
          currentOdometer: clampInt(b.currentOdometer ?? prev.currentOdometer, 0, 2000000, 0),
          oilIntervalKm: clampInt(b.oilIntervalKm ?? prev.oilIntervalKm, 100, 50000, 1000),
          lastOilOdometer: clampInt(b.lastOilOdometer ?? prev.lastOilOdometer, 0, 2000000, 0),
          lastOilDate: cleanStr(b.lastOilDate ?? prev.lastOilDate, 20),
          fuelType: ALLOWED_FUEL_KEYS.includes(b.fuelType) ? b.fuelType : prev.fuelType || 'بنزين 92',
          licenseNumber: canLicenses && b.licenseNumber !== undefined ? cleanStr(b.licenseNumber, 60) : prev.licenseNumber || '',
          licenseExpiry: canLicenses && b.licenseExpiry !== undefined ? cleanStr(b.licenseExpiry, 20) : prev.licenseExpiry || '',
          insuranceExpiry: canLicenses && b.insuranceExpiry !== undefined ? cleanStr(b.insuranceExpiry, 20) : prev.insuranceExpiry || '',
          driverLicenseNo: canLicenses && b.driverLicenseNo !== undefined ? cleanStr(b.driverLicenseNo, 60) : prev.driverLicenseNo || '',
          driverLicenseExpiry: canLicenses && b.driverLicenseExpiry !== undefined ? cleanStr(b.driverLicenseExpiry, 20) : prev.driverLicenseExpiry || '',
          licenseFileId: licenseFileId !== undefined ? licenseFileId : prev.licenseFileId || '',
          insuranceFileId: insuranceFileId !== undefined ? insuranceFileId : prev.insuranceFileId || '',
          driverLicenseFileId: driverLicenseFileId !== undefined ? driverLicenseFileId : prev.driverLicenseFileId || '',
          notes: cleanStr(b.notes ?? prev.notes, 500),
          updatedAt: new Date().toISOString(),
        };
        tx.set(ref, doc, { merge: true });
        return { id: code, ...doc };
      });

      await recordAudit(
        req.user,
        'totos_scooter',
        'scooter_upsert_fleet',
        `حفظ بيانات السكوتر ${code} (${saved.plateNumber || saved.model})`
      );
      res.json({ success: true, scooter: canLicenses ? saved : stripScooterLicenseFields(saved) });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'scooter_fleet_post', err);
    }
  });

  app.patch(
    '/api/scooter/fleet/:code/licenses',
    requireAuth,
    requirePerm('scooter_licenses'),
    async (req, res) => {
      try {
        const code = cleanStr(req.params.code, 30).toUpperCase();
        if (!isValidDocId(code)) {
          return res.status(400).json({ success: false, error: 'كود السكوتر غير صالح.' });
        }
        const b = req.body || {};
        for (const dk of ['licenseExpiry', 'insuranceExpiry', 'driverLicenseExpiry']) {
          if (b[dk] !== undefined && cleanStr(b[dk], 20) !== '' && !isValidIsoDate(cleanStr(b[dk], 20))) {
            return res.status(400).json({ success: false, error: `التاريخ ${dk} غير صالح (YYYY-MM-DD).` });
          }
        }

        await db.runTransaction(async (tx) => {
          const ref = db.collection('scooter_fleet').doc(code);
          const [snap, lf, inf, dlf] = await Promise.all([
            tx.get(ref),
            b.licenseFileId !== undefined
              ? verifyPrivateFileLink(b.licenseFileId, 'totos_scooter', 'scooter_licenses', req.user, tx)
              : Promise.resolve(undefined),
            b.insuranceFileId !== undefined
              ? verifyPrivateFileLink(b.insuranceFileId, 'totos_scooter', 'scooter_licenses', req.user, tx)
              : Promise.resolve(undefined),
            b.driverLicenseFileId !== undefined
              ? verifyPrivateFileLink(b.driverLicenseFileId, 'totos_scooter', 'scooter_licenses', req.user, tx)
              : Promise.resolve(undefined),
          ]);
          if (!snap.exists) {
            const e = new Error('السكوتر غير موجود.');
            e.statusCode = 404;
            throw e;
          }
          const patch = { updatedAt: new Date().toISOString() };
          for (const [k, maxLen] of [
            ['licenseNumber', 60],
            ['licenseExpiry', 20],
            ['insuranceExpiry', 20],
            ['driverLicenseNo', 60],
            ['driverLicenseExpiry', 20],
            ['notes', 500],
          ]) {
            if (b[k] !== undefined) patch[k] = cleanStr(b[k], maxLen);
          }
          if (lf !== undefined) patch.licenseFileId = lf;
          if (inf !== undefined) patch.insuranceFileId = inf;
          if (dlf !== undefined) patch.driverLicenseFileId = dlf;
          tx.update(ref, patch);
        });

        await recordAudit(
          req.user,
          'totos_scooter',
          'scooter_update_licenses',
          `تحديث تراخيص وتأمين السكوتر ${code}`
        );
        res.json({ success: true });
      } catch (err) {
        if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
        return sendServerError(res, 'scooter_licenses_patch', err);
      }
    }
  );

  app.post('/api/scooter/fuel', requireAuth, requirePerm('scooter_fuel'), async (req, res) => {
    try {
      const b = req.body || {};
      const scooterCode = cleanStr(b.scooterCode, 30).toUpperCase();
      if (!scooterCode || !isValidDocId(scooterCode)) {
        return res.status(400).json({ success: false, error: 'كود السكوتر غير صالح.' });
      }
      const meterCost = toNum(b.meterCost, 0);
      if (meterCost <= 0 || meterCost > 50000) {
        return res.status(400).json({ success: false, error: 'قيمة العداد يجب أن تكون بين 1 و50,000 ج.م.' });
      }
      const paidRaw = b.paidAmount !== undefined && b.paidAmount !== '' ? toNum(b.paidAmount, 0) : 0;
      if (paidRaw > 0 && paidRaw < meterCost) {
        return res.status(400).json({ success: false, error: 'المبلغ المدفوع لا يمكن أن يقل عن قيمة العداد.' });
      }
      if (paidRaw > 100000) {
        return res.status(400).json({ success: false, error: 'المبلغ المدفوع يتجاوز الحد المسموح.' });
      }
      const odometer = toNum(b.odometer, -1);
      if (odometer < 0 || odometer > 2000000) {
        return res.status(400).json({ success: false, error: 'قراءة العداد غير صالحة.' });
      }
      const date = cleanStr(b.date, 20) || cairoTodayIso();
      if (!isValidIsoDate(date)) {
        return res.status(400).json({ success: false, error: 'التاريخ غير صالح (YYYY-MM-DD).' });
      }

      const paymentMethod = validPaymentMethod(b.paymentMethod, 'نقدي');
      const fuelType = ALLOWED_FUEL_KEYS.includes(b.fuelType) ? b.fuelType : 'بنزين 92';
      const canOverridePricing = hasPerm(req.user, 'scooter_settings');

      const fuelRec = await db.runTransaction(async (tx) => {
        const scooterRef = db.collection('scooter_fleet').doc(scooterCode);
        const settingsRef = db.collection('scooter_settings').doc('default');
        const [scooterSnap, settingsSnap, receiptFileId] = await Promise.all([
          tx.get(scooterRef),
          tx.get(settingsRef),
          verifyPrivateFileLink(b.receiptFileId, 'totos_scooter', 'scooter_fuel', req.user, tx),
        ]);
        if (!scooterSnap.exists) {
          const e = new Error('السكوتر غير موجود في الأسطول.');
          e.statusCode = 404;
          throw e;
        }

        const scooter = scooterSnap.data();
        const settings = settingsSnap.exists ? settingsSnap.data() : {};
        const prevOdo =
          canOverridePricing && toNum(b.prevOdometer, 0) > 0
            ? clampInt(b.prevOdometer, 0, 2000000, 0)
            : toNum(scooter.currentOdometer, 0);
        const pricePerLiter = canOverridePricing ? b.pricePerLiter : undefined;

        const metrics = computeFuelMetrics({
          prevOdometer: prevOdo,
          odometer: Math.floor(odometer),
          meterCost,
          paidAmount: paidRaw,
          pricePerLiter,
          fuelType,
          settings,
        });

        const newFuelRef = db.collection('scooter_fuel').doc();
        const rec = {
          scooterCode,
          date,
          driverName: cleanStr(b.driverName || scooter.driverName || req.user.name, 120),
          station: cleanStr(b.station || 'غير محدد', 80),
          fuelType,
          ...metrics,
          paymentMethod,
          receiptFileId,
          notes: cleanStr(b.notes, 400),
          createdBy: req.user.name,
          createdAt: new Date().toISOString(),
        };
        tx.set(newFuelRef, rec);

        if (metrics.odometer > toNum(scooter.currentOdometer, 0)) {
          tx.update(scooterRef, {
            currentOdometer: metrics.odometer,
            updatedAt: new Date().toISOString(),
          });
        }
        return { id: newFuelRef.id, ...rec };
      });

      await recordAudit(
        req.user,
        'totos_scooter',
        'scooter_add_fuel',
        `تفويل ${scooterCode}: ${fuelRec.liters} لتر (${fuelRec.paidAmount} ج.م - ${paymentMethod})`
      );
      res.json({ success: true, record: fuelRec });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'scooter_add_fuel', err);
    }
  });

  app.post('/api/scooter/maintenance', requireAuth, requirePerm('scooter_maintenance'), async (req, res) => {
    try {
      const b = req.body || {};
      const scooterCode = cleanStr(b.scooterCode, 30).toUpperCase();
      if (!scooterCode || !isValidDocId(scooterCode)) {
        return res.status(400).json({ success: false, error: 'كود السكوتر غير صالح.' });
      }
      const date = cleanStr(b.date, 20) || cairoTodayIso();
      if (!isValidIsoDate(date)) {
        return res.status(400).json({ success: false, error: 'التاريخ غير صالح (YYYY-MM-DD).' });
      }
      const category = cleanStr(b.category || 'صيانة دورية', 60);
      const partsCost = clampNum(b.partsCost, 0, 1000000, 0);
      const laborCost = clampNum(b.laborCost, 0, 1000000, 0);
      const sumCost = Number((partsCost + laborCost).toFixed(2));
      const rawTotal = toNum(b.totalCost, 0);
      const totalCost = Math.min(1000000, rawTotal >= sumCost && rawTotal > 0 ? rawTotal : sumCost);
      const paymentMethod = validPaymentMethod(b.paymentMethod, 'نقدي');
      const odometer = clampInt(b.odometer, 0, 2000000, 0);
      const isOilChange = category === 'زيت محرك' || Boolean(b.isOilChange);

      const maintRec = await db.runTransaction(async (tx) => {
        const scooterRef = db.collection('scooter_fleet').doc(scooterCode);
        const [scooterSnap, receiptFileId] = await Promise.all([
          tx.get(scooterRef),
          verifyPrivateFileLink(b.receiptFileId, 'totos_scooter', 'scooter_maintenance', req.user, tx),
        ]);
        if (!scooterSnap.exists) {
          const e = new Error('السكوتر غير موجود في الأسطول.');
          e.statusCode = 404;
          throw e;
        }
        const scooter = scooterSnap.data();

        const newRef = db.collection('scooter_maintenance').doc();
        const rec = {
          scooterCode,
          date,
          category,
          isOilChange,
          description: cleanStr(b.description, 400),
          workshop: cleanStr(b.workshop, 120),
          odometer: odometer || toNum(scooter.currentOdometer, 0),
          partsCost,
          laborCost,
          totalCost: Number(totalCost.toFixed(2)),
          paymentMethod,
          receiptFileId,
          notes: cleanStr(b.notes, 400),
          createdBy: req.user.name,
          createdAt: new Date().toISOString(),
        };
        tx.set(newRef, rec);

        const scooterPatch = { updatedAt: new Date().toISOString() };
        if (odometer > toNum(scooter.currentOdometer, 0)) {
          scooterPatch.currentOdometer = odometer;
        }
        if (isOilChange) {
          const prevOilOdo = toNum(scooter.lastOilOdometer, 0);
          const candidateOilOdo = odometer || toNum(scooter.currentOdometer, 0);
          if (candidateOilOdo >= prevOilOdo) {
            scooterPatch.lastOilOdometer = candidateOilOdo;
            scooterPatch.lastOilDate = date;
          }
          if (toNum(b.oilIntervalKm, 0) >= 100) {
            scooterPatch.oilIntervalKm = clampInt(b.oilIntervalKm, 100, 50000, 1000);
          }
        }
        tx.update(scooterRef, scooterPatch);
        return { id: newRef.id, ...rec };
      });

      await recordAudit(
        req.user,
        'totos_scooter',
        'scooter_add_maintenance',
        `صيانة ${scooterCode} (${category}): ${maintRec.totalCost} ج.م${isOilChange ? ' [تحديث عداد الزيت]' : ''}`
      );
      res.json({ success: true, record: maintRec });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'scooter_add_maintenance', err);
    }
  });

  app.post('/api/scooter/expenses', requireAuth, requirePerm('scooter_maintenance'), async (req, res) => {
    try {
      const b = req.body || {};
      const amount = toNum(b.amount, 0);
      if (amount <= 0 || amount > 1000000) {
        return res.status(400).json({ success: false, error: 'المبلغ يجب أن يكون بين 1 و1,000,000 ج.م.' });
      }
      const date = cleanStr(b.date, 20) || cairoTodayIso();
      if (!isValidIsoDate(date)) {
        return res.status(400).json({ success: false, error: 'التاريخ غير صالح (YYYY-MM-DD).' });
      }
      const paymentMethod = validPaymentMethod(b.paymentMethod, 'نقدي');

      const rec = await db.runTransaction(async (tx) => {
        const receiptFileId = await verifyPrivateFileLink(
          b.receiptFileId,
          'totos_scooter',
          'scooter_maintenance',
          req.user,
          tx
        );
        const ref = db.collection('scooter_expenses').doc();
        const data = {
          scooterCode: cleanStr(b.scooterCode || 'عام', 30).toUpperCase(),
          date,
          category: cleanStr(b.category || 'أخرى', 60),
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
        'totos_scooter',
        'scooter_add_expense',
        `مصروف سكوتر (${rec.category} - ${rec.scooterCode}): ${rec.amount} ج.م`
      );
      res.json({ success: true, id: rec.id, record: rec });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
      return sendServerError(res, 'scooter_expenses_post', err);
    }
  });

  app.post(
    '/api/scooter/parts',
    requireAuth,
    requirePerm('scooter_maintenance', 'scooter_settings'),
    async (req, res) => {
      try {
        const b = req.body || {};
        const name = cleanStr(b.name, 140);
        if (!name) return res.status(400).json({ success: false, error: 'اسم قطعة الغيار مطلوب.' });
        if (b.id !== undefined && b.id !== '' && !isValidDocId(String(b.id))) {
          return res.status(400).json({ success: false, error: 'معرّف قطعة الغيار غير صالح.' });
        }
        let partCode = cleanStr(b.partCode, 40).toUpperCase();
        if (!partCode) {
          const snap = await db.collection('scooter_parts').limit(300).get();
          partCode = nextSequentialCode(
            'PRT',
            snap.docs.map((d) => d.data().partCode || d.id)
          );
        }
        if (!isValidDocId(partCode)) {
          return res.status(400).json({ success: false, error: 'كود قطعة الغيار غير صالح.' });
        }
        const canSettings = hasPerm(req.user, 'scooter_settings');

        const saved = await db.runTransaction(async (tx) => {
          const docId = b.id ? String(b.id) : partCode;
          const ref = db.collection('scooter_parts').doc(docId);
          const prevSnap = await tx.get(ref);
          const prev = prevSnap.exists ? prevSnap.data() || {} : null;

          if (!canSettings) {
            if (prev) {
              const triesPrice =
                b.unitPrice !== undefined && toNum(b.unitPrice, prev.unitPrice) !== toNum(prev.unitPrice, 0);
              const triesMin =
                b.minQty !== undefined && Math.floor(toNum(b.minQty, prev.minQty)) !== Math.floor(toNum(prev.minQty, 2));
              if (triesPrice || triesMin) {
                const e = new Error('تعديل السعر أو الحد الأدنى متاح فقط لصلاحية إعدادات الأسطول.');
                e.statusCode = 403;
                throw e;
              }
            } else {
              const triesPrice = b.unitPrice !== undefined && toNum(b.unitPrice, 0) > 0;
              const triesMin = b.minQty !== undefined && Math.floor(toNum(b.minQty, 2)) !== 2;
              if (triesPrice || triesMin) {
                const e = new Error('تحديد السعر أو الحد الأدنى متاح فقط لصلاحية إعدادات الأسطول.');
                e.statusCode = 403;
                throw e;
              }
            }
          }

          const doc = {
            partCode,
            name,
            category: cleanStr(b.category || prev?.category || 'عام', 60),
            compatibleModel: cleanStr(b.compatibleModel ?? prev?.compatibleModel, 100),
            unitPrice: canSettings ? clampNum(b.unitPrice ?? prev?.unitPrice, 0, 1000000, 0) : toNum(prev?.unitPrice, 0),
            qty: clampInt(b.qty ?? prev?.qty, 0, 100000, 0),
            minQty: canSettings ? clampInt(b.minQty ?? prev?.minQty, 0, 100000, 2) : clampInt(prev?.minQty, 0, 100000, 2),
            supplier: cleanStr(b.supplier ?? prev?.supplier, 120),
            notes: cleanStr(b.notes ?? prev?.notes, 300),
            updatedAt: new Date().toISOString(),
          };
          tx.set(ref, doc, { merge: true });
          return { id: ref.id, ...doc };
        });

        await recordAudit(req.user, 'totos_scooter', 'scooter_save_part', `حفظ قطعة غيار ${partCode} (${name})`);
        res.json({ success: true, id: saved.id, part: saved });
      } catch (err) {
        if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
        return sendServerError(res, 'scooter_parts_post', err);
      }
    }
  );

  app.patch(
    '/api/scooter/parts/:id',
    requireAuth,
    requirePerm('scooter_maintenance', 'scooter_settings'),
    async (req, res) => {
      try {
        if (!isValidDocId(req.params.id)) {
          return res.status(400).json({ success: false, error: 'معرّف قطعة الغيار غير صالح.' });
        }
        const b = req.body || {};
        if ((b.unitPrice !== undefined || b.minQty !== undefined) && !hasPerm(req.user, 'scooter_settings')) {
          return res.status(403).json({
            success: false,
            error: 'تعديل السعر أو الحد الأدنى متاح فقط لصلاحية إعدادات الأسطول.',
          });
        }
        const ref = db.collection('scooter_parts').doc(req.params.id);
        const updated = await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists) {
            const e = new Error('قطعة الغيار غير موجودة.');
            e.statusCode = 404;
            throw e;
          }
          const cur = snap.data();
          const patch = { updatedAt: new Date().toISOString() };
          if (b.delta !== undefined) {
            patch.qty = clampInt(toNum(cur.qty, 0) + toNum(b.delta, 0), 0, 100000, 0);
          } else if (b.qty !== undefined) {
            patch.qty = clampInt(b.qty, 0, 100000, 0);
          }
          if (b.unitPrice !== undefined) patch.unitPrice = clampNum(b.unitPrice, 0, 1000000, 0);
          if (b.minQty !== undefined) patch.minQty = clampInt(b.minQty, 0, 100000, 2);
          if (b.notes !== undefined) patch.notes = cleanStr(b.notes, 300);
          tx.update(ref, patch);
          return { ...cur, ...patch };
        });
        await recordAudit(
          req.user,
          'totos_scooter',
          'scooter_update_part',
          `تحديث مخزون قطعة غيار ${updated.partCode || req.params.id} → ${updated.qty}`
        );
        res.json({ success: true, part: updated });
      } catch (err) {
        if (err.statusCode) return res.status(err.statusCode).json({ success: false, error: err.message });
        return sendServerError(res, 'scooter_update_part', err);
      }
    }
  );

  // Strictly requires explicit scooter_settings permission (or admin via hasPerm)
  app.put('/api/scooter/settings', requireAuth, requirePerm('scooter_settings'), async (req, res) => {
    try {
      const merged = mergeSettings(req.body || {});
      const doc = {
        ...merged,
        updatedBy: req.user.name,
        updatedAt: new Date().toISOString(),
      };
      await db.collection('scooter_settings').doc('default').set(doc, { merge: true });
      await recordAudit(req.user, 'totos_scooter', 'scooter_update_settings', 'تحديث إعدادات وأسعار بنزين السكوتر');
      res.json({ success: true, settings: doc });
    } catch (err) {
      return sendServerError(res, 'scooter_settings_put', err);
    }
  });
}
