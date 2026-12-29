import crypto from 'node:crypto';
import {
  PAYMENT_METHODS,
  cairoTodayIso,
  cleanStr,
  db,
  isCairoFriday,
  isValidDocId,
  recordAudit,
  toNum,
} from '../context.js';

const NUMERIC_ID_RE = /^-?\d{1,20}$/;

function isAlreadyExistsErr(err) {
  return err?.code === 6 || /ALREADY_EXISTS/i.test(String(err?.message || ''));
}

export function isStrongSecret(secret) {
  const s = typeof secret === 'string' ? secret.trim() : '';
  return s.length >= 32 && s !== 'STANDBY_NOT_CONFIGURED';
}

// Hash both inputs with SHA-256 before timingSafeEqual so lengths never leak timing info.
export function constantTimeEquals(a, b) {
  const strA = typeof a === 'string' ? a : '';
  const strB = typeof b === 'string' ? b : '';
  if (!strA || !strB) return false;
  const hashA = crypto.createHash('sha256').update(strA, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(strB, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

// Fail-closed: rejects if TELEGRAM_WEBHOOK_SECRET is unset, placeholder, or < 32 chars.
export function verifyTelegramSecret(headerValue, envSecret = process.env.TELEGRAM_WEBHOOK_SECRET) {
  if (!isStrongSecret(envSecret)) return false;
  return constantTimeEquals(String(headerValue || '').trim(), String(envSecret).trim());
}

function parseIdAllowlist(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{4,20}$/.test(s));
}

// Fail-closed RBAC bound strictly to individual sender from.id (never group chat.id alone).
// Private chats must explicitly specify chatType === 'private' and chatId === fromId.
export function resolveTelegramRole(fromId, chatId, chatType, cfg = {}) {
  const uid = cleanStr(fromId, 30);
  const cid = cleanStr(chatId, 30);
  if (!/^\d{4,20}$/.test(uid) || !NUMERIC_ID_RE.test(cid) || !chatType) return 'GUEST';
  if (chatType === 'private') {
    if (cid !== uid) return 'GUEST';
  } else if (chatType === 'group' || chatType === 'supergroup') {
    const allowedGroup = cleanStr(cfg.allowedGroupId || '', 30);
    if (!allowedGroup || !/^-100\d{5,20}$/.test(allowedGroup) || cid !== allowedGroup) {
      return 'GUEST';
    }
  } else {
    return 'GUEST';
  }
  const admins = parseIdAllowlist(cfg.adminChatId);
  const ops = parseIdAllowlist(cfg.opsChatId);
  const runners = parseIdAllowlist(cfg.runnerChatId);
  if (admins.includes(uid)) return 'ADMIN';
  if (ops.includes(uid)) return 'OPS';
  if (runners.includes(uid)) return 'RUNNER';
  return 'GUEST';
}

export function isTelegramTokenConfigured(token = process.env.TELEGRAM_BOT_TOKEN) {
  return Boolean(token && token !== 'STANDBY_NOT_CONFIGURED' && token.includes(':'));
}

export async function callTelegramApi(method, payload) {
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  if (!isTelegramTokenConfigured(token)) {
    return { ok: true, standby: true, method };
  }
  const url = `https://api.telegram.org/bot${token}/${method}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify(payload),
  });
  return res.json().catch(() => ({ ok: false, error: 'invalid_telegram_response' }));
}

export function buildMainKeyboard(role) {
  if (role === 'GUEST') {
    return { inline_keyboard: [[{ text: '🆔 عرض معرّف المستخدم', callback_data: 'menu:myid' }]] };
  }
  const rows = [];
  if (role === 'ADMIN' || role === 'OPS') {
    rows.push([
      { text: '📥 طلبات أمازون', callback_data: 'menu:orders' },
      { text: '🚚 PickUp اليوم', callback_data: 'menu:pickup' },
    ]);
  }
  if (role === 'ADMIN' || role === 'RUNNER') {
    rows.push([
      { text: '🛒 قائمة فريق المشتريات', callback_data: 'menu:shopping' },
      { text: '💵 العهدة النقدية', callback_data: 'menu:custody' },
    ]);
  }
  if (role === 'ADMIN' || role === 'OPS') {
    rows.push([{ text: '🏭 ملخص المخزن', callback_data: 'menu:warehouse' }]);
  }
  rows.push([{ text: '🆔 معرّف المستخدم', callback_data: 'menu:myid' }]);
  return { inline_keyboard: rows };
}

async function handleMenuAction(chatId, fromId, role, data, actor) {
  if (data === 'menu:myid') {
    const safeUid = /^\d{1,20}$/.test(fromId) ? fromId : 'unknown';
    const safeCid = NUMERIC_ID_RE.test(chatId) ? chatId : 'unknown';
    return callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: `معرّف المستخدم (User ID): ${safeUid}\nمعرّف المحادثة (Chat ID): ${safeCid}\nالدور الحالي: ${role}`,
    });
  }
  if (role === 'GUEST') {
    return callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: `لا توجد صلاحية لهذا الحساب حالياً.\nمعرّف المستخدم: ${/^\d{1,20}$/.test(fromId) ? fromId : '—'}`,
    });
  }
  if (data === 'menu:orders' && (role === 'ADMIN' || role === 'OPS')) {
    const snap = await db.collection('amazon_orders').where('status', '==', 'قيد المراجعة').limit(12).get();
    const pending = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .slice(0, 6);
    if (!pending.length) {
      return callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'لا توجد طلبات قيد المراجعة حالياً ✅',
        reply_markup: buildMainKeyboard(role),
      });
    }
    const text = pending
      .map((o, i) => `${i + 1}. ${o.orderId} — ${o.productName} (الكمية: ${o.qty})`)
      .join('\n');
    const inline_keyboard = [];
    for (const o of pending.slice(0, 4)) {
      // Telegram callback_data limit is 64 bytes; prefix "ops:s:" is 6 bytes (max 56-byte docId).
      if (isValidDocId(o.id) && Buffer.byteLength(o.id, 'utf8') <= 56) {
        inline_keyboard.push([
          { text: '✅ بالمخزن', callback_data: `ops:s:${o.id}` },
          { text: '🛒 مطلوب شراء', callback_data: `ops:b:${o.id}` },
          { text: '❌ إلغاء', callback_data: `ops:c:${o.id}` },
        ]);
      }
    }
    inline_keyboard.push([{ text: '🏠 القائمة الرئيسية', callback_data: 'menu:home' }]);
    return callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: `📥 طلبات قيد المراجعة (${pending.length}):\n${text}`,
      reply_markup: { inline_keyboard },
    });
  }
  if (data === 'menu:shopping' && (role === 'ADMIN' || role === 'RUNNER')) {
    const snap = await db.collection('amazon_orders').where('status', '==', 'مطلوب شراء').limit(200).get();
    const grouped = new Map();
    for (const d of snap.docs) {
      const o = d.data();
      const rem = Math.max(0, toNum(o.qty, 0) - toNum(o.purchasedQty, 0));
      if (rem <= 0) continue;
      const key = String(o.asin || o.productName || d.id).toUpperCase();
      const cur = grouped.get(key) || { asin: o.asin || '—', name: o.productName, qty: 0 };
      cur.qty += rem;
      grouped.set(key, cur);
    }
    const items = Array.from(grouped.values()).slice(0, 12);
    const lines = items.length
      ? items.map((it, i) => `${i + 1}. [${it.asin}] ${it.name} — مطلوب: ${it.qty}`).join('\n')
      : 'قائمة فريق المشتريات فارغة حالياً ✅';
    return callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: `🛒 قائمة فريق المشتريات:\n${lines}`,
      reply_markup: buildMainKeyboard(role),
    });
  }
  if (data === 'menu:custody' && (role === 'ADMIN' || role === 'RUNNER')) {
    const snap = await db.collection('amazon_custody').where('status', '==', 'مفتوحة / جارية').limit(1).get();
    const active = snap.docs[0]?.data();
    const txt = active
      ? `💵 العهدة المفتوحة: ${active.custodyCode}\nالمستلم: ${active.cashReceived} ج.م\nالمصروف: ${active.totalSpent || 0} ج.م\nالمتبقي: ${active.remainingBalance} ج.م\nطرق الدفع المعتمدة: ${PAYMENT_METHODS.join(' / ')}`
      : 'لا توجد عهدة مفتوحة حالياً.';
    // Never post sensitive custody balances into shared group chats; send directly to authorized user.
    const destId = /^\d{4,20}$/.test(fromId) ? fromId : chatId;
    return callTelegramApi('sendMessage', {
      chat_id: destId,
      text: txt,
      reply_markup: buildMainKeyboard(role),
    });
  }
  if (data === 'menu:pickup' && (role === 'ADMIN' || role === 'OPS')) {
    const today = cairoTodayIso();
    const destId = /^\d{4,20}$/.test(fromId) ? fromId : chatId;
    if (isCairoFriday(today)) {
      return callTelegramApi('sendMessage', {
        chat_id: destId,
        text: `🚚 PickUp اليوم (${today}): يوم الجمعة إجازة رسمية (Day Off).`,
        reply_markup: buildMainKeyboard(role),
      });
    }
    const pSnap = await db.collection('amazon_mgmt2027').doc(`pickup_${today}`).get();
    const p = pSnap.exists ? pSnap.data() : {};
    // Never expose daily handover OTP in shared group chats; DM authorized user only.
    return callTelegramApi('sendMessage', {
      chat_id: destId,
      text: `🚚 PickUp اليوم (${today})\nOTP: ${p.otp || '—'}\n#الأوردرات: ${Array.isArray(p.ordersScanned) ? p.ordersScanned.length : 0}\nالمرتجعات: ${p.returnsCount || 0}\nالحالة: ${p.status || 'Pending'}`,
      reply_markup: buildMainKeyboard(role),
    });
  }
  if (data === 'menu:warehouse' && (role === 'ADMIN' || role === 'OPS')) {
    const snap = await db.collection('amazon_warehouse').limit(200).get();
    const prods = snap.docs.map((d) => d.data());
    const out = prods.filter((p) => p.status === 'نافد').length;
    const low = prods.filter((p) => p.status === 'منخفض').length;
    return callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: `🏭 ملخص المخزن:\nإجمالي الأصناف: ${prods.length}\nمنخفض: ${low}\nنافد: ${out}`,
      reply_markup: buildMainKeyboard(role),
    });
  }
  if (data.startsWith('ops:') && (role === 'ADMIN' || role === 'OPS')) {
    const parts = data.split(':');
    const code = parts[1];
    const orderDocId = parts.slice(2).join(':');
    const statusMap = { s: 'متوفر بالمخزن', b: 'مطلوب شراء', c: 'ملغي' };
    const nextStatus = statusMap[code];
    if (!nextStatus || !isValidDocId(orderDocId)) {
      return callTelegramApi('sendMessage', { chat_id: chatId, text: 'معرّف الطلب غير صالح.' });
    }
    const ref = db.collection('amazon_orders').doc(orderDocId);
    let outcome;
    try {
      outcome = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return { ok: false, msg: 'الطلب غير موجود.' };
        const cur = snap.data() || {};
        if (cur.status !== 'قيد المراجعة') {
          return { ok: false, msg: `تم اتخاذ قرار مسبق على هذا الطلب (${cur.status}).` };
        }
        const patch = { status: nextStatus, updatedAt: new Date().toISOString() };
        if (nextStatus === 'مطلوب شراء') patch.purchasedQty = 0;
        tx.update(ref, patch);
        return { ok: true };
      });
    } catch (err) {
      console.error('[telegram_ops_tx]', err?.message);
      return callTelegramApi('sendMessage', { chat_id: chatId, text: 'تعذر تحديث الطلب حالياً.' });
    }
    if (!outcome.ok) {
      return callTelegramApi('sendMessage', { chat_id: chatId, text: outcome.msg, reply_markup: buildMainKeyboard(role) });
    }
    await recordAudit(
      actor,
      'totos_amazon_store',
      'telegram_ops_decision',
      `تحديث حالة ${orderDocId} إلى ${nextStatus} عبر تليجرام`
    );
    return callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: `✅ تم تحديث الطلب إلى: ${nextStatus}`,
      reply_markup: buildMainKeyboard(role),
    });
  }
  return callTelegramApi('sendMessage', {
    chat_id: chatId,
    text: 'لوحة تحكم Totos Group:',
    reply_markup: buildMainKeyboard(role),
  });
}

export async function handleTelegramUpdate(update) {
  if (!update || typeof update !== 'object') return { ok: true, ignored: true };

  // Require valid numeric update_id on every webhook update to guarantee deduplication.
  const rawUpdateId = update.update_id;
  const uidStr = rawUpdateId !== undefined && rawUpdateId !== null ? String(rawUpdateId) : '';
  if (!/^\d{1,20}$/.test(uidStr)) {
    return { ok: true, ignored: true };
  }
  const evRef = db.collection('integration_events').doc(`tg_${uidStr}`);
  try {
    await evRef.create({ source: 'telegram', updateId: uidStr, processedAt: new Date().toISOString() });
  } catch (err) {
    if (isAlreadyExistsErr(err)) return { ok: true, duplicate: true };
    throw err;
  }

  try {
    const cfgSnap = await db.collection('integration_settings').doc('telegram').get();
    const cfg = cfgSnap.exists ? cfgSnap.data() : {};
    const msg = update.message;
    const cb = update.callback_query;
    const activeObj = cb || msg;
    if (!activeObj || typeof activeObj !== 'object') return { ok: true, ignored: true };
    const chatObj = cb ? cb.message?.chat || {} : msg.chat || {};
    const chatId = String(chatObj.id ?? '');
    const chatType = typeof chatObj.type === 'string' ? chatObj.type : '';
    const fromId = String(activeObj.from?.id ?? '');
    if (!NUMERIC_ID_RE.test(chatId) || !chatType) return { ok: true, ignored: true };

    const role = resolveTelegramRole(fromId, chatId, chatType, cfg);
    const actor = {
      uid: `tg_${/^\d{1,20}$/.test(fromId) ? fromId : 'unknown'}`,
      email: 'telegram@totos.local',
      name: cleanStr(cb?.from?.first_name || msg?.from?.first_name || `Telegram (${role})`, 100),
    };

    const cbId = typeof cb?.id === 'string' && cb.id.length <= 128 ? cb.id : '';

    // Enforce kill-switch on BOTH messages and inline button callbacks (allow only myid).
    if (cfg.enabled === false) {
      if (cb) {
        const cbData = cleanStr(cb.data, 64);
        if (cbData === 'menu:myid') {
          if (cbId) await callTelegramApi('answerCallbackQuery', { callback_query_id: cbId });
          await handleMenuAction(chatId, fromId, role, 'menu:myid', actor);
          return { ok: true, role, action: 'myid' };
        }
        if (cbId) {
          await callTelegramApi('answerCallbackQuery', {
            callback_query_id: cbId,
            text: 'البوت متوقف مؤقتاً من لوحة الإدارة.',
            show_alert: true,
          });
        }
        return { ok: true, paused: true };
      }
      if (!/^\/(myid|id)\b/i.test(cleanStr(msg?.text || '', 200))) {
        return { ok: true, paused: true };
      }
    }

    if (cb) {
      if (cbId) await callTelegramApi('answerCallbackQuery', { callback_query_id: cbId });
      await handleMenuAction(chatId, fromId, role, cleanStr(cb.data, 64), actor);
      return { ok: true, role, action: cleanStr(cb.data, 64) };
    }

    const text = cleanStr(msg?.text || '', 200);
    if (/^\/(myid|id)\b/i.test(text)) {
      await handleMenuAction(chatId, fromId, role, 'menu:myid', actor);
      return { ok: true, role, action: 'myid' };
    }
    if (/^\/health\b/i.test(text)) {
      if (role !== 'ADMIN') {
        await callTelegramApi('sendMessage', { chat_id: chatId, text: 'هذا الأمر مخصص للإدارة فقط.' });
        return { ok: true, role, denied: true };
      }
      const statusTxt = `✅ فحص صحة تليجرام:\nAdmin IDs: ${cfg.adminChatId ? 'مضبوط' : 'غير مضبوط'}\nOps IDs: ${cfg.opsChatId ? 'مضبوط' : 'غير مضبوط'}\nفريق المشتريات IDs: ${cfg.runnerChatId ? 'مضبوط' : 'غير مضبوط'}\nGroup ID: ${cfg.allowedGroupId ? 'مضبوط' : 'غير مضبوط'}\nالتفعيل: ${cfg.enabled === false ? 'متوقف' : 'نشط'}`;
      await callTelegramApi('sendMessage', { chat_id: chatId, text: statusTxt });
      return { ok: true, role, action: 'health' };
    }
    if (/^\/(start|menu|panel|help|list)\b/i.test(text) || /^(القائمة|القائمة الرئيسية|لوحة التحكم|المشتريات)$/.test(text)) {
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text:
          role === 'GUEST'
            ? `مرحباً بك! معرّف المستخدم الخاص بك هو: ${/^\d{1,20}$/.test(fromId) ? fromId : '—'}\nأرسله للإدارة لتفعيل الصلاحية.`
            : `لوحة تحكم Totos Group (${role}):`,
        reply_markup: buildMainKeyboard(role),
      });
      return { ok: true, role, action: 'menu' };
    }

    return { ok: true, role, ignored: true };
  } catch (err) {
    if (evRef) await evRef.delete().catch(() => {});
    throw err;
  }
}
