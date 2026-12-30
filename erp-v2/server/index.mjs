import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import {
  ALL_PERMISSION_KEYS,
  FOUNDER_EMAIL,
  OPS_DECISION_STATUSES,
  PERMISSION_CATALOG,
  USER_STATUSES,
  sanitizePermissions,
} from './constants.mjs';
import { initFirebaseAdmin } from './firebase.mjs';
import { createFirestoreRepository } from './store/firestoreRepo.mjs';
import { parseAmazonOrderEmail } from './services/orderEmailParser.mjs';
import { SANITIZED_SAMPLE_ORDER_EMAILS } from './fixtures/sampleOrderEmails.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

function tryServeStatic(pathname, res, headOnly = false) {
  if (!fs.existsSync(DIST_DIR)) return false;
  const rel = pathname === '/' ? '/index.html' : pathname;
  const safePath = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, '');
  let fullPath = path.join(DIST_DIR, safePath);
  if (!fullPath.startsWith(DIST_DIR)) return false;
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    fullPath = path.join(DIST_DIR, 'index.html');
  }
  if (!fs.existsSync(fullPath)) return false;
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
  });
  if (headOnly) {
    res.end();
  } else {
    fs.createReadStream(fullPath).pipe(res);
  }
  return true;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS',
    Vary: 'Origin',
  };
}

function sendJson(req, res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...corsHeaders(req),
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('حجم الطلب يتجاوز الحد المسموح'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('صيغة البيانات غير صالحة'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

export async function createErpServer() {
  const fb = initFirebaseAdmin();
  const repo = createFirestoreRepository(fb);
  await repo.ensureSeeded();

  /**
   * Real Firebase Auth ID Token verification on EVERY /api/* request.
   * No dev header bypass exists anywhere in the codebase.
   */
  async function authenticate(req, res) {
    const authHeader = String(req.headers.authorization || '');
    if (!authHeader.startsWith('Bearer ')) {
      sendJson(req, res, 401, { success: false, message: 'يرجى تسجيل الدخول أولاً' });
      return null;
    }

    const idToken = authHeader.slice(7).trim();
    if (!idToken) {
      sendJson(req, res, 401, { success: false, message: 'رمز الجلسة غير صالح' });
      return null;
    }

    let decoded;
    try {
      decoded = await fb.auth.verifyIdToken(idToken);
    } catch {
      sendJson(req, res, 401, {
        success: false,
        message: 'انتهت جلسة الدخول أو الرمز غير صالح — يرجى إعادة تسجيل الدخول',
      });
      return null;
    }

    const email = String(decoded.email || '').trim().toLowerCase();
    if (!email) {
      sendJson(req, res, 403, { success: false, message: 'الحساب لا يحتوي على بريد إلكتروني موثق' });
      return null;
    }

    const user = await repo.findUserByEmail(email);
    if (!user) {
      await repo.appendAudit({
        actorEmail: email,
        actorName: decoded.name || 'مستخدم غير مسجل',
        actorRole: 'GUEST',
        division: 'الإدارة',
        action: 'AUTH_UNKNOWN_USER',
        status: 'مرفوض',
        summary: `محاولة دخول بحساب غير مسجل في النظام: ${email}`,
        targetId: req.url,
      });
      sendJson(req, res, 403, { success: false, message: 'هذا الحساب غير مصرح له بالدخول للنظام' });
      return null;
    }

    if (user.status !== 'نشط') {
      await repo.appendAudit({
        actorEmail: user.email,
        actorName: user.name,
        actorRole: user.teamCode,
        division: 'الإدارة',
        action: 'AUTH_BLOCKED_SUSPENDED',
        status: 'مرفوض',
        summary: `تم منع الحساب الموقوف (${user.email}) من تنفيذ الطلب ${req.method} ${req.url}`,
        targetId: req.url,
      });
      sendJson(req, res, 403, { success: false, message: 'هذا الحساب موقوف ولا يملك صلاحية الوصول' });
      return null;
    }

    return user;
  }

  /** Server-side RBAC check on EVERY protected endpoint */
  async function requirePerm(user, permKey, req, res) {
    const perms = user.effectivePermissions || [];
    if (perms.includes('admin') || perms.includes(permKey)) {
      return true;
    }
    await repo.appendAudit({
      actorEmail: user.email,
      actorName: user.name,
      actorRole: user.teamCode,
      division: 'الإدارة',
      action: 'ACCESS_DENIED',
      status: 'مرفوض',
      summary: `رفض وصول بدون صلاحية (${permKey}) إلى ${req.method} ${req.url}`,
      targetId: req.url,
    });
    sendJson(req, res, 403, {
      success: false,
      message: 'لا تملك الصلاحية المطلوبة لتنفيذ هذا الإجراء',
    });
    return false;
  }

  async function requireAnyPerm(user, permKeys, req, res) {
    const perms = user.effectivePermissions || [];
    if (perms.includes('admin') || permKeys.some((k) => perms.includes(k))) {
      return true;
    }
    await repo.appendAudit({
      actorEmail: user.email,
      actorName: user.name,
      actorRole: user.teamCode,
      division: 'الإدارة',
      action: 'ACCESS_DENIED',
      status: 'مرفوض',
      summary: `رفض وصول بدون صلاحية (${permKeys.join(' | ')}) إلى ${req.method} ${req.url}`,
      targetId: req.url,
    });
    sendJson(req, res, 403, {
      success: false,
      message: 'لا تملك الصلاحية المطلوبة لتنفيذ هذا الإجراء',
    });
    return false;
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const { pathname, searchParams } = url;
      const method = req.method || 'GET';

      if (method === 'OPTIONS') {
        res.writeHead(204, corsHeaders(req));
        res.end();
        return;
      }

      if (pathname === '/api/health' && method === 'GET') {
        return sendJson(req, res, 200, {
          success: true,
          status: 'ok',
          phase: 1,
          storage: fb.isEmulator ? 'firestore-emulator' : 'firestore',
          auth: fb.isEmulator ? 'firebase-auth-emulator' : 'firebase-auth',
          time: new Date().toISOString(),
        });
      }

      if (!pathname.startsWith('/api/')) {
        if ((method === 'GET' || method === 'HEAD') && tryServeStatic(pathname, res, method === 'HEAD')) return;
        return sendJson(req, res, 404, { success: false, message: 'المسار غير موجود' });
      }

      const actor = await authenticate(req, res);
      if (!actor) return;

      // GET /api/me
      if (pathname === '/api/me' && method === 'GET') {
        const settings = await repo.getSettings();
        return sendJson(req, res, 200, {
          success: true,
          data: {
            user: actor,
            settings,
            permissionCatalog: PERMISSION_CATALOG,
          },
        });
      }

      // GET /api/admin/users
      if (pathname === '/api/admin/users' && method === 'GET') {
        if (!(await requirePerm(actor, 'admin', req, res))) return;
        const users = await repo.listUsers();
        return sendJson(req, res, 200, { success: true, data: { users } });
      }

      // POST /api/admin/users
      if (pathname === '/api/admin/users' && method === 'POST') {
        if (!(await requirePerm(actor, 'admin', req, res))) return;
        const body = await readJsonBody(req);
        const email = String(body.email || '').trim().toLowerCase();
        const name = String(body.name || '').trim();
        const teamCode = String(body.teamCode || '').trim();
        const status = body.status ? String(body.status) : 'نشط';

        if (!EMAIL_RE.test(email)) {
          return sendJson(req, res, 400, { success: false, message: 'يرجى إدخال بريد إلكتروني صحيح' });
        }
        if (name.length < 2) {
          return sendJson(req, res, 400, {
            success: false,
            message: 'يرجى إدخال اسم المستخدم (حرفان على الأقل)',
          });
        }
        const roleObj = await repo.getRole(teamCode);
        if (!roleObj) {
          return sendJson(req, res, 400, { success: false, message: 'الفريق المحدد غير صالح' });
        }
        if (!USER_STATUSES.includes(status)) {
          return sendJson(req, res, 400, {
            success: false,
            message: 'حالة المستخدم يجب أن تكون نشط أو موقوف',
          });
        }
        const dup = await repo.findUserByEmail(email);
        if (dup) {
          return sendJson(req, res, 409, {
            success: false,
            message: 'يوجد مستخدم مسجل بهذا البريد مسبقاً',
          });
        }

        const created = await repo.createUser({
          email,
          name,
          teamCode,
          status,
          phone: body.phone,
          notes: body.notes,
          password: body.password,
          customPermissions: Array.isArray(body.customPermissions)
            ? sanitizePermissions(body.customPermissions)
            : null,
        });

        await repo.appendAudit({
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'الإدارة',
          action: 'USER_CREATED',
          status: 'نجاح',
          summary: `إنشاء مستخدم جديد: ${created.name} (${created.email}) ضمن فريق ${created.teamName}`,
          targetId: created.id,
          changes: {
            after: { email: created.email, teamCode: created.teamCode, status: created.status },
          },
        });

        return sendJson(req, res, 201, { success: true, data: { user: created } });
      }

      // PATCH /api/admin/users/:id
      const userMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
      if (userMatch && method === 'PATCH') {
        if (!(await requirePerm(actor, 'admin', req, res))) return;
        const targetId = decodeURIComponent(userMatch[1]);
        const target = await repo.findUserById(targetId);
        if (!target) {
          return sendJson(req, res, 404, { success: false, message: 'المستخدم غير موجود' });
        }

        const body = await readJsonBody(req);
        const isFounder = target.email.toLowerCase() === FOUNDER_EMAIL.toLowerCase();

        if (body.status !== undefined && !USER_STATUSES.includes(body.status)) {
          return sendJson(req, res, 400, { success: false, message: 'حالة الحساب غير صالحة' });
        }
        if (isFounder && body.status === 'موقوف') {
          return sendJson(req, res, 400, {
            success: false,
            message: 'لا يمكن إيقاف الحساب المؤسس للنظام',
          });
        }
        if (target.id === actor.id && body.status === 'موقوف') {
          return sendJson(req, res, 400, {
            success: false,
            message: 'لا يمكنك إيقاف حسابك الحالي',
          });
        }
        if (body.teamCode !== undefined) {
          const roleObj = await repo.getRole(String(body.teamCode));
          if (!roleObj) {
            return sendJson(req, res, 400, { success: false, message: 'الفريق المحدد غير صالح' });
          }
          if (isFounder && body.teamCode !== 'ADMIN') {
            return sendJson(req, res, 400, {
              success: false,
              message: 'لا يمكن سحب صلاحية الإدارة من الحساب المؤسس',
            });
          }
        }

        const beforeSnapshot = {
          name: target.name,
          teamCode: target.teamCode,
          status: target.status,
          customPermissions: target.customPermissions,
        };

        const updated = await repo.updateUser(targetId, {
          name: body.name,
          teamCode: body.teamCode,
          status: body.status,
          phone: body.phone,
          notes: body.notes,
          customPermissions:
            body.customPermissions === null
              ? null
              : Array.isArray(body.customPermissions)
              ? sanitizePermissions(body.customPermissions)
              : undefined,
        });

        await repo.appendAudit({
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'الإدارة',
          action:
            beforeSnapshot.status !== updated.status ? 'USER_STATUS_CHANGED' : 'USER_UPDATED',
          status: 'نجاح',
          summary:
            beforeSnapshot.status !== updated.status
              ? `تغيير حالة ${updated.name} (${updated.email}) من «${beforeSnapshot.status}» إلى «${updated.status}»`
              : `تحديث بيانات وصلاحيات المستخدم ${updated.name} (${updated.email})`,
          targetId: updated.id,
          changes: {
            before: beforeSnapshot,
            after: {
              name: updated.name,
              teamCode: updated.teamCode,
              status: updated.status,
              customPermissions: updated.customPermissions,
            },
          },
        });

        return sendJson(req, res, 200, { success: true, data: { user: updated } });
      }

      // GET /api/admin/roles
      if (pathname === '/api/admin/roles' && method === 'GET') {
        if (!(await requirePerm(actor, 'admin', req, res))) return;
        const roles = await repo.listRoles();
        return sendJson(req, res, 200, {
          success: true,
          data: { roles, permissionCatalog: PERMISSION_CATALOG },
        });
      }

      // PUT /api/admin/roles/:code
      const roleMatch = pathname.match(/^\/api\/admin\/roles\/([^/]+)$/);
      if (roleMatch && method === 'PUT') {
        if (!(await requirePerm(actor, 'admin', req, res))) return;
        const code = decodeURIComponent(roleMatch[1]);
        const existing = await repo.getRole(code);
        if (!existing) {
          return sendJson(req, res, 404, { success: false, message: 'الفريق غير موجود' });
        }
        const body = await readJsonBody(req);
        if (!Array.isArray(body.permissions)) {
          return sendJson(req, res, 400, { success: false, message: 'قائمة الصلاحيات غير صالحة' });
        }
        const sanitized = sanitizePermissions(body.permissions);
        if (code === 'ADMIN' && !sanitized.includes('admin')) {
          return sendJson(req, res, 400, {
            success: false,
            message: 'لا يمكن إزالة صلاحية الإدارة العامة من فريق ADMIN',
          });
        }

        const updated = await repo.updateRole(code, {
          name: body.name,
          permissions: sanitized,
        });

        await repo.appendAudit({
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'الإدارة',
          action: 'ROLE_UPDATED',
          status: 'نجاح',
          summary: `تحديث صلاحيات فريق ${updated.name} (${updated.code}) — ${updated.permissions.length}/${ALL_PERMISSION_KEYS.length}`,
          targetId: updated.code,
          changes: {
            before: { permissions: existing.permissions },
            after: { permissions: updated.permissions },
          },
        });

        return sendJson(req, res, 200, { success: true, data: { role: updated } });
      }

      // GET & PATCH /api/admin/settings
      if (pathname === '/api/admin/settings' && method === 'GET') {
        if (!(await requirePerm(actor, 'admin', req, res))) return;
        const settings = await repo.getSettings();
        return sendJson(req, res, 200, { success: true, data: { settings } });
      }

      if (pathname === '/api/admin/settings' && method === 'PATCH') {
        if (!(await requirePerm(actor, 'admin', req, res))) return;
        const body = await readJsonBody(req);
        const before = await repo.getSettings();
        const updated = await repo.updateSettings(body, actor.email);

        await repo.appendAudit({
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'الإدارة',
          action: 'SETTINGS_UPDATED',
          status: 'نجاح',
          summary: `تحديث إعدادات النظام — المسؤول الافتراضي للمهام: ${updated.defaultTaskAssignee}`,
          targetId: 'system_settings',
          changes: { before, after: updated },
        });

        return sendJson(req, res, 200, { success: true, data: { settings: updated } });
      }

      // GET /api/admin/audit (Immutable read-only)
      if (pathname === '/api/admin/audit' && method === 'GET') {
        if (!(await requirePerm(actor, 'admin', req, res))) return;
        const logs = await repo.listAudit({
          division: searchParams.get('division') || 'ALL',
          status: searchParams.get('status') || 'ALL',
          action: searchParams.get('action') || 'ALL',
          q: searchParams.get('q') || '',
        });
        return sendJson(req, res, 200, { success: true, data: { logs, total: logs.length } });
      }

      // ==================== PHASE 2 PART 1: AMAZON ORDERS & OPS DECISIONS ====================

      // GET /api/amazon/orders
      if (pathname === '/api/amazon/orders' && method === 'GET') {
        if (!(await requirePerm(actor, 'div_amazon_store', req, res))) return;
        const orders = await repo.listOrders();
        return sendJson(req, res, 200, { success: true, data: { orders, total: orders.length } });
      }

      // GET /api/amazon/orders/review-queue (Needs Review emails — never silently ignored)
      if (pathname === '/api/amazon/orders/review-queue' && method === 'GET') {
        if (!(await requirePerm(actor, 'ops', req, res))) return;
        const statusFilter = searchParams.get('status') || 'يحتاج مراجعة';
        const items = await repo.listReviewQueue(statusFilter);
        return sendJson(req, res, 200, { success: true, data: { items, total: items.length } });
      }

      // POST /api/amazon/orders/review-queue/:id/resolve
      const resolveReviewMatch = pathname.match(/^\/api\/amazon\/orders\/review-queue\/([^/]+)\/resolve$/);
      if (resolveReviewMatch && method === 'POST') {
        if (!(await requirePerm(actor, 'ops', req, res))) return;
        const revId = decodeURIComponent(resolveReviewMatch[1]);
        const updated = await repo.resolveReviewQueueItem(revId, actor);
        if (!updated) {
          return sendJson(req, res, 404, { success: false, message: 'عنصر المراجعة غير موجود' });
        }
        await repo.appendAudit({
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'متجر أمازون',
          action: 'ORDER_REVIEW_RESOLVED',
          status: 'نجاح',
          summary: `إغلاق عنصر المراجعة ${revId} (${updated.subject})`,
          targetId: revId,
        });
        return sendJson(req, res, 200, { success: true, data: { item: updated } });
      }

      // POST /api/amazon/orders/ingest-samples (sanitized local emails only — NEVER touches live Gmail)
      if (pathname === '/api/amazon/orders/ingest-samples' && method === 'POST') {
        if (!(await requirePerm(actor, 'ops', req, res))) return;
        const body = await readJsonBody(req);
        const emails =
          Array.isArray(body.emails) && body.emails.length > 0
            ? body.emails
            : SANITIZED_SAMPLE_ORDER_EMAILS;

        const allItems = [];
        const queuedForReview = [];

        for (const em of emails) {
          const parsed = parseAmazonOrderEmail(em);
          if (parsed.valid && parsed.items.length > 0) {
            allItems.push(...parsed.items);
          }
          // NEVER ignore any email that wasn't 100% parsed!
          if (!parsed.valid || parsed.needsReview) {
            const revItem = await repo.addReviewQueueItem({
              messageId: em.messageId,
              subject: em.subject,
              receivedAt: em.receivedAt,
              orderId: parsed.orderId,
              reason: parsed.reason,
              reasonAr: parsed.reasonAr,
              missingFields: parsed.missingFields,
              extractedCount: parsed.items.length,
            });
            queuedForReview.push(revItem);
            await repo.appendAudit({
              actorEmail: actor.email,
              actorName: actor.name,
              actorRole: actor.teamCode,
              division: 'متجر أمازون',
              action: 'ORDER_EMAIL_NEEDS_REVIEW',
              status: 'مرفوض',
              summary: `إيميل يحتاج مراجعة (${revItem.id}): ${revItem.reasonAr}`,
              targetId: revItem.id,
              changes: { missingFields: revItem.missingFields, subject: revItem.subject },
            });
          }
        }

        const result = await repo.ingestOrderItems(allItems);

        await repo.appendAudit({
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.teamCode,
          division: 'متجر أمازون',
          action: 'ORDERS_INGESTED',
          status: 'نجاح',
          summary: `سحب ${emails.length} إيميلات: إضافة ${result.created}، تجاهل ${result.duplicatesSkipped} مكرر، تحويل ${queuedForReview.length} إلى «يحتاج مراجعة»`,
          targetId: 'orders',
          changes: {
            emailsScanned: emails.length,
            needsReviewCount: queuedForReview.length,
            itemsExtracted: allItems.length,
            created: result.created,
            duplicatesSkipped: result.duplicatesSkipped,
          },
        });

        const [orders, reviewQueue] = await Promise.all([
          repo.listOrders(),
          repo.listReviewQueue('يحتاج مراجعة'),
        ]);
        return sendJson(req, res, 200, {
          success: true,
          data: {
            emailsScanned: emails.length,
            needsReviewCount: queuedForReview.length,
            itemsExtracted: allItems.length,
            created: result.created,
            duplicatesSkipped: result.duplicatesSkipped,
            orders,
            reviewQueue,
          },
        });
      }

      // POST /api/amazon/orders/bulk-decision
      if (pathname === '/api/amazon/orders/bulk-decision' && method === 'POST') {
        if (!(await requirePerm(actor, 'ops', req, res))) return;
        const body = await readJsonBody(req);
        const decision = String(body.decision || '').trim();
        const items = Array.isArray(body.items) ? body.items : [];

        if (!OPS_DECISION_STATUSES.includes(decision)) {
          return sendJson(req, res, 400, { success: false, message: 'حالة القرار غير صالحة' });
        }
        if (items.length === 0) {
          return sendJson(req, res, 400, { success: false, message: 'يرجى تحديد طلب واحد على الأقل' });
        }

        const updated = [];
        const conflicts = [];
        for (const item of items) {
          const docId = String(item.id || '').trim();
          const expectedVersion = Number(item.expectedVersion);
          if (!docId || !Number.isInteger(expectedVersion) || expectedVersion < 1) {
            conflicts.push({ id: docId, message: 'رقم إصدار الطلب غير صالح' });
            continue;
          }
          const resTx = await repo.applyOrderDecision({
            docId,
            decision,
            expectedVersion,
            opId: item.opId || undefined,
            actor,
          });
          if (resTx.ok && resTx.order) {
            updated.push(resTx.order);
          } else {
            conflicts.push({
              id: docId,
              statusCode: resTx.statusCode,
              message: resTx.message,
              currentOrder: resTx.currentOrder || null,
            });
          }
        }

        return sendJson(req, res, 200, {
          success: true,
          data: { updated, conflicts },
        });
      }

      // POST /api/amazon/orders/:id/undo (Transactional Undo with explicit OPS_DECISION_UNDO audit log)
      const undoMatch = pathname.match(/^\/api\/amazon\/orders\/([^/]+)\/undo$/);
      if (undoMatch && method === 'POST') {
        if (!(await requirePerm(actor, 'ops', req, res))) return;
        const docId = decodeURIComponent(undoMatch[1]);
        const body = await readJsonBody(req);
        const targetStatus = String(body.targetStatus || 'قيد المراجعة').trim();
        const expectedVersion = Number(body.expectedVersion);

        if (!OPS_DECISION_STATUSES.includes(targetStatus)) {
          return sendJson(req, res, 400, { success: false, message: 'الحالة المستهدفة للتراجع غير صالحة' });
        }
        if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
          return sendJson(req, res, 400, {
            success: false,
            message: 'يجب إرسال رقم إصدار السجل (expectedVersion) للتراجع الآمن',
          });
        }

        const result = await repo.undoOrderDecision({
          docId,
          targetStatus,
          expectedVersion,
          opId: body.opId,
          reason: body.reason,
          actor,
        });

        if (!result.ok) {
          return sendJson(req, res, result.statusCode || 400, {
            success: false,
            conflict: Boolean(result.conflict),
            message: result.message,
            data: result.currentOrder ? { currentOrder: result.currentOrder } : undefined,
          });
        }

        return sendJson(req, res, 200, {
          success: true,
          data: {
            order: result.order,
            duplicate: Boolean(result.duplicate),
          },
        });
      }

      // POST /api/amazon/orders/:id/decision
      const decisionMatch = pathname.match(/^\/api\/amazon\/orders\/([^/]+)\/decision$/);
      if (decisionMatch && method === 'POST') {
        if (!(await requirePerm(actor, 'ops', req, res))) return;
        const docId = decodeURIComponent(decisionMatch[1]);
        const body = await readJsonBody(req);
        const decision = String(body.decision || '').trim();
        const expectedVersion = Number(body.expectedVersion);

        if (!OPS_DECISION_STATUSES.includes(decision)) {
          return sendJson(req, res, 400, {
            success: false,
            message: 'القرار غير صالح — الحالات المسموحة: قيد المراجعة، متوفر بالمخزن، مطلوب شراء، ملغي',
          });
        }
        if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
          return sendJson(req, res, 400, {
            success: false,
            message: 'يجب إرسال رقم إصدار السجل (expectedVersion) لمنع تضارب القرارات',
          });
        }

        const result = await repo.applyOrderDecision({
          docId,
          decision,
          opsNotes: body.opsNotes,
          suggestedStore: body.suggestedStore,
          expectedVersion,
          opId: body.opId,
          actor,
        });

        if (!result.ok) {
          return sendJson(req, res, result.statusCode || 400, {
            success: false,
            conflict: Boolean(result.conflict),
            message: result.message,
            data: result.currentOrder ? { currentOrder: result.currentOrder } : undefined,
          });
        }

        return sendJson(req, res, 200, {
          success: true,
          data: {
            order: result.order,
            duplicate: Boolean(result.duplicate),
          },
        });
      }

      // ==================== PHASE 2 PART 2A: PURCHASING & CUSTODY ====================

      // GET /api/purchasing/shopping-list
      if (pathname === '/api/purchasing/shopping-list' && method === 'GET') {
        if (!(await requirePerm(actor, 'procurement', req, res))) return;
        const shoppingList = await repo.getShoppingList();
        return sendJson(req, res, 200, { success: true, data: shoppingList });
      }

      // GET /api/purchasing/archive
      if (pathname === '/api/purchasing/archive' && method === 'GET') {
        if (!(await requireAnyPerm(actor, ['procurement', 'proc_visa', 'proc_custody'], req, res))) return;
        const type = searchParams.get('type') || 'ALL';
        const custodyId = searchParams.get('custodyId') || '';
        const items = await repo.listPurchasesArchive({ type, custodyId });
        return sendJson(req, res, 200, { success: true, data: { items, total: items.length } });
      }

      // POST /api/purchasing/buy (FIFO partial or full purchase)
      if (pathname === '/api/purchasing/buy' && method === 'POST') {
        if (!(await requirePerm(actor, 'procurement', req, res))) return;
        const body = await readJsonBody(req);
        const result = await repo.confirmPurchase({
          asin: body.asin,
          qty: body.qty,
          storeName: body.storeName,
          branch: body.branch,
          notes: body.notes,
          opId: body.opId,
          actor,
        });
        if (!result.ok) {
          return sendJson(req, res, result.statusCode || 400, {
            success: false,
            message: result.message,
          });
        }
        return sendJson(req, res, 200, {
          success: true,
          data: {
            purchase: result.purchase,
            updatedOrders: result.updatedOrders || [],
            duplicate: Boolean(result.duplicate),
          },
        });
      }

      // POST /api/purchasing/undo (Transactional reversal of an item purchase)
      if (pathname === '/api/purchasing/undo' && method === 'POST') {
        if (!(await requirePerm(actor, 'procurement', req, res))) return;
        const body = await readJsonBody(req);
        const result = await repo.undoPurchase({
          purchaseId: body.purchaseId,
          opId: body.opId,
          actor,
        });
        if (!result.ok) {
          return sendJson(req, res, result.statusCode || 400, {
            success: false,
            message: result.message,
          });
        }
        return sendJson(req, res, 200, {
          success: true,
          data: {
            purchase: result.purchase,
            duplicate: Boolean(result.duplicate),
          },
        });
      }

      // POST /api/purchasing/visa-round (Close round + upload PRIVATE receipts + deduct from active custody)
      if (pathname === '/api/purchasing/visa-round' && method === 'POST') {
        if (!(await requirePerm(actor, 'proc_visa', req, res))) return;
        const body = await readJsonBody(req, 6 * 1024 * 1024);
        const rawReceipts = Array.isArray(body.receipts) ? body.receipts : [];
        if (rawReceipts.length === 0) {
          return sendJson(req, res, 400, {
            success: false,
            message: 'يرجى إضافة ريسيت واحد على الأقل لتقفيل الجولة',
          });
        }

        const preparedReceipts = [];
        for (const r of rawReceipts) {
          let receiptFileId = '';
          if (r.imageBase64) {
            const saved = await repo.savePrivateFile({
              base64: r.imageBase64,
              mimeType: r.mimeType,
              fileName: r.fileName || 'visa-receipt.jpg',
              category: 'visa_receipt',
              uploadedBy: actor,
            });
            receiptFileId = saved.fileId;
          }
          preparedReceipts.push({
            amount: r.amount,
            storeName: r.storeName,
            branch: r.branch,
            notes: r.notes,
            receiptFileId,
          });
        }

        const result = await repo.submitVisaReceiptsRound({
          receipts: preparedReceipts,
          opId: body.opId,
          actor,
        });
        if (!result.ok) {
          return sendJson(req, res, result.statusCode || 400, {
            success: false,
            message: result.message,
          });
        }
        return sendJson(req, res, 200, {
          success: true,
          data: {
            roundId: result.roundId,
            roundTotal: result.roundTotal,
            custody: result.custody,
            entries: result.entries,
            duplicate: Boolean(result.duplicate),
          },
        });
      }

      // GET /api/custody/overview
      if (pathname === '/api/custody/overview' && method === 'GET') {
        if (!(await requireAnyPerm(actor, ['proc_custody', 'procurement', 'proc_visa'], req, res))) return;
        const overview = await repo.getCustodyOverview();
        return sendJson(req, res, 200, { success: true, data: overview });
      }

      // POST /api/custody/topup (ADMIN ONLY — automatic rollover of previous open custody)
      if (pathname === '/api/custody/topup' && method === 'POST') {
        if (!(await requirePerm(actor, 'admin', req, res))) return;
        const body = await readJsonBody(req, 4 * 1024 * 1024);
        let proofFileId = '';
        if (body.proofBase64) {
          const saved = await repo.savePrivateFile({
            base64: body.proofBase64,
            mimeType: body.proofMimeType,
            fileName: body.proofFileName || 'custody-topup-proof.jpg',
            category: 'custody_topup_proof',
            uploadedBy: actor,
          });
          proofFileId = saved.fileId;
        }
        const result = await repo.topUpCustody({
          amount: body.amount,
          method: String(body.method || '').trim(),
          runnerName: body.runnerName,
          notes: body.notes,
          proofFileId,
          opId: body.opId,
          actor,
        });
        if (!result.ok) {
          return sendJson(req, res, result.statusCode || 400, {
            success: false,
            message: result.message,
          });
        }
        return sendJson(req, res, 201, {
          success: true,
          data: {
            custody: result.custody,
            topup: result.topup,
            previousCustodyId: result.previousCustodyId,
            previousAvailable: result.previousAvailable,
            duplicate: Boolean(result.duplicate),
          },
        });
      }

      // POST /api/custody/extra-expense (Record extra expense on active custody)
      if (pathname === '/api/custody/extra-expense' && method === 'POST') {
        if (!(await requireAnyPerm(actor, ['proc_custody', 'procurement'], req, res))) return;
        const body = await readJsonBody(req, 4 * 1024 * 1024);
        let receiptFileId = '';
        if (body.receiptBase64) {
          const saved = await repo.savePrivateFile({
            base64: body.receiptBase64,
            mimeType: body.receiptMimeType,
            fileName: body.receiptFileName || 'extra-expense-receipt.jpg',
            category: 'extra_expense_receipt',
            uploadedBy: actor,
          });
          receiptFileId = saved.fileId;
        }
        const result = await repo.addCustodyExtraExpense({
          amount: body.amount,
          reason: body.reason,
          receiptFileId,
          opId: body.opId,
          actor,
        });
        if (!result.ok) {
          return sendJson(req, res, result.statusCode || 400, {
            success: false,
            message: result.message,
          });
        }
        return sendJson(req, res, 201, {
          success: true,
          data: {
            custody: result.custody,
            entry: result.entry,
            duplicate: Boolean(result.duplicate),
          },
        });
      }

      // POST /api/custody/settle (ADMIN ONLY — manually close active custody)
      if (pathname === '/api/custody/settle' && method === 'POST') {
        if (!(await requirePerm(actor, 'admin', req, res))) return;
        const body = await readJsonBody(req);
        const result = await repo.settleActiveCustody({
          notes: body.notes,
          opId: body.opId,
          actor,
        });
        if (!result.ok) {
          return sendJson(req, res, result.statusCode || 400, {
            success: false,
            message: result.message,
          });
        }
        return sendJson(req, res, 200, {
          success: true,
          data: {
            custody: result.custody,
            duplicate: Boolean(result.duplicate),
          },
        });
      }

      // GET /api/files/:fileId (AUTHENTICATED PRIVATE RECEIPT/PROOF DOWNLOAD — ZERO PUBLIC LINKS)
      const fileMatch = pathname.match(/^\/api\/files\/([^/]+)$/);
      if (fileMatch && method === 'GET') {
        if (!(await requireAnyPerm(actor, ['procurement', 'proc_visa', 'proc_custody'], req, res))) return;
        const fileId = decodeURIComponent(fileMatch[1]);
        const file = await repo.getPrivateFile(fileId);
        if (!file) {
          return sendJson(req, res, 404, { success: false, message: 'الملف غير موجود' });
        }
        const buf = Buffer.from(file.dataBase64, 'base64');
        res.writeHead(200, {
          'Content-Type': file.mimeType || 'application/octet-stream',
          'Content-Length': String(buf.length),
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': `inline; filename="${encodeURIComponent(file.fileName || file.id)}"`,
          ...corsHeaders(req),
        });
        res.end(buf);
        return;
      }

      return sendJson(req, res, 404, { success: false, message: 'نقطة النهاية غير موجودة' });
    } catch (err) {
      const code = err?.statusCode || 500;
      sendJson(req, res, code, {
        success: false,
        message: err?.message || 'حدث خطأ داخلي في الخادم',
      });
    }
  });

  return { server, repo, fb };
}

if (process.argv[1] && process.argv[1].endsWith('server/index.mjs')) {
  const port = Number(process.env.PORT || 4173);
  createErpServer()
    .then(({ server, fb }) => {
      server.listen(port, '0.0.0.0', () => {
        console.log(
          `[Totos ERP v2 Phase 1] listening on http://127.0.0.1:${port} (storage=${
            fb.isEmulator ? 'firestore-emulator' : 'firestore'
          })`
        );
      });
    })
    .catch((err) => {
      console.error('[Totos ERP v2] Startup failed:', err);
      process.exit(1);
    });
}
