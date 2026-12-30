import {
  ALLOWED_RECEIPT_MIMES,
  ALL_PERMISSION_KEYS,
  DEFAULT_ROLES,
  FOUNDER_EMAIL,
  PAYMENT_METHODS,
  sanitizePermissions,
} from '../constants.mjs';

function nowIsoShort() {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

function round2(val) {
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

function makeAuditId() {
  return `AUD-${Date.now().toString(36).toUpperCase()}-${Math.random()
    .toString(36)
    .slice(2, 5)
    .toUpperCase()}`;
}

const DEV_SEED_PASSWORD = 'Totos@2026!';

const SEED_USERS = [
  {
    id: 'usr-founder',
    email: FOUNDER_EMAIL,
    name: 'محمد علي',
    teamCode: 'ADMIN',
    division: 'totos_corporate',
    status: 'نشط',
    phone: '01001234567',
    notes: 'الحساب المؤسس للنظام',
    customPermissions: null,
  },
  {
    id: 'usr-ops-1',
    email: 'ops@totosgroup.eg',
    name: 'أحمد سامي',
    teamCode: 'OPS',
    division: 'totos_amazon_store',
    status: 'نشط',
    phone: '01112223344',
    notes: 'مسؤول مراجعة الطلبات والاستلام',
    customPermissions: null,
  },
  {
    id: 'usr-purchase-1',
    email: 'purchase@totosgroup.eg',
    name: 'كريم حسن',
    teamCode: 'PURCHASE',
    division: 'totos_amazon_store',
    status: 'نشط',
    phone: '01223334455',
    notes: 'مسئول المشتريات والعهدة',
    customPermissions: null,
  },
  {
    id: 'usr-hr-1',
    email: 'hr@totosgroup.eg',
    name: 'سارة محمود',
    teamCode: 'HR',
    division: 'totos_corporate',
    status: 'نشط',
    phone: '01554443322',
    notes: 'إدارة الموارد البشرية والمتابعة',
    customPermissions: ['hr', 'mgmt2027'],
  },
  {
    id: 'usr-suspended-1',
    email: 'former.staff@totosgroup.eg',
    name: 'حساب موقوف تجريبي',
    teamCode: 'OPS',
    division: 'totos_amazon_store',
    status: 'موقوف',
    phone: '01099887766',
    notes: 'موقوف لاختبار منع الوصول على السيرفر',
    customPermissions: null,
  },
];

const ORDER_COLORS = ['#1e3a5f', '#14532d', '#78350f', '#312e81', '#1d4ed8', '#065f46', '#92400e'];

function pickOrderColor(asin) {
  let sum = 0;
  for (let i = 0; i < asin.length; i++) sum += asin.charCodeAt(i);
  return ORDER_COLORS[sum % ORDER_COLORS.length];
}

export function createFirestoreRepository({ db, auth, isEmulator }) {
  const rolesCol = db.collection('roles');
  const usersCol = db.collection('users');
  const settingsDoc = db.collection('settings').doc('system');
  const auditCol = db.collection('audit_logs');
  const ordersCol = db.collection('orders');
  const idempotencyCol = db.collection('idempotency_keys');
  const reviewQueueCol = db.collection('order_email_review_queue');
  const purchasesArchiveCol = db.collection('purchases_archive');
  const custodyLedgerCol = db.collection('custody_ledger');
  const custodyTopupsCol = db.collection('custody_topups');
  const privateFilesCol = db.collection('private_files');

  async function ensureAuthUser(email, displayName, password) {
    try {
      return await auth.getUserByEmail(email);
    } catch (err) {
      if (err?.code === 'auth/user-not-found') {
        return await auth.createUser({
          email,
          displayName,
          password: password || DEV_SEED_PASSWORD,
          emailVerified: true,
        });
      }
      throw err;
    }
  }

  async function ensureInitialCustody() {
    if (!isEmulator) return;
    const existing = await custodyLedgerCol.limit(1).get();
    if (!existing.empty) return;
    const now = nowIsoShort();
    const ymd = now.slice(0, 10).replace(/-/g, '');
    const id = `CST-${ymd}-1`;
    await custodyLedgerCol.doc(id).set({
      id,
      date: now.slice(0, 10),
      runnerName: 'كريم حسن (مسئول المشتريات)',
      carriedOverBalance: 0,
      addedAmount: 5000,
      cashReceived: 5000,
      totalPurchases: 0,
      extraExpenses: 0,
      remainingBalance: 5000,
      status: 'مفتوحة / جارية',
      notes: 'عهدة افتتاحية تجريبية للمرحلة 2',
      createdAt: now,
      updatedAt: now,
      epochMs: Date.now(),
      settledAt: '',
      settledBy: '',
    });
  }

  /**
   * Idempotent seed: runs ONLY when roles/ADMIN does not exist yet
   * so imported emulator data is NEVER overwritten across restarts.
   */
  async function ensureSeeded() {
    const adminRoleSnap = await rolesCol.doc('ADMIN').get();
    if (adminRoleSnap.exists) {
      // Ensure Auth Emulator has accounts matching seeded users if auth was fresh
      if (isEmulator) {
        const usersSnap = await usersCol.get();
        for (const doc of usersSnap.docs) {
          const u = doc.data();
          if (u.email) {
            await ensureAuthUser(u.email, u.name || u.email, DEV_SEED_PASSWORD);
          }
        }
        await ensureInitialCustody();
      }
      return;
    }

    const batch = db.batch();
    for (const r of DEFAULT_ROLES) {
      batch.set(rolesCol.doc(r.code), {
        code: r.code,
        name: r.name,
        division: r.division,
        permissions: [...r.permissions],
        isSystem: true,
      });
    }

    const now = nowIsoShort();
    for (const u of SEED_USERS) {
      batch.set(usersCol.doc(u.id), {
        ...u,
        lastLogin: '—',
        updatedAt: now,
      });
    }

    batch.set(settingsDoc, {
      defaultTaskAssignee: 'محمد علي',
      sheetsSyncEnabled: true,
      syncTargetSheets: ['Task Calendar', 'Products'],
      updatedAt: now,
      updatedBy: FOUNDER_EMAIL,
    });

    batch.set(auditCol.doc('AUD-INIT-001'), {
      id: 'AUD-INIT-001',
      timestamp: now,
      epochMs: Date.now(),
      actorEmail: FOUNDER_EMAIL,
      actorName: 'محمد علي',
      actorRole: 'ADMIN',
      division: 'الإدارة',
      action: 'SYSTEM_INIT',
      status: 'نجاح',
      summary: 'تهيئة قاعدة بيانات المرحلة 1 (المستخدمون، الصلاحيات، وسجل العمليات)',
      targetId: 'system',
      changes: null,
    });

    await batch.commit();

    if (isEmulator) {
      for (const u of SEED_USERS) {
        await ensureAuthUser(u.email, u.name, DEV_SEED_PASSWORD);
      }
      await ensureInitialCustody();
    }
  }

  async function loadRolesMap() {
    const snap = await rolesCol.get();
    const map = new Map();
    for (const d of snap.docs) {
      map.set(d.id, d.data());
    }
    return map;
  }

  function hydrateUser(user, rolesMap) {
    const role = rolesMap.get(user.teamCode);
    let effectivePermissions = [];
    if (user.status === 'نشط') {
      if (String(user.email || '').toLowerCase() === FOUNDER_EMAIL.toLowerCase()) {
        effectivePermissions = [...ALL_PERMISSION_KEYS];
      } else if (Array.isArray(user.customPermissions)) {
        effectivePermissions = sanitizePermissions(user.customPermissions);
      } else {
        effectivePermissions = role ? [...(role.permissions || [])] : [];
      }
    }
    return {
      ...user,
      teamName: role?.name ?? user.teamCode,
      effectivePermissions,
    };
  }

  return {
    ensureSeeded,

    async findUserByEmail(email) {
      const normalized = String(email || '').trim().toLowerCase();
      const snap = await usersCol.where('email', '==', normalized).limit(1).get();
      if (snap.empty) return null;
      const rolesMap = await loadRolesMap();
      const doc = snap.docs[0];
      return hydrateUser({ id: doc.id, ...doc.data() }, rolesMap);
    },

    async findUserById(id) {
      const doc = await usersCol.doc(id).get();
      if (!doc.exists) return null;
      const rolesMap = await loadRolesMap();
      return hydrateUser({ id: doc.id, ...doc.data() }, rolesMap);
    },

    async listUsers() {
      const [uSnap, rolesMap] = await Promise.all([usersCol.get(), loadRolesMap()]);
      return uSnap.docs.map((d) => hydrateUser({ id: d.id, ...d.data() }, rolesMap));
    },

    async createUser(input) {
      const id = `usr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const rolesMap = await loadRolesMap();
      const roleObj = rolesMap.get(input.teamCode);
      const email = input.email.trim().toLowerCase();
      const record = {
        id,
        email,
        name: input.name.trim(),
        teamCode: input.teamCode,
        division: input.division || roleObj?.division || 'totos_corporate',
        status: input.status || 'نشط',
        phone: String(input.phone || '').trim(),
        notes: String(input.notes || '').trim(),
        customPermissions: Array.isArray(input.customPermissions)
          ? sanitizePermissions(input.customPermissions)
          : null,
        lastLogin: '—',
        updatedAt: nowIsoShort(),
      };
      await usersCol.doc(id).set(record);
      if (isEmulator) {
        await ensureAuthUser(email, record.name, input.password || DEV_SEED_PASSWORD);
      }
      return hydrateUser(record, rolesMap);
    },

    async updateUser(id, patch) {
      const docRef = usersCol.doc(id);
      const snap = await docRef.get();
      if (!snap.exists) return null;
      const existing = { id: snap.id, ...snap.data() };
      const updated = {
        ...existing,
        ...(patch.name !== undefined ? { name: String(patch.name).trim() } : {}),
        ...(patch.teamCode !== undefined ? { teamCode: patch.teamCode } : {}),
        ...(patch.division !== undefined ? { division: patch.division } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.phone !== undefined ? { phone: String(patch.phone).trim() } : {}),
        ...(patch.notes !== undefined ? { notes: String(patch.notes).trim() } : {}),
        ...(patch.lastLogin !== undefined ? { lastLogin: patch.lastLogin } : {}),
        ...(patch.customPermissions !== undefined
          ? {
              customPermissions:
                patch.customPermissions === null
                  ? null
                  : sanitizePermissions(patch.customPermissions),
            }
          : {}),
        updatedAt: nowIsoShort(),
      };
      await docRef.set(updated);
      const rolesMap = await loadRolesMap();
      return hydrateUser(updated, rolesMap);
    },

    async listRoles() {
      const [rSnap, uSnap] = await Promise.all([rolesCol.get(), usersCol.get()]);
      const counts = new Map();
      for (const d of uSnap.docs) {
        const tc = d.data().teamCode;
        counts.set(tc, (counts.get(tc) || 0) + 1);
      }
      return rSnap.docs.map((d) => {
        const r = d.data();
        return {
          ...r,
          code: d.id,
          permissions: [...(r.permissions || [])],
          memberCount: counts.get(d.id) || 0,
        };
      });
    },

    async getRole(code) {
      const snap = await rolesCol.doc(code).get();
      if (!snap.exists) return null;
      const r = snap.data();
      return { ...r, code: snap.id, permissions: [...(r.permissions || [])] };
    },

    async updateRole(code, patch) {
      const ref = rolesCol.doc(code);
      const snap = await ref.get();
      if (!snap.exists) return null;
      const existing = snap.data();
      const updated = {
        ...existing,
        code,
        ...(patch.name ? { name: String(patch.name).trim() } : {}),
        ...(Array.isArray(patch.permissions)
          ? { permissions: sanitizePermissions(patch.permissions) }
          : {}),
      };
      await ref.set(updated);
      return { ...updated, permissions: [...updated.permissions] };
    },

    async getSettings() {
      const snap = await settingsDoc.get();
      if (!snap.exists) {
        return {
          defaultTaskAssignee: 'محمد علي',
          sheetsSyncEnabled: true,
          syncTargetSheets: ['Task Calendar', 'Products'],
          updatedAt: nowIsoShort(),
          updatedBy: FOUNDER_EMAIL,
        };
      }
      return snap.data();
    },

    async updateSettings(patch, actorEmail) {
      const current = await this.getSettings();
      const updated = {
        ...current,
        ...(patch.defaultTaskAssignee
          ? { defaultTaskAssignee: String(patch.defaultTaskAssignee).trim() }
          : {}),
        ...(typeof patch.sheetsSyncEnabled === 'boolean'
          ? { sheetsSyncEnabled: patch.sheetsSyncEnabled }
          : {}),
        updatedAt: nowIsoShort(),
        updatedBy: actorEmail,
      };
      await settingsDoc.set(updated);
      return updated;
    },

    /** Immutable append-only audit log in Firestore */
    async appendAudit(entry) {
      const id = `AUD-${Date.now().toString(36).toUpperCase()}-${Math.random()
        .toString(36)
        .slice(2, 5)
        .toUpperCase()}`;
      const record = {
        id,
        timestamp: nowIsoShort(),
        epochMs: Date.now(),
        actorEmail: entry.actorEmail || 'anonymous',
        actorName: entry.actorName || 'غير معروف',
        actorRole: entry.actorRole || 'GUEST',
        division: entry.division || 'الإدارة',
        action: entry.action,
        status: entry.status || 'نجاح',
        summary: entry.summary,
        targetId: entry.targetId || '',
        changes: entry.changes ?? null,
      };
      await auditCol.doc(id).set(record);
      return record;
    },

    async listAudit(filters = {}) {
      const snap = await auditCol.orderBy('epochMs', 'desc').limit(200).get();
      const q = String(filters.q || '').trim().toLowerCase();
      return snap.docs
        .map((d) => d.data())
        .filter((item) => {
          if (filters.division && filters.division !== 'ALL' && item.division !== filters.division) {
            return false;
          }
          if (filters.status && filters.status !== 'ALL' && item.status !== filters.status) {
            return false;
          }
          if (filters.action && filters.action !== 'ALL' && item.action !== filters.action) {
            return false;
          }
          if (!q) return true;
          return (
            String(item.summary || '').toLowerCase().includes(q) ||
            String(item.actorName || '').toLowerCase().includes(q) ||
            String(item.actorEmail || '').toLowerCase().includes(q) ||
            String(item.action || '').toLowerCase().includes(q) ||
            String(item.targetId || '').toLowerCase().includes(q)
          );
        });
    },

    // ==================== PHASE 2 PART 1: AMAZON ORDERS & OPS DECISIONS ====================

    async listOrders() {
      const snap = await ordersCol.orderBy('orderDate', 'desc').limit(300).get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },

    /**
     * Atomic deduplication on composite key `${orderId}_${asin}` using Firestore docRef.create().
     * Never overwrites existing orders even under concurrent ingestion.
     */
    async ingestOrderItems(items) {
      let created = 0;
      let duplicatesSkipped = 0;
      const createdOrders = [];
      const now = nowIsoShort();

      for (const item of items) {
        const docId = `${item.orderId}_${item.asin}`;
        const record = {
          id: docId,
          orderId: item.orderId,
          asin: item.asin,
          orderDate: item.orderDate || now,
          shipBy: item.shipBy || now.slice(0, 10),
          qty: Math.max(1, Number(item.qty || 1)),
          purchasedQty: 0,
          nameAr: item.nameAr,
          nameEn: item.nameEn,
          unitPriceEgp: Math.max(0, Number(item.unitPriceEgp || 0)),
          amazonLink: item.amazonLink || `https://www.amazon.eg/dp/${item.asin}`,
          status: 'قيد المراجعة',
          opsNotes: item.opsNotes || '',
          suggestedStore: item.suggestedStore || 'فتح الله — سموحة',
          warehouseStock: Math.max(0, Number(item.warehouseStock || 0)),
          imageColor: pickOrderColor(item.asin),
          imageLabel: String(item.nameAr || item.asin).slice(0, 20),
          version: 1,
          decidedBy: '',
          decidedByName: '',
          decidedAt: '',
          lastUpdated: now,
        };

        try {
          await ordersCol.doc(docId).create(record);
          created += 1;
          createdOrders.push(record);
        } catch (err) {
          // Firestore ALREADY_EXISTS (code 6) -> duplicate (orderId + asin) skipped cleanly
          if (err?.code === 6 || String(err?.message || '').includes('ALREADY_EXISTS')) {
            duplicatesSkipped += 1;
          } else {
            throw err;
          }
        }
      }

      return { created, duplicatesSkipped, createdOrders };
    },

    /**
     * Transactional Ops Decision:
     * 1. Enforces idempotency via `idempotency_keys/{opId}` inside the SAME transaction (never runs twice).
     * 2. Enforces optimistic concurrency via `expectedVersion` (409 Conflict if another user decided first).
     * 3. Atomically writes the order update + immutable audit_logs entry.
     */
    async applyOrderDecision({
      docId,
      decision,
      opsNotes,
      suggestedStore,
      expectedVersion,
      opId,
      actor,
    }) {
      const orderRef = ordersCol.doc(docId);
      const idemRef = opId ? idempotencyCol.doc(String(opId).slice(0, 120)) : null;

      return db.runTransaction(async (tx) => {
        if (idemRef) {
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists) {
            const latestSnap = await tx.get(orderRef);
            return {
              ok: true,
              duplicate: true,
              order: latestSnap.exists ? { id: latestSnap.id, ...latestSnap.data() } : null,
            };
          }
        }

        const snap = await tx.get(orderRef);
        if (!snap.exists) {
          return { ok: false, statusCode: 404, message: 'الطلب غير موجود' };
        }

        const current = { id: snap.id, ...snap.data() };
        const currentVersion = Number(current.version || 1);

        if (Number(expectedVersion) !== currentVersion) {
          const conflictAuditId = `AUD-${Date.now().toString(36).toUpperCase()}-${Math.random()
            .toString(36)
            .slice(2, 5)
            .toUpperCase()}`;
          tx.set(auditCol.doc(conflictAuditId), {
            id: conflictAuditId,
            timestamp: nowIsoShort(),
            epochMs: Date.now(),
            actorEmail: actor.email,
            actorName: actor.name,
            actorRole: actor.teamCode,
            division: 'متجر أمازون',
            action: 'OPS_DECISION_CONFLICT',
            status: 'مرفوض',
            summary: `تعارض قرار على الطلب ${current.orderId} (${current.asin}): تم تعديله مسبقاً بواسطة ${current.decidedByName || 'مستخدم آخر'}`,
            targetId: docId,
            changes: {
              attemptedDecision: decision,
              expectedVersion: Number(expectedVersion),
              actualVersion: currentVersion,
              actualStatus: current.status,
            },
          });

          return {
            ok: false,
            statusCode: 409,
            conflict: true,
            message: `تم اتخاذ قرار مسبقاً على هذا الطلب (${current.status}) بواسطة ${current.decidedByName || 'مستخدم آخر'} — يرجى تحديث القائمة`,
            currentOrder: current,
          };
        }

        const now = nowIsoShort();
        const updated = {
          ...current,
          status: decision,
          opsNotes: opsNotes !== undefined ? String(opsNotes).trim() : current.opsNotes,
          suggestedStore:
            suggestedStore !== undefined && String(suggestedStore).trim()
              ? String(suggestedStore).trim()
              : current.suggestedStore,
          version: currentVersion + 1,
          decidedBy: actor.email,
          decidedByName: actor.name,
          decidedAt: now,
          lastUpdated: now,
        };

        tx.set(orderRef, updated);

        if (idemRef) {
          tx.set(idemRef, {
            opId: String(opId),
            docId,
            actorEmail: actor.email,
            decision,
            createdAt: now,
            epochMs: Date.now(),
          });
        }

        const auditId = `AUD-${Date.now().toString(36).toUpperCase()}-${Math.random()
          .toString(36)
          .slice(2, 5)
          .toUpperCase()}`;
        tx.set(auditCol.doc(auditId), {
          id: auditId,
          timestamp: now,
          epochMs: Date.now(),
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'متجر أمازون',
          action: 'OPS_DECISION',
          status: 'نجاح',
          summary: `قرار تشغيل على الطلب ${current.orderId} (${current.asin}): من «${current.status}» إلى «${decision}»`,
          targetId: docId,
          changes: {
            before: { status: current.status, version: currentVersion },
            after: { status: decision, version: updated.version },
          },
        });

        return { ok: true, duplicate: false, order: updated };
      });
    },

    /**
     * Transactional Undo of an Ops Decision:
     * - Verifies expectedVersion so it never overwrites a newer decision by another user.
     * - Enforces opId idempotency.
     * - Records an explicit immutable `OPS_DECISION_UNDO` event in `audit_logs`.
     */
    async undoOrderDecision({
      docId,
      targetStatus,
      expectedVersion,
      opId,
      reason,
      actor,
    }) {
      const orderRef = ordersCol.doc(docId);
      const idemRef = opId ? idempotencyCol.doc(String(opId).slice(0, 120)) : null;

      return db.runTransaction(async (tx) => {
        if (idemRef) {
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists) {
            const latestSnap = await tx.get(orderRef);
            return {
              ok: true,
              duplicate: true,
              order: latestSnap.exists ? { id: latestSnap.id, ...latestSnap.data() } : null,
            };
          }
        }

        const snap = await tx.get(orderRef);
        if (!snap.exists) {
          return { ok: false, statusCode: 404, message: 'الطلب غير موجود' };
        }

        const current = { id: snap.id, ...snap.data() };
        const currentVersion = Number(current.version || 1);

        if (Number(expectedVersion) !== currentVersion) {
          return {
            ok: false,
            statusCode: 409,
            conflict: true,
            message: `تعذّر التراجع لأن الطلب تم تعديله لاحقاً بواسطة ${current.decidedByName || 'مستخدم آخر'}`,
            currentOrder: current,
          };
        }

        const now = nowIsoShort();
        const updated = {
          ...current,
          status: targetStatus,
          version: currentVersion + 1,
          decidedBy: actor.email,
          decidedByName: actor.name,
          decidedAt: now,
          lastUpdated: now,
        };

        tx.set(orderRef, updated);

        if (idemRef) {
          tx.set(idemRef, {
            opId: String(opId),
            docId,
            actorEmail: actor.email,
            action: 'OPS_DECISION_UNDO',
            createdAt: now,
            epochMs: Date.now(),
          });
        }

        const auditId = `AUD-${Date.now().toString(36).toUpperCase()}-${Math.random()
          .toString(36)
          .slice(2, 5)
          .toUpperCase()}`;
        tx.set(auditCol.doc(auditId), {
          id: auditId,
          timestamp: now,
          epochMs: Date.now(),
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'متجر أمازون',
          action: 'OPS_DECISION_UNDO',
          status: 'نجاح',
          summary: `تراجع عن قرار التشغيل للطلب ${current.orderId} (${current.asin}): من «${current.status}» إلى «${targetStatus}»`,
          targetId: docId,
          changes: {
            before: { status: current.status, version: currentVersion },
            after: { status: targetStatus, version: updated.version },
            reason: reason || 'تراجع فوري من المستخدم',
          },
        });

        return { ok: true, duplicate: false, order: updated };
      });
    },

    // ==================== NEEDS REVIEW QUEUE (NO EMAIL SILENTLY IGNORED) ====================

    async addReviewQueueItem(entry) {
      const id = `REV-${Date.now().toString(36).toUpperCase()}-${Math.random()
        .toString(36)
        .slice(2, 5)
        .toUpperCase()}`;
      const record = {
        id,
        messageId: String(entry.messageId || ''),
        subject: String(entry.subject || '(بدون عنوان)'),
        receivedAt: String(entry.receivedAt || nowIsoShort()),
        orderId: String(entry.orderId || ''),
        reason: String(entry.reason || 'incomplete_parse'),
        reasonAr: String(entry.reasonAr || 'تعذّر قراءة الإيميل بالكامل — يحتاج مراجعة يدوية'),
        missingFields: Array.isArray(entry.missingFields) ? entry.missingFields : [],
        extractedCount: Number(entry.extractedCount || 0),
        status: 'يحتاج مراجعة',
        createdAt: nowIsoShort(),
        epochMs: Date.now(),
        reviewedBy: '',
        reviewedAt: '',
      };
      await reviewQueueCol.doc(id).set(record);
      return record;
    },

    async listReviewQueue(statusFilter = 'يحتاج مراجعة') {
      const snap = await reviewQueueCol.orderBy('epochMs', 'desc').limit(100).get();
      const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (!statusFilter || statusFilter === 'ALL') return all;
      return all.filter((r) => r.status === statusFilter);
    },

    async resolveReviewQueueItem(id, actor) {
      const ref = reviewQueueCol.doc(id);
      const snap = await ref.get();
      if (!snap.exists) return null;
      const updated = {
        ...snap.data(),
        id: snap.id,
        status: 'تمت المراجعة',
        reviewedBy: actor.name,
        reviewedAt: nowIsoShort(),
      };
      await ref.set(updated);
      return updated;
    },

    // ==================== PRIVATE FILE STORAGE (ZERO PUBLIC URLS) ====================

    async savePrivateFile({ base64, mimeType, fileName, category, uploadedBy }) {
      const raw = String(base64 || '').trim();
      const cleanedBase64 = raw.includes('base64,') ? raw.split('base64,').pop() : raw;
      const inferredMime =
        mimeType ||
        (raw.startsWith('data:') ? raw.slice(5, raw.indexOf(';')) : 'image/jpeg');

      if (!ALLOWED_RECEIPT_MIMES.includes(inferredMime)) {
        throw Object.assign(
          new Error('صيغة الملف غير مدعومة — المسموح: JPG, PNG, WebP, PDF'),
          { statusCode: 400 }
        );
      }
      if (!cleanedBase64 || cleanedBase64.length < 8) {
        throw Object.assign(new Error('محتوى الملف فارغ أو غير صالح'), { statusCode: 400 });
      }
      const byteLength = Buffer.from(cleanedBase64, 'base64').length;
      if (byteLength > 2 * 1024 * 1024) {
        throw Object.assign(new Error('حجم الملف يتجاوز الحد الأقصى (2 ميجابايت)'), {
          statusCode: 413,
        });
      }

      const fileId = `FILE-${Date.now().toString(36).toUpperCase()}-${Math.random()
        .toString(36)
        .slice(2, 6)
        .toUpperCase()}`;
      const record = {
        id: fileId,
        fileName: String(fileName || `${fileId}.${inferredMime.split('/')[1] || 'bin'}`).slice(0, 140),
        mimeType: inferredMime,
        sizeBytes: byteLength,
        category: String(category || 'receipt'),
        visibility: 'PRIVATE',
        dataBase64: cleanedBase64,
        uploadedBy: uploadedBy?.email || '',
        uploadedByName: uploadedBy?.name || '',
        uploadedAt: nowIsoShort(),
        epochMs: Date.now(),
      };
      await privateFilesCol.doc(fileId).set(record);
      return {
        fileId,
        fileName: record.fileName,
        mimeType: record.mimeType,
        sizeBytes: record.sizeBytes,
      };
    },

    async getPrivateFile(fileId) {
      const snap = await privateFilesCol.doc(String(fileId)).get();
      if (!snap.exists) return null;
      return { id: snap.id, ...snap.data() };
    },

    // ==================== PHASE 2 PART 2A: PURCHASING & CUSTODY ====================

    async getShoppingList() {
      const snap = await ordersCol.where('status', '==', 'مطلوب شراء').get();
      const orders = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((o) => Math.max(0, Number(o.qty || 0) - Number(o.purchasedQty || 0)) > 0);

      // FIFO sort: earliest shipBy -> earliest orderDate -> id
      orders.sort((a, b) => {
        const s = String(a.shipBy || '').localeCompare(String(b.shipBy || ''));
        if (s !== 0) return s;
        const d = String(a.orderDate || '').localeCompare(String(b.orderDate || ''));
        if (d !== 0) return d;
        return String(a.id).localeCompare(String(b.id));
      });

      const byAsin = new Map();
      for (const o of orders) {
        const remaining = Math.max(0, Number(o.qty || 0) - Number(o.purchasedQty || 0));
        if (!byAsin.has(o.asin)) {
          byAsin.set(o.asin, {
            asin: o.asin,
            nameAr: o.nameAr,
            nameEn: o.nameEn,
            amazonLink: o.amazonLink,
            imageColor: o.imageColor || pickOrderColor(o.asin),
            imageLabel: o.imageLabel || String(o.nameAr || o.asin).slice(0, 20),
            unitPriceEgp: Number(o.unitPriceEgp || 0),
            suggestedStore: o.suggestedStore || 'فتح الله — سموحة',
            earliestShipBy: o.shipBy,
            totalQty: 0,
            purchasedQty: 0,
            remainingQty: 0,
            opsNotesList: [],
            linkedOrders: [],
          });
        }
        const entry = byAsin.get(o.asin);
        entry.totalQty += Number(o.qty || 0);
        entry.purchasedQty += Number(o.purchasedQty || 0);
        entry.remainingQty += remaining;
        if (o.shipBy && (!entry.earliestShipBy || o.shipBy < entry.earliestShipBy)) {
          entry.earliestShipBy = o.shipBy;
        }
        if (o.opsNotes && !entry.opsNotesList.includes(o.opsNotes)) {
          entry.opsNotesList.push(o.opsNotes);
        }
        entry.linkedOrders.push({
          docId: o.id,
          orderId: o.orderId,
          qty: Number(o.qty || 0),
          purchasedQty: Number(o.purchasedQty || 0),
          remainingQty: remaining,
          shipBy: o.shipBy,
          orderDate: o.orderDate,
          version: Number(o.version || 1),
        });
      }

      const items = [...byAsin.values()]
        .map((it) => ({
          ...it,
          opsNotes: it.opsNotesList.join(' • '),
          linkedOrderIds: it.linkedOrders.map((lo) => lo.orderId),
        }))
        .sort((a, b) => String(a.earliestShipBy || '').localeCompare(String(b.earliestShipBy || '')));

      return {
        totalActiveOrders: orders.length,
        uniqueAsins: items.length,
        totalRemainingQty: items.reduce((acc, it) => acc + it.remainingQty, 0),
        items,
      };
    },

    /**
     * Transactional FIFO Purchase Confirmation (partial or full)
     * - Allocates qty across active `مطلوب شراء` orders for `asin` in strict FIFO order.
     * - Updates `purchasedQty` and transitions to `تم الشراء` when fully bought.
     * - Writes `ITEM_PURCHASE` record in `purchases_archive` with `costEgp: 0`
     *   (per SYSTEM_SPEC Rule 7: actual custody spend is calculated exclusively from `VISA-RECEIPT`).
     * - Idempotent via `opId` and fully reversible via `undoPurchase`.
     */
    async confirmPurchase({ asin, qty, storeName, branch, notes, opId, actor }) {
      const normalizedAsin = String(asin || '').trim().toUpperCase();
      const buyQty = Math.floor(Number(qty || 0));
      if (!normalizedAsin) {
        return { ok: false, statusCode: 400, message: 'يرجى تحديد رمز المنتج (ASIN)' };
      }
      if (!Number.isInteger(buyQty) || buyQty <= 0) {
        return { ok: false, statusCode: 400, message: 'الكمية المشتراة يجب أن تكون رقماً صحيحاً أكبر من صفر' };
      }

      const idemRef = opId ? idempotencyCol.doc(`BUY_${String(opId).slice(0, 100)}`) : null;

      return db.runTransaction(async (tx) => {
        if (idemRef) {
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists) {
            const existingId = idemSnap.data().purchaseId;
            const pSnap = existingId ? await tx.get(purchasesArchiveCol.doc(existingId)) : null;
            return {
              ok: true,
              duplicate: true,
              purchase: pSnap?.exists ? { id: pSnap.id, ...pSnap.data() } : null,
            };
          }
        }

        const ordersSnap = await tx.get(
          ordersCol.where('asin', '==', normalizedAsin).where('status', '==', 'مطلوب شراء')
        );
        const candidates = ordersSnap.docs
          .map((d) => ({ id: d.id, ref: d.ref, data: d.data() }))
          .filter((o) => Math.max(0, Number(o.data.qty || 0) - Number(o.data.purchasedQty || 0)) > 0);

        // Strict FIFO order
        candidates.sort((a, b) => {
          const s = String(a.data.shipBy || '').localeCompare(String(b.data.shipBy || ''));
          if (s !== 0) return s;
          const d = String(a.data.orderDate || '').localeCompare(String(b.data.orderDate || ''));
          if (d !== 0) return d;
          return String(a.id).localeCompare(String(b.id));
        });

        const totalRemaining = candidates.reduce(
          (sum, c) => sum + Math.max(0, Number(c.data.qty || 0) - Number(c.data.purchasedQty || 0)),
          0
        );

        if (totalRemaining <= 0) {
          return {
            ok: false,
            statusCode: 409,
            message: 'لا توجد كمية متبقية للشراء لهذا الصنف (ربما تم شراؤه بالفعل)',
          };
        }
        if (buyQty > totalRemaining) {
          return {
            ok: false,
            statusCode: 409,
            message: `الكمية المطلوبة (${buyQty}) أكبر من المتبقي في القائمة (${totalRemaining})`,
          };
        }

        const activeCustodySnap = await tx.get(
          custodyLedgerCol.where('status', '==', 'مفتوحة / جارية').limit(1)
        );
        const activeCustodyId = activeCustodySnap.empty ? '' : activeCustodySnap.docs[0].id;

        const now = nowIsoShort();
        let leftToAllocate = buyQty;
        const allocations = [];
        const updatedOrders = [];

        for (const c of candidates) {
          if (leftToAllocate <= 0) break;
          const prevPurchased = Number(c.data.purchasedQty || 0);
          const totalOrderQty = Number(c.data.qty || 0);
          const canTake = Math.min(leftToAllocate, totalOrderQty - prevPurchased);
          if (canTake <= 0) continue;

          const newPurchased = prevPurchased + canTake;
          const newStatus = newPurchased >= totalOrderQty ? 'تم الشراء' : 'مطلوب شراء';
          const updatedOrder = {
            ...c.data,
            id: c.id,
            purchasedQty: newPurchased,
            status: newStatus,
            version: Number(c.data.version || 1) + 1,
            lastUpdated: now,
          };

          tx.set(c.ref, updatedOrder);
          updatedOrders.push(updatedOrder);
          allocations.push({
            docId: c.id,
            orderId: c.data.orderId,
            allocatedQty: canTake,
            prevPurchasedQty: prevPurchased,
            newPurchasedQty: newPurchased,
            prevStatus: c.data.status,
            newStatus,
          });
          leftToAllocate -= canTake;
        }

        const purchaseId = `PUR-${Date.now().toString(36).toUpperCase()}-${Math.random()
          .toString(36)
          .slice(2, 5)
          .toUpperCase()}`;
        const sampleOrder = candidates[0].data;
        const purchaseRecord = {
          id: purchaseId,
          type: 'ITEM_PURCHASE',
          timestamp: now,
          epochMs: Date.now(),
          custodyId: activeCustodyId,
          asin: normalizedAsin,
          productName: sampleOrder.nameAr || sampleOrder.nameEn || normalizedAsin,
          qty: buyQty,
          linkedOrderIds: allocations.map((a) => a.orderId),
          allocations,
          costEgp: 0, // Actual spend is exclusively from VISA-RECEIPT per SYSTEM_SPEC Rule 7
          storeName: String(storeName || sampleOrder.suggestedStore || '').trim(),
          branch: String(branch || '').trim(),
          notes: String(notes || '').trim(),
          receiptFileId: '',
          purchasedBy: actor.email,
          purchasedByName: actor.name,
          undone: false,
          undoneBy: '',
          undoneAt: '',
        };

        tx.set(purchasesArchiveCol.doc(purchaseId), purchaseRecord);

        if (idemRef) {
          tx.set(idemRef, {
            opId: String(opId),
            purchaseId,
            actorEmail: actor.email,
            createdAt: now,
            epochMs: Date.now(),
          });
        }

        const auditId = makeAuditId();
        tx.set(auditCol.doc(auditId), {
          id: auditId,
          timestamp: now,
          epochMs: Date.now(),
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'متجر أمازون',
          action: 'PURCHASE_CONFIRMED',
          status: 'نجاح',
          summary: `تأكيد شراء ${buyQty} قطعة من ${normalizedAsin} (${purchaseRecord.productName}) — أوردرات: ${purchaseRecord.linkedOrderIds.join(', ')}`,
          targetId: purchaseId,
          changes: { asin: normalizedAsin, qty: buyQty, allocations, storeName: purchaseRecord.storeName },
        });

        return { ok: true, duplicate: false, purchase: purchaseRecord, updatedOrders };
      });
    },

    /**
     * Transactional Undo of an ITEM_PURCHASE
     */
    async undoPurchase({ purchaseId, opId, actor }) {
      const pid = String(purchaseId || '').trim();
      if (!pid) {
        return { ok: false, statusCode: 400, message: 'معرّف عملية الشراء غير صالح' };
      }

      const purchaseRef = purchasesArchiveCol.doc(pid);
      const idemRef = opId ? idempotencyCol.doc(`UNDO_BUY_${String(opId).slice(0, 100)}`) : null;

      return db.runTransaction(async (tx) => {
        if (idemRef) {
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists) {
            const pSnap = await tx.get(purchaseRef);
            return {
              ok: true,
              duplicate: true,
              purchase: pSnap.exists ? { id: pSnap.id, ...pSnap.data() } : null,
            };
          }
        }

        const pSnap = await tx.get(purchaseRef);
        if (!pSnap.exists) {
          return { ok: false, statusCode: 404, message: 'عملية الشراء غير موجودة' };
        }
        const purchase = { id: pSnap.id, ...pSnap.data() };
        if (purchase.type !== 'ITEM_PURCHASE') {
          return { ok: false, statusCode: 400, message: 'لا يمكن التراجع إلا عن عمليات شراء الأصناف' };
        }
        if (purchase.undone) {
          return { ok: false, statusCode: 409, message: 'تم التراجع عن عملية الشراء هذه مسبقاً' };
        }

        const allocations = Array.isArray(purchase.allocations) ? purchase.allocations : [];
        const orderSnaps = [];
        for (const alloc of allocations) {
          const ref = ordersCol.doc(alloc.docId);
          const snap = await tx.get(ref);
          if (!snap.exists) {
            return { ok: false, statusCode: 409, message: `تعذّر التراجع: الطلب ${alloc.orderId} غير موجود` };
          }
          const ord = snap.data();
          if (ord.status === 'تم الاستلام بالمخزن' || ord.status === 'ملغي') {
            return {
              ok: false,
              statusCode: 409,
              message: `تعذّر التراجع لأن الطلب ${alloc.orderId} انتقل بالفعل إلى «${ord.status}»`,
            };
          }
          if (Number(ord.purchasedQty || 0) < Number(alloc.allocatedQty || 0)) {
            return {
              ok: false,
              statusCode: 409,
              message: `تعذّر التراجع بسبب تغيّر الكمية المشتراة للطلب ${alloc.orderId}`,
            };
          }
          orderSnaps.push({ ref, ord, alloc });
        }

        const now = nowIsoShort();
        for (const { ref, ord, alloc } of orderSnaps) {
          const revertedQty = Math.max(0, Number(ord.purchasedQty || 0) - Number(alloc.allocatedQty || 0));
          tx.set(ref, {
            ...ord,
            purchasedQty: revertedQty,
            status: 'مطلوب شراء',
            version: Number(ord.version || 1) + 1,
            lastUpdated: now,
          });
        }

        const updatedPurchase = {
          ...purchase,
          undone: true,
          undoneBy: actor.email,
          undoneByName: actor.name,
          undoneAt: now,
        };
        tx.set(purchaseRef, updatedPurchase);

        if (idemRef) {
          tx.set(idemRef, {
            opId: String(opId),
            purchaseId: pid,
            actorEmail: actor.email,
            createdAt: now,
            epochMs: Date.now(),
          });
        }

        const auditId = makeAuditId();
        tx.set(auditCol.doc(auditId), {
          id: auditId,
          timestamp: now,
          epochMs: Date.now(),
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'متجر أمازون',
          action: 'PURCHASE_UNDONE',
          status: 'نجاح',
          summary: `تراجع عن شراء ${purchase.qty} قطعة من ${purchase.asin} (${purchase.productName}) وإعادتها إلى قائمة المشتريات`,
          targetId: pid,
          changes: { allocations },
        });

        return { ok: true, duplicate: false, purchase: updatedPurchase };
      });
    },

    /**
     * Transactional Visa Receipts Round Submission
     * - Writes `VISA-RECEIPT` entries into `purchases_archive` with PRIVATE receiptFileId.
     * - Deducts ONLY `VISA-RECEIPT` amounts from the active open custody (SYSTEM_SPEC Rule 7).
     */
    async submitVisaReceiptsRound({ receipts, opId, actor }) {
      if (!Array.isArray(receipts) || receipts.length === 0) {
        return { ok: false, statusCode: 400, message: 'يرجى إضافة ريسيت واحد على الأقل لتقفيل الجولة' };
      }

      const validatedReceipts = [];
      for (let i = 0; i < receipts.length; i++) {
        const r = receipts[i];
        const amount = round2(Number(r.amount || 0));
        if (!Number.isFinite(amount) || amount <= 0) {
          return {
            ok: false,
            statusCode: 400,
            message: `قيمة الريسيت رقم ${i + 1} يجب أن تكون أكبر من صفر`,
          };
        }
        validatedReceipts.push({
          amount,
          storeName: String(r.storeName || 'سوبر ماركت').trim(),
          branch: String(r.branch || '').trim(),
          notes: String(r.notes || '').trim(),
          receiptFileId: String(r.receiptFileId || '').trim(),
        });
      }

      const idemRef = opId ? idempotencyCol.doc(`VISA_${String(opId).slice(0, 100)}`) : null;

      return db.runTransaction(async (tx) => {
        if (idemRef) {
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists) {
            const activeSnap = await tx.get(
              custodyLedgerCol.where('status', '==', 'مفتوحة / جارية').limit(1)
            );
            return {
              ok: true,
              duplicate: true,
              roundId: idemSnap.data().roundId,
              custody: activeSnap.empty ? null : { id: activeSnap.docs[0].id, ...activeSnap.docs[0].data() },
              entries: [],
            };
          }
        }

        const activeSnap = await tx.get(
          custodyLedgerCol.where('status', '==', 'مفتوحة / جارية').limit(1)
        );
        if (activeSnap.empty) {
          return {
            ok: false,
            statusCode: 409,
            message: 'لا توجد عهدة مفتوحة حالياً — يرجى شحن عهدة جديدة من الإدارة أولاً',
          };
        }

        const custodyDoc = activeSnap.docs[0];
        const custody = { id: custodyDoc.id, ...custodyDoc.data() };
        const now = nowIsoShort();
        const roundId = `RND-${now.slice(0, 10).replace(/-/g, '')}-${Date.now().toString(36).slice(-4).toUpperCase()}`;

        let roundTotal = 0;
        const createdEntries = [];
        const baseEpoch = Date.now();

        for (let idx = 0; idx < validatedReceipts.length; idx++) {
          const r = validatedReceipts[idx];
          roundTotal = round2(roundTotal + r.amount);
          const entryId = `VR-${baseEpoch.toString(36).toUpperCase()}-${idx + 1}`;
          const entry = {
            id: entryId,
            type: 'VISA-RECEIPT',
            timestamp: now,
            epochMs: baseEpoch + idx,
            custodyId: custody.id,
            asin: 'VISA-RECEIPT',
            productName: `ريسيت جولة شراء — ${r.storeName}${r.branch ? ` (${r.branch})` : ''}`,
            qty: 1,
            linkedOrderIds: [roundId],
            roundId,
            costEgp: r.amount,
            storeName: r.storeName,
            branch: r.branch,
            notes: r.notes,
            receiptFileId: r.receiptFileId,
            purchasedBy: actor.email,
            purchasedByName: actor.name,
            undone: false,
          };
          tx.set(purchasesArchiveCol.doc(entryId), entry);
          createdEntries.push(entry);
        }

        const newTotalPurchases = round2(Number(custody.totalPurchases || 0) + roundTotal);
        const newRemaining = round2(
          Number(custody.cashReceived || 0) - newTotalPurchases - Number(custody.extraExpenses || 0)
        );
        const updatedCustody = {
          ...custody,
          totalPurchases: newTotalPurchases,
          remainingBalance: newRemaining,
          updatedAt: now,
        };
        tx.set(custodyDoc.ref, updatedCustody);

        if (idemRef) {
          tx.set(idemRef, {
            opId: String(opId),
            roundId,
            custodyId: custody.id,
            roundTotal,
            actorEmail: actor.email,
            createdAt: now,
            epochMs: Date.now(),
          });
        }

        const auditId = makeAuditId();
        tx.set(auditCol.doc(auditId), {
          id: auditId,
          timestamp: now,
          epochMs: Date.now(),
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'متجر أمازون',
          action: 'VISA_ROUND_SUBMITTED',
          status: 'نجاح',
          summary: `تقفيل جولة مشتريات (${roundId}) بعدد ${validatedReceipts.length} ريسيت بقيمة ${roundTotal.toFixed(2)} ج.م — المتبقي بالعهدة ${custody.id}: ${newRemaining.toFixed(2)} ج.م`,
          targetId: custody.id,
          changes: { roundId, receiptCount: validatedReceipts.length, roundTotal, newRemaining },
        });

        return {
          ok: true,
          duplicate: false,
          roundId,
          roundTotal,
          custody: updatedCustody,
          entries: createdEntries,
        };
      });
    },

    async listPurchasesArchive({ limit = 100, type = 'ALL', custodyId = '' } = {}) {
      const snap = await purchasesArchiveCol.orderBy('epochMs', 'desc').limit(limit).get();
      let items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (type && type !== 'ALL') {
        items = items.filter((it) => it.type === type);
      }
      if (custodyId) {
        items = items.filter((it) => it.custodyId === custodyId);
      }
      return items;
    },

    async getCustodyOverview() {
      const [ledgerSnap, topupsSnap, archiveSnap] = await Promise.all([
        custodyLedgerCol.orderBy('epochMs', 'desc').limit(50).get(),
        custodyTopupsCol.orderBy('epochMs', 'desc').limit(80).get(),
        purchasesArchiveCol.orderBy('epochMs', 'desc').limit(120).get(),
      ]);
      const ledger = ledgerSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const activeCustody = ledger.find((c) => c.status === 'مفتوحة / جارية') || null;
      const topups = topupsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const purchasesArchive = archiveSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

      return {
        activeCustody,
        ledger,
        topups,
        purchasesArchive,
        paymentMethods: PAYMENT_METHODS,
      };
    },

    /**
     * Transactional Custody Top-Up with Automatic Rollover (SYSTEM_SPEC Rule 7):
     * - Closes the currently open custody (`تمت التسوية`)
     * - Carries over `previousAvailable = cashReceived - totalPurchases - extraExpenses`
     * - Opens a new custody `CST-YYYYMMDD-N` with `cashReceived = previousAvailable + addedAmount`
     * - Records top-up in `custody_topups` with PRIVATE `proofFileId`
     */
    async topUpCustody({ amount, method, runnerName, notes, proofFileId, opId, actor }) {
      const addedAmount = round2(Number(amount || 0));
      if (!Number.isFinite(addedAmount) || addedAmount <= 0) {
        return { ok: false, statusCode: 400, message: 'مبلغ شحن العهدة يجب أن يكون أكبر من صفر' };
      }
      if (!PAYMENT_METHODS.includes(method)) {
        return {
          ok: false,
          statusCode: 400,
          message: `طريقة الدفع غير معتمدة — الطرق القياسية فقط: ${PAYMENT_METHODS.join('، ')}`,
        };
      }

      const idemRef = opId ? idempotencyCol.doc(`TOPUP_${String(opId).slice(0, 100)}`) : null;

      return db.runTransaction(async (tx) => {
        if (idemRef) {
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists) {
            const newId = idemSnap.data().custodyId;
            const cSnap = newId ? await tx.get(custodyLedgerCol.doc(newId)) : null;
            return {
              ok: true,
              duplicate: true,
              custody: cSnap?.exists ? { id: cSnap.id, ...cSnap.data() } : null,
            };
          }
        }

        const ledgerSnap = await tx.get(custodyLedgerCol);
        const allCustodies = ledgerSnap.docs.map((d) => ({
          id: d.id,
          ref: d.ref,
          data: d.data(),
        }));
        const openCustody = allCustodies.find((c) => c.data.status === 'مفتوحة / جارية') || null;

        const now = nowIsoShort();
        const ymd = now.slice(0, 10).replace(/-/g, '');
        const todayPrefix = `CST-${ymd}-`;
        const todaySeq =
          allCustodies.filter((c) => String(c.id).startsWith(todayPrefix)).length + 1;
        const newCustodyId = `${todayPrefix}${todaySeq}`;

        let previousAvailable = 0;
        let previousCustodyId = '';
        if (openCustody) {
          previousCustodyId = openCustody.id;
          previousAvailable = round2(
            Number(openCustody.data.cashReceived || 0) -
              Number(openCustody.data.totalPurchases || 0) -
              Number(openCustody.data.extraExpenses || 0)
          );
          tx.set(openCustody.ref, {
            ...openCustody.data,
            remainingBalance: previousAvailable,
            status: 'تمت التسوية',
            settledAt: now,
            settledBy: actor.name,
            closedReason: `ترحيل تلقائي للرصيد (${previousAvailable.toFixed(2)} ج.م) إلى ${newCustodyId}`,
            updatedAt: now,
          });
        }

        const newCashReceived = round2(previousAvailable + addedAmount);
        const resolvedRunner =
          String(runnerName || '').trim() ||
          openCustody?.data?.runnerName ||
          'كريم حسن (مسئول المشتريات)';

        const newCustody = {
          id: newCustodyId,
          date: now.slice(0, 10),
          runnerName: resolvedRunner,
          carriedOverBalance: previousAvailable,
          addedAmount,
          cashReceived: newCashReceived,
          totalPurchases: 0,
          extraExpenses: 0,
          remainingBalance: newCashReceived,
          status: 'مفتوحة / جارية',
          notes: String(notes || '').trim(),
          previousCustodyId,
          createdAt: now,
          updatedAt: now,
          epochMs: Date.now(),
          settledAt: '',
          settledBy: '',
        };
        tx.set(custodyLedgerCol.doc(newCustodyId), newCustody);

        const topupId = `TOP-${Date.now().toString(36).toUpperCase()}-${Math.random()
          .toString(36)
          .slice(2, 5)
          .toUpperCase()}`;
        const topupRecord = {
          id: topupId,
          transferDate: now,
          epochMs: Date.now(),
          custodyId: newCustodyId,
          previousCustodyId,
          carriedOverBalance: previousAvailable,
          amount: addedAmount,
          newCashReceived,
          method,
          proofFileId: String(proofFileId || '').trim(),
          addedBy: actor.email,
          addedByName: actor.name,
          notes: String(notes || '').trim(),
        };
        tx.set(custodyTopupsCol.doc(topupId), topupRecord);

        if (idemRef) {
          tx.set(idemRef, {
            opId: String(opId),
            custodyId: newCustodyId,
            topupId,
            actorEmail: actor.email,
            createdAt: now,
            epochMs: Date.now(),
          });
        }

        const auditId = makeAuditId();
        tx.set(auditCol.doc(auditId), {
          id: auditId,
          timestamp: now,
          epochMs: Date.now(),
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'متجر أمازون',
          action: 'CUSTODY_TOPUP_ROLLOVER',
          status: 'نجاح',
          summary: `شحن عهدة جديدة ${newCustodyId} بمبلغ ${addedAmount.toFixed(2)} ج.م (${method}) + رصيد مرحّل ${previousAvailable.toFixed(2)} ج.م = ${newCashReceived.toFixed(2)} ج.م`,
          targetId: newCustodyId,
          changes: {
            previousCustodyId,
            previousAvailable,
            addedAmount,
            newCashReceived,
            method,
          },
        });

        return {
          ok: true,
          duplicate: false,
          custody: newCustody,
          topup: topupRecord,
          previousCustodyId,
          previousAvailable,
        };
      });
    },

    async addCustodyExtraExpense({ amount, reason, receiptFileId, opId, actor }) {
      const expenseAmount = round2(Number(amount || 0));
      const cleanReason = String(reason || '').trim();
      if (!Number.isFinite(expenseAmount) || expenseAmount <= 0) {
        return { ok: false, statusCode: 400, message: 'قيمة المصروف الإضافي يجب أن تكون أكبر من صفر' };
      }
      if (cleanReason.length < 2) {
        return { ok: false, statusCode: 400, message: 'يرجى كتابة سبب المصروف الإضافي' };
      }

      const idemRef = opId ? idempotencyCol.doc(`EXP_${String(opId).slice(0, 100)}`) : null;

      return db.runTransaction(async (tx) => {
        if (idemRef) {
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists) {
            const activeSnap = await tx.get(
              custodyLedgerCol.where('status', '==', 'مفتوحة / جارية').limit(1)
            );
            return {
              ok: true,
              duplicate: true,
              custody: activeSnap.empty ? null : { id: activeSnap.docs[0].id, ...activeSnap.docs[0].data() },
            };
          }
        }

        const activeSnap = await tx.get(
          custodyLedgerCol.where('status', '==', 'مفتوحة / جارية').limit(1)
        );
        if (activeSnap.empty) {
          return { ok: false, statusCode: 409, message: 'لا توجد عهدة مفتوحة حالياً' };
        }

        const custodyDoc = activeSnap.docs[0];
        const custody = { id: custodyDoc.id, ...custodyDoc.data() };
        const now = nowIsoShort();
        const newExtra = round2(Number(custody.extraExpenses || 0) + expenseAmount);
        const newRemaining = round2(
          Number(custody.cashReceived || 0) - Number(custody.totalPurchases || 0) - newExtra
        );

        const updatedCustody = {
          ...custody,
          extraExpenses: newExtra,
          remainingBalance: newRemaining,
          updatedAt: now,
        };
        tx.set(custodyDoc.ref, updatedCustody);

        const entryId = `EXP-${Date.now().toString(36).toUpperCase()}-${Math.random()
          .toString(36)
          .slice(2, 5)
          .toUpperCase()}`;
        const entry = {
          id: entryId,
          type: 'EXTRA_EXPENSE',
          timestamp: now,
          epochMs: Date.now(),
          custodyId: custody.id,
          asin: 'EXTRA-EXPENSE',
          productName: `مصروف إضافي: ${cleanReason}`,
          qty: 1,
          linkedOrderIds: [],
          costEgp: expenseAmount,
          storeName: '',
          branch: '',
          notes: cleanReason,
          receiptFileId: String(receiptFileId || '').trim(),
          purchasedBy: actor.email,
          purchasedByName: actor.name,
          undone: false,
        };
        tx.set(purchasesArchiveCol.doc(entryId), entry);

        if (idemRef) {
          tx.set(idemRef, {
            opId: String(opId),
            entryId,
            custodyId: custody.id,
            createdAt: now,
            epochMs: Date.now(),
          });
        }

        const auditId = makeAuditId();
        tx.set(auditCol.doc(auditId), {
          id: auditId,
          timestamp: now,
          epochMs: Date.now(),
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'متجر أمازون',
          action: 'CUSTODY_EXTRA_EXPENSE',
          status: 'نجاح',
          summary: `تسجيل مصروف إضافي ${expenseAmount.toFixed(2)} ج.م على العهدة ${custody.id} (${cleanReason})`,
          targetId: custody.id,
          changes: { amount: expenseAmount, reason: cleanReason, newRemaining },
        });

        return { ok: true, duplicate: false, custody: updatedCustody, entry };
      });
    },

    async settleActiveCustody({ notes, opId, actor }) {
      const idemRef = opId ? idempotencyCol.doc(`SETTLE_${String(opId).slice(0, 100)}`) : null;
      return db.runTransaction(async (tx) => {
        if (idemRef) {
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists) {
            return { ok: true, duplicate: true, custodyId: idemSnap.data().custodyId };
          }
        }
        const activeSnap = await tx.get(
          custodyLedgerCol.where('status', '==', 'مفتوحة / جارية').limit(1)
        );
        if (activeSnap.empty) {
          return { ok: false, statusCode: 409, message: 'لا توجد عهدة مفتوحة لتسويتها' };
        }
        const doc = activeSnap.docs[0];
        const cur = { id: doc.id, ...doc.data() };
        const now = nowIsoShort();
        const finalRemaining = round2(
          Number(cur.cashReceived || 0) - Number(cur.totalPurchases || 0) - Number(cur.extraExpenses || 0)
        );
        const settled = {
          ...cur,
          remainingBalance: finalRemaining,
          status: 'تمت التسوية',
          settledAt: now,
          settledBy: actor.name,
          notes: notes ? `${cur.notes ? `${cur.notes} — ` : ''}${String(notes).trim()}` : cur.notes,
          updatedAt: now,
        };
        tx.set(doc.ref, settled);
        if (idemRef) {
          tx.set(idemRef, { opId: String(opId), custodyId: cur.id, createdAt: now, epochMs: Date.now() });
        }
        const auditId = makeAuditId();
        tx.set(auditCol.doc(auditId), {
          id: auditId,
          timestamp: now,
          epochMs: Date.now(),
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'متجر أمازون',
          action: 'CUSTODY_SETTLED',
          status: 'نجاح',
          summary: `تسوية وإغلاق العهدة ${cur.id} — صافي الرصيد النهائي: ${finalRemaining.toFixed(2)} ج.م`,
          targetId: cur.id,
          changes: { finalRemaining, notes: String(notes || '') },
        });
        return { ok: true, duplicate: false, custody: settled };
      });
    },
  };
}
