import {
  ALL_PERMISSION_KEYS,
  DEFAULT_ROLES,
  FOUNDER_EMAIL,
  sanitizePermissions,
} from '../constants.mjs';

function nowIsoShort() {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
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

export function createFirestoreRepository({ db, auth, isEmulator }) {
  const rolesCol = db.collection('roles');
  const usersCol = db.collection('users');
  const settingsDoc = db.collection('settings').doc('system');
  const auditCol = db.collection('audit_logs');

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
  };
}
