import crypto from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import {
  SAFET_STATUSES,
  addDaysIso,
  cairoTodayIso,
  clampInt,
  clampNum,
  cleanStr,
  db,
  isCairoFriday,
  isValidAsin,
  isValidHttpsUrl,
  isValidIsoDate,
  recordAudit,
} from '../context.js';
import { syncRefusedDeliveryTask, syncSafeTLifecycle } from '../routes/amazon.js';

const ORDER_ID_RE = /\b(\d{3}-\d{7}-\d{7})\b/;
const CLAIM_ID_RE = /\b(\d{5}-\d{5}-\d{7})\b/;
const ASIN_RE = /\b(B[0-9A-Z]{9}|[0-9]{9}[0-9X])\b/i;
const ALLOWED_AMAZON_DOMAINS = ['amazon.eg', 'amazon.com', 'amazon.ae'];
const LOGIN_OTP_RE = /(sign[- ]?in|log[- ]?in|password\s*reset|two[- ]?step|2fa|account\s*verification|security\s*code|كلمة\s*المرور|تسجيل\s*الدخول)/i;
const PICKUP_CONTEXT_RE = /(easy\s*ship|pickup|pick[- ]?up|handover|carrier|courier|تسليم\s*الشحنات|استلام\s*الشحنات)/i;
const STRICT_EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)$/;

function isAlreadyExistsErr(err) {
  return err?.code === 6 || /ALREADY_EXISTS/i.test(String(err?.message || ''));
}

function isAllowedAmazonDomain(domainRaw) {
  const domain = String(domainRaw || '').trim().toLowerCase().replace(/^\.+|\.+$/g, '');
  if (!domain || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(domain)) return false;
  return ALLOWED_AMAZON_DOMAINS.some((allowed) => domain === allowed || domain.endsWith(`.${allowed}`));
}

function domainMatches(candidate, reference) {
  const c = String(candidate || '').trim().toLowerCase();
  const r = String(reference || '').trim().toLowerCase();
  if (!c || !r) return false;
  return c === r || r.endsWith(`.${c}`) || c.endsWith(`.${r}`);
}

function extractSingleFromAddress(fromRaw) {
  const raw = String(fromRaw || '').trim();
  if (!raw || /[\r\n\0]/.test(raw)) return '';
  // Reject unquoted commas (multiple mailboxes) and multiple angle-bracketed addresses.
  const strippedQuotes = raw.replace(/"(?:\\.|[^"\\])*"/g, '');
  if (strippedQuotes.includes(',') || strippedQuotes.includes('"')) return '';
  const openCount = (strippedQuotes.match(/</g) || []).length;
  const closeCount = (strippedQuotes.match(/>/g) || []).length;
  let addr = '';
  if (openCount === 0 && closeCount === 0) {
    addr = strippedQuotes.trim();
  } else if (openCount === 1 && closeCount === 1) {
    if (strippedQuotes.slice(0, strippedQuotes.indexOf('<')).includes('@')) return '';
    const trailing = strippedQuotes.match(/<([^<>\s,;"]+@[^<>\s,;"]+)>\s*$/);
    if (!trailing) return '';
    addr = trailing[1].trim();
  } else {
    return '';
  }
  const m = addr.toLowerCase().match(STRICT_EMAIL_RE);
  return m ? addr.toLowerCase() : '';
}

function parseRfc8601AuthClauses(input, maxDepth = 16) {
  const clauses = [];
  let cur = '';
  let depth = 0;
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      if (depth > 0 || inQuotes) {
        escaped = true;
        continue;
      }
      cur += ch;
      continue;
    }
    if (depth === 0 && ch === '"') {
      inQuotes = !inQuotes;
      if (inQuotes) cur += ' ';
      continue;
    }
    if (!inQuotes) {
      if (ch === '(') {
        depth += 1;
        if (depth > maxDepth) return null;
        if (depth === 1) cur += ' ';
        continue;
      }
      if (ch === ')') {
        if (depth === 0) return null;
        depth -= 1;
        continue;
      }
      if (depth === 0 && ch === ';') {
        const trimmed = cur.trim().toLowerCase();
        if (trimmed) clauses.push(trimmed);
        cur = '';
        continue;
      }
    }
    if (depth === 0 && !inQuotes) cur += ch;
  }
  if (depth !== 0 || inQuotes || escaped) return null;
  const tail = cur.trim().toLowerCase();
  if (tail) clauses.push(tail);
  return clauses;
}

function extractTopmostGmailAuthResults(headers) {
  if (!Array.isArray(headers)) return '';
  // Gmail prepends its own Authentication-Results header at the top; inspect ONLY the very first one.
  const first = headers.find((h) => h?.name?.toLowerCase() === 'authentication-results');
  if (!first) return '';
  const val = String(first.value || '').trim();
  return /^mx\.google\.com\s*;/i.test(val) ? val : '';
}

export function getCairoParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    weekday: map.weekday,
    isoDate: `${map.year}-${map.month}-${map.day}`,
    hour: parseInt(map.hour, 10) % 24,
    minute: parseInt(map.minute, 10),
  };
}

export function isWithinCairoPickupWindow(now = new Date()) {
  const { weekday, hour, minute } = getCairoParts(now);
  if (weekday === 'Fri') return false;
  const mins = hour * 60 + minute;
  return mins >= 9 * 60 && mins <= 14 * 60;
}

export function isCairoQuietHours(now = new Date()) {
  const { hour } = getCairoParts(now);
  return hour >= 2 && hour < 8;
}

export function verifyAmazonEmailAuth({ from = '', authResults = '' } = {}) {
  const fromStr = String(from || '');
  const arStr = String(authResults || '');
  if (fromStr.length > 320 || arStr.length > 4096) return false;
  const emailAddr = extractSingleFromAddress(fromStr);
  if (!emailAddr) return false;
  const fromDomain = emailAddr.slice(emailAddr.indexOf('@') + 1);
  if (!isAllowedAmazonDomain(fromDomain)) return false;

  const ar = arStr.trim();
  // Strictly accept only Gmail's topmost mx.google.com Authentication-Results header.
  if (!/^mx\.google\.com\s*;/i.test(ar)) return false;

  // Single-pass quote-safe RFC 8601 clause parser: strips comments & quoted strings, splits only at top level.
  const clauses = parseRfc8601AuthClauses(ar);
  if (!clauses || clauses.length < 2 || clauses[0] !== 'mx.google.com') return false;

  let dmarcPassAligned = false;
  let dkimPassAligned = false;
  let spfPassAligned = false;

  for (const clause of clauses.slice(1)) {
    if (/^dmarc=(fail|permerror|temperror)\b/.test(clause)) {
      return false;
    }
    if (/^dmarc=pass\b/.test(clause)) {
      const hfMatch = clause.match(/(?:^|\s)header\.from=([a-z0-9.-]+)(?=\s|$)/);
      if (hfMatch && isAllowedAmazonDomain(hfMatch[1]) && domainMatches(hfMatch[1], fromDomain)) {
        dmarcPassAligned = true;
      }
    }
    if (/^dkim=pass\b/.test(clause)) {
      const dMatch = clause.match(/(?:^|\s)header\.d=([a-z0-9.-]+)(?=\s|$)/);
      const iMatch = clause.match(/(?:^|\s)header\.i=(?:[^\s@;]*@)?([a-z0-9.-]+)(?=\s|$)/);
      const hasAny = Boolean(dMatch || iMatch);
      const dOk = !dMatch || (isAllowedAmazonDomain(dMatch[1]) && domainMatches(dMatch[1], fromDomain));
      const iOk = !iMatch || (isAllowedAmazonDomain(iMatch[1]) && domainMatches(iMatch[1], fromDomain));
      if (hasAny && dOk && iOk) {
        dkimPassAligned = true;
      }
    }
    if (/^spf=pass\b/.test(clause)) {
      const smMatch = clause.match(/(?:^|\s)smtp\.mailfrom=(?:[^\s@;]*@)?([a-z0-9.-]+)(?=\s|$)/);
      if (smMatch && isAllowedAmazonDomain(smMatch[1]) && domainMatches(smMatch[1], fromDomain)) {
        spfPassAligned = true;
      }
    }
  }

  return dmarcPassAligned || (dkimPassAligned && spfPassAligned);
}

export function normalizeDateIso(raw, fallback = cairoTodayIso()) {
  const s = cleanStr(raw, 60);
  if (!s) return fallback;
  if (isValidIsoDate(s)) return s;
  if (!/[T\s]\d{2}:\d{2}/.test(s)) {
    const isoPrefix = s.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoPrefix && isValidIsoDate(isoPrefix[1])) return isoPrefix[1];
  }
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmy) {
    const candidate = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    if (isValidIsoDate(candidate)) return candidate;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const candidate = getCairoParts(parsed).isoDate;
    if (isValidIsoDate(candidate)) return candidate;
  }
  return fallback;
}

export function parseAmazonOrderEmail({ subject = '', body = '', dateIso = '' } = {}) {
  const text = `${String(subject ?? '')}\n${String(body ?? '')}`;
  if (!/(sold,\s*ship\s*now|تم البيع[،,\s]+اشحن الآن)/i.test(text)) {
    return null;
  }
  const orderMatch = text.match(ORDER_ID_RE);
  if (!orderMatch) return null;
  const orderId = orderMatch[1];

  const asinExplicit = text.match(/(?:ASIN|معرّف المنتج)\s*[:：\-]?\s*([A-Z0-9]{10})/i);
  const asinMatch = asinExplicit || text.match(ASIN_RE);
  const asin = asinMatch ? asinMatch[1].toUpperCase() : '';
  if (!isValidAsin(asin)) return null;

  const qtyMatch = text.match(/(?:quantity|qty|الكمية)\s*[:：]?\s*(\d{1,3})/i);
  const qty = clampInt(qtyMatch ? qtyMatch[1] : 1, 1, 500, 1);

  const nameMatch =
    text.match(/(?:item|product|المنتج)\s*[:：]\s*([^\r\n]{3,200})/i) ||
    String(subject ?? '').match(/(?:sold,\s*ship\s*now|تم البيع[،,\s]+اشحن الآن)\s*[:\-–]\s*([^\r\n]{3,200})/i);
  const productName = cleanStr(nameMatch ? nameMatch[1] : `Amazon Item ${asin}`, 240);

  const shipMatch = text.match(
    /(?:ship\s*by|يُشحن قبل|تاريخ الشحن)\s*[:：]?\s*([0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}[/-][0-9]{1,2}[/-][0-9]{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})/i
  );
  const baseDate = normalizeDateIso(dateIso, cairoTodayIso());
  const shipBy = shipMatch ? normalizeDateIso(shipMatch[1], addDaysIso(baseDate, 1)) : addDaysIso(baseDate, 1);

  const imgMatch = text.match(/https:\/\/(?:images-eu\.ssl-images-amazon\.com|m\.media-amazon\.com)\/[^\s"'<>]+/i);
  const imageUrl = imgMatch && isValidHttpsUrl(imgMatch[0]) ? cleanStr(imgMatch[0], 400) : '';

  return {
    type: 'order',
    orderId,
    asin,
    productName,
    qty,
    shipBy,
    imageUrl,
    date: baseDate,
  };
}

export function parsePickupOtpEmail({ subject = '', body = '', dateIso = '' } = {}) {
  const text = `${String(subject ?? '')}\n${String(body ?? '')}`;
  if (LOGIN_OTP_RE.test(text)) return null;
  if (!PICKUP_CONTEXT_RE.test(text)) return null;

  const baseDate = normalizeDateIso(dateIso, cairoTodayIso());
  if (isCairoFriday(baseDate)) {
    return { type: 'pickup_otp', skipped: true, reason: 'friday_day_off', date: baseDate };
  }
  // Strictly require an explicit OTP/code label adjacent to the 6-digit token (no bare fallback).
  const otpMatch = text.match(
    /(?:otp|one[- ]time(?:\s*password)?|handover\s*code|pickup\s*code|رمز(?:\s*التحقق|\s*التسليم)?|كود(?:\s*التسليم)?)\s*[:：\-]?\s*(\d{6})\b/i
  );
  if (!otpMatch) return null;
  const retMatch = text.match(/(?:returns?|مرتجعات|عدد المرتجعات)\s*[:：]?\s*(\d{1,3})/i);
  return {
    type: 'pickup_otp',
    skipped: false,
    date: baseDate,
    otp: otpMatch[1],
    returnsCount: retMatch ? clampInt(retMatch[1], 0, 500, 0) : null,
  };
}

export function parseReturnNotificationEmail({ subject = '', body = '', dateIso = '' } = {}) {
  const text = `${String(subject ?? '')}\n${String(body ?? '')}`;
  if (!/(return notification|proof of delivery|مرتجع|إشعار إرجاع)/i.test(text)) {
    return null;
  }
  const baseDate = normalizeDateIso(dateIso, cairoTodayIso());
  const orderMatch = text.match(ORDER_ID_RE);
  const trackingMatch = text.match(/\b(AEG[A-Z0-9]{8,16}|[A-Z]{2,4}\d{8,14})\b/);
  const otpMatch = text.match(/(?:otp|رمز)\s*[:：\-]?\s*(\d{6})\b/i);
  const reasonMatch = text.match(/(?:reason|السبب)\s*[:：]\s*([^\r\n]{2,120})/i);
  const productMatch = text.match(/(?:product|item|المنتج)\s*[:：]\s*([^\r\n]{2,200})/i);
  if (!orderMatch && !trackingMatch) return null;
  return {
    type: 'return',
    date: baseDate,
    orderId: orderMatch ? orderMatch[1] : '',
    trackingNumber: trackingMatch ? trackingMatch[1] : '',
    otp: otpMatch ? otpMatch[1] : '',
    returnReason: cleanStr(reasonMatch ? reasonMatch[1] : '', 120),
    productName: cleanStr(productMatch ? productMatch[1] : '', 220),
  };
}

export function parseSafeTEmail({ subject = '', body = '', dateIso = '' } = {}) {
  const text = `${String(subject ?? '')}\n${String(body ?? '')}`;
  if (!/(safe[- ]?t|مطالبة\s*safe)/i.test(text)) {
    return null;
  }
  const baseDate = normalizeDateIso(dateIso, cairoTodayIso());
  const orderMatch = text.match(ORDER_ID_RE);
  const claimMatch = text.match(CLAIM_ID_RE);
  if (!orderMatch && !claimMatch) return null;

  let status = 'Open';
  // Check explicit denials first, then pending/not-yet/under-review, then clause-bounded negated approvals.
  const explicitDeniedRe =
    /(?:\b(?:denied|rejected|declined|declining|refused(?!\s+delivery)|disapproved|unapproved|ineligible)\b|غير\s*مقبول|غير\s*مؤهل|تم\s*الرفض|مرفوضة?)/i;
  const underReviewRe =
    /(?:\bnot\s+yet\s+(?:approved|granted|reimbursed|reviewed|decided)\b|\bunder\s*review\b|\binvestigating\b|قيد\s*المراجعة)/i;
  const negatedApprovalRe =
    /(?:\b(?:not|never|no|cannot|can['\u2019]t|won['\u2019]t|don['\u2019]t|doesn['\u2019]t|wouldn['\u2019]t|shouldn['\u2019]t|isn['\u2019]t|aren['\u2019]t|wasn['\u2019]t|weren['\u2019]t|hasn['\u2019]t|haven['\u2019]t|didn['\u2019]t|couldn['\u2019]t|unable\s+to)\b[^.;,:\n]{0,45}\b(?:grant(?:ed)?|approv(?:e|ed)|reimburs(?:e|ed)|eligib(?:le|ility))\b|لم\s*(?:يتم|تتم)\s*(?:التعويض|الموافقة|قبول)|لن\s*(?:يتم|تتم)\s*(?:التعويض|الموافقة)|لا\s*(?:يمكن|تستحق|يستحق|نوافق))/i;

  if (explicitDeniedRe.test(text)) {
    status = 'Denied';
  } else if (underReviewRe.test(text)) {
    status = 'Under Review';
  } else if (negatedApprovalRe.test(text)) {
    status = 'Denied';
  } else if (/(?:action\s*required|information\s*needed|مطلوب\s*إجراء|معلومات\s*إضافية)/i.test(text)) {
    status = 'Action Required';
  } else if (/(?:\bgranted\b|\breimbursed\b|\bapproved\b|تم\s*التعويض|تمت\s*الموافقة|مقبولة)/i.test(text)) {
    status = 'Granted';
  }

  if (!SAFET_STATUSES.includes(status)) status = 'Open';

  return {
    type: 'safet',
    orderId: orderMatch ? orderMatch[1] : '',
    claimId: claimMatch ? claimMatch[1] : '',
    status,
    date: addDaysIso(baseDate, 2),
    reason: cleanStr(String(subject ?? '') || 'إشعار Safe-T من أمازون', 240),
  };
}

export function parseDeductionEmail({ subject = '', body = '', dateIso = '' } = {}) {
  const text = `${String(subject ?? '')}\n${String(body ?? '')}`;
  if (!/(refund\s+initiated|استرداد|خصم)/i.test(text)) {
    return null;
  }
  const orderMatch = text.match(ORDER_ID_RE);
  if (!orderMatch) return null;
  const baseDate = normalizeDateIso(dateIso, cairoTodayIso());
  const refundMatch = text.match(/([\d,.]+)\s*(?:EGP|ج\.م)/i);
  const totalRefund = refundMatch ? clampNum(refundMatch[1].replace(/,/g, ''), 0, 1000000, 0) : 0;
  const reasonMatch = text.match(/(?:refund\s*reason|reason|السبب)\s*[:：]\s*([^\r\n]{2,120})/i);
  const asinExplicit = text.match(/(?:ASIN)\s*[:：\-]?\s*([A-Z0-9]{10})/i);
  const asinMatch = asinExplicit || text.match(ASIN_RE);
  const productMatch = text.match(/(?:product|item|المنتج)\s*[:：]\s*([^\r\n]{2,200})/i);
  const isRefused = /refused\s*delivery|رفض\s*الاستلام/i.test(text);
  const refundReason = isRefused ? 'Refused Delivery' : cleanStr(reasonMatch ? reasonMatch[1] : 'Refund Initiated', 120);

  return {
    type: 'deduction',
    date: baseDate,
    orderId: orderMatch[1],
    totalRefund,
    asin: asinMatch ? asinMatch[1].toUpperCase() : '',
    productName: cleanStr(productMatch ? productMatch[1] : '', 220),
    refundReason,
  };
}

export function classifyAndParseEmail(emailObj) {
  return (
    parseAmazonOrderEmail(emailObj) ||
    parseSafeTEmail(emailObj) ||
    parseDeductionEmail(emailObj) ||
    parseReturnNotificationEmail(emailObj) ||
    parsePickupOtpEmail(emailObj) || { type: 'ignored' }
  );
}

export function buildDedupId(emailObj = {}) {
  const rawId = String(emailObj.messageId ?? '').trim().toLowerCase();
  if (rawId) {
    const idHash = crypto.createHash('sha256').update(rawId).digest('hex').slice(0, 32);
    return `gmail_${idHash}`;
  }
  const fullPayload = `${String(emailObj.subject ?? '')}|${String(emailObj.dateIso ?? '')}|${String(emailObj.body ?? '')}`;
  const hash = crypto.createHash('sha256').update(fullPayload).digest('hex').slice(0, 32);
  return `gmail_${hash}`;
}

export async function ingestEmailPayload(
  emailObj,
  actor = { uid: 'system-gmail', email: 'system', name: 'Gmail Sync' },
  { dryRun = false, trustedSource = 'unverified' } = {}
) {
  const safeObj = emailObj && typeof emailObj === 'object' ? emailObj : {};
  const parsed = classifyAndParseEmail(safeObj);
  if (parsed.type === 'ignored') {
    return { status: 'ignored', parsed };
  }
  if (parsed.type === 'pickup_otp' && parsed.skipped) {
    return { status: 'skipped', reason: parsed.reason, parsed };
  }

  if (trustedSource !== 'admin_manual') {
    const authOk = verifyAmazonEmailAuth({
      from: safeObj.from || '',
      authResults: safeObj.authResults || '',
    });
    if (!authOk) {
      return { status: 'rejected_unverified', reason: 'unverified_sender_or_auth', parsed };
    }
  }

  if (dryRun) {
    return { status: 'dry_run', parsed };
  }

  const dedupId = buildDedupId(safeObj);
  const eventRef = db.collection('integration_events').doc(dedupId);
  const now = new Date().toISOString();

  try {
    await eventRef.create({
      source: 'gmail',
      type: parsed.type,
      orderId: parsed.orderId || '',
      processedAt: now,
    });
  } catch (err) {
    if (isAlreadyExistsErr(err)) {
      return { status: 'duplicate', parsed };
    }
    throw err;
  }

  let rejectedMismatch = false;
  let safetLifecycleArgs = null;
  let refusedTaskArgs = null;

  try {
    if (parsed.type === 'order') {
      const docId = `${parsed.orderId}_${parsed.asin}`;
      const orderRef = db.collection('amazon_orders').doc(docId);
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(orderRef);
        if (!snap.exists) {
          tx.set(orderRef, {
            orderId: parsed.orderId,
            asin: parsed.asin,
            productName: parsed.productName,
            qty: parsed.qty,
            purchasedQty: 0,
            shipBy: parsed.shipBy,
            status: 'قيد المراجعة',
            opsNotes: '',
            preferredStore: '',
            imageUrl: parsed.imageUrl || '',
            createdAt: now,
            updatedAt: now,
          });
        }
      });
    } else if (parsed.type === 'pickup_otp') {
      const pRef = db.collection('amazon_mgmt2027').doc(`pickup_${parsed.date}`);
      await db.runTransaction(async (tx) => {
        const pSnap = await tx.get(pRef);
        const cur = pSnap.exists ? pSnap.data() : {};
        tx.set(
          pRef,
          {
            tab: 'pickup',
            date: parsed.date,
            otp: cur.otp ? cur.otp : parsed.otp,
            status: cur.status === 'Done' ? 'Done' : 'Pending',
            assignedTo: cur.assignedTo || actor.name || 'Mohamed',
            note: cur.note || '',
            ordersScanned: Array.isArray(cur.ordersScanned) ? cur.ordersScanned : [],
            returnsCount:
              parsed.returnsCount !== null && !cur.returnsCount
                ? parsed.returnsCount
                : cur.returnsCount || 0,
            updatedAt: now,
          },
          { merge: true }
        );
      });
    } else if (parsed.type === 'return') {
      const docKey = parsed.trackingNumber || parsed.orderId;
      const rRef = db.collection('amazon_mgmt2027').doc(`ret_${docKey.replace(/[^A-Za-z0-9_-]/g, '')}`);
      await db.runTransaction(async (tx) => {
        const rSnap = await tx.get(rRef);
        const cur = rSnap.exists ? rSnap.data() : {};
        tx.set(
          rRef,
          {
            tab: 'returns',
            orderId: cur.orderId || parsed.orderId || '',
            title: cur.title || parsed.productName || parsed.trackingNumber,
            date: cur.date || parsed.date,
            status: cur.confirmed
              ? 'Confirmed'
              : ['Delivered', 'Returned'].includes(cur.status)
                ? cur.status
                : 'Pending Confirmation',
            confirmed: Boolean(cur.confirmed),
            otp: cur.otp || parsed.otp || '',
            note: cur.note || (parsed.trackingNumber ? `تتبع: ${parsed.trackingNumber}` : ''),
            refundReason: cur.refundReason || parsed.returnReason || '',
            updatedAt: now,
          },
          { merge: true }
        );
      });
    } else if (parsed.type === 'safet') {
      await db.runTransaction(async (tx) => {
        let targetRef = null;
        let cur = null;

        if (parsed.claimId) {
          const claimRef = db.collection('amazon_mgmt2027').doc(`safet_${parsed.claimId.replace(/[^A-Za-z0-9_-]/g, '')}`);
          const claimSnap = await tx.get(claimRef);
          if (claimSnap.exists) {
            targetRef = claimRef;
            cur = claimSnap.data();
          }
        }
        if (!targetRef && parsed.orderId) {
          const byOrderSnap = await tx.get(
            db.collection('amazon_mgmt2027').where('tab', '==', 'safet').where('orderId', '==', parsed.orderId).limit(1)
          );
          if (!byOrderSnap.empty) {
            targetRef = byOrderSnap.docs[0].ref;
            cur = byOrderSnap.docs[0].data();
          }
        }
        if (!targetRef) {
          const docKey = parsed.claimId || parsed.orderId;
          targetRef = db.collection('amazon_mgmt2027').doc(`safet_${docKey.replace(/[^A-Za-z0-9_-]/g, '')}`);
        }

        if (cur && parsed.orderId && cur.orderId && parsed.orderId !== cur.orderId) {
          rejectedMismatch = true;
          return;
        }
        if (cur && parsed.claimId && cur.claimId && parsed.claimId !== cur.claimId) {
          rejectedMismatch = true;
          return;
        }

        const alreadyClosed = cur && (cur.status === 'Granted' || cur.status === 'Denied');
        const nextStatus = alreadyClosed ? cur.status : parsed.status;
        const nextDate = cur?.date && alreadyClosed ? cur.date : parsed.date;
        const nextOrderId = parsed.orderId || cur?.orderId || '';
        const nextClaimId = parsed.claimId || cur?.claimId || '';

        tx.set(
          targetRef,
          {
            tab: 'safet',
            orderId: nextOrderId,
            claimId: nextClaimId,
            title: alreadyClosed && cur?.title ? cur.title : parsed.reason,
            date: nextDate,
            status: nextStatus,
            note: cur?.note || '',
            assignedTo: cur?.assignedTo || actor.name || 'Mohamed',
            updatedAt: now,
          },
          { merge: true }
        );
        safetLifecycleArgs = [nextOrderId, nextStatus, nextDate, nextClaimId, actor];
      });
    } else if (parsed.type === 'deduction') {
      const docKey = `${parsed.orderId}_${parsed.asin || parsed.date}`;
      const dRef = db.collection('amazon_mgmt2027').doc(`ded_${docKey.replace(/[^A-Za-z0-9_-]/g, '')}`);
      await db.runTransaction(async (tx) => {
        const dSnap = await tx.get(dRef);
        if (!dSnap.exists) {
          tx.set(dRef, {
            tab: 'deduction',
            orderId: parsed.orderId,
            title: parsed.productName || `Deduction ${parsed.orderId}`,
            date: parsed.date,
            status: 'Pending',
            refundReason: parsed.refundReason,
            itemCost: parsed.totalRefund,
            note: parsed.asin ? `ASIN: ${parsed.asin}` : '',
            assignedTo: actor.name || 'Mohamed',
            updatedAt: now,
          });
        }
      });
      if (/refused\s*delivery/i.test(parsed.refundReason)) {
        refusedTaskArgs = [parsed.orderId, parsed.date, actor];
      }
    }
    if (!rejectedMismatch) {
      if (safetLifecycleArgs) {
        await syncSafeTLifecycle(...safetLifecycleArgs);
      }
      if (refusedTaskArgs) {
        await syncRefusedDeliveryTask(...refusedTaskArgs);
      }
    }
  } catch (err) {
    await eventRef.delete().catch(() => {});
    throw err;
  }

  if (rejectedMismatch) {
    return { status: 'rejected_mismatch', parsed };
  }

  await recordAudit(
    actor,
    'totos_amazon_store',
    `gmail_ingest_${parsed.type}`,
    `استيراد إيميل (${parsed.type}) ${parsed.orderId || parsed.claimId || parsed.date || ''}`
  );
  return { status: 'imported', parsed };
}

function decodeBase64Url(str) {
  if (!str) return '';
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized, 'base64').toString('utf8');
}

function extractBodyText(payload, depth = 0) {
  if (!payload || depth > 10) return '';
  if (payload.body?.data && (!payload.mimeType || payload.mimeType.startsWith('text/'))) {
    const rawText = decodeBase64Url(String(payload.body.data).slice(0, 32000));
    if (String(payload.mimeType || '').toLowerCase() === 'text/html') {
      return rawText
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .slice(0, 8000);
    }
    return rawText.replace(/<[^>]+>/g, ' ').slice(0, 8000);
  }
  if (Array.isArray(payload.parts)) {
    const plain = payload.parts.find((p) => p.mimeType === 'text/plain' && p.body?.data);
    if (plain) return decodeBase64Url(String(plain.body.data).slice(0, 32000)).slice(0, 8000);
    for (const part of payload.parts) {
      const sub = extractBodyText(part, depth + 1);
      if (sub) return sub;
    }
  }
  return '';
}

export async function runGmailOAuthSync({
  job = 'all',
  actor = { uid: 'system-gmail', email: 'system', name: 'Gmail Sync' },
} = {}) {
  const clientId = process.env.GMAIL_OAUTH_CLIENT_ID || '';
  const clientSecret = process.env.GMAIL_OAUTH_CLIENT_SECRET || '';
  const refreshToken = process.env.GMAIL_OAUTH_REFRESH_TOKEN || '';
  const now = new Date().toISOString();
  const cfgRef = db.collection('integration_settings').doc('gmail');
  const cfgSnap = await cfgRef.get();
  const cfg = cfgSnap.exists ? cfgSnap.data() : {};

  if (!clientId || !clientSecret || !refreshToken) {
    await cfgRef.set(
      {
        lastSyncAt: now,
        lastStatus: 'standby',
        lastMessage: 'وضع التوازي الآمن: بانتظار ربط مفاتيح Gmail OAuth',
        updatedAt: now,
      },
      { merge: true }
    );
    return {
      success: true,
      configured: false,
      mode: 'standby',
      message: 'محرك مزامنة Gmail جاهز في وضع التوازي الآمن بانتظار ربط مفاتيح OAuth.',
    };
  }

  if (cfg.enabled === false) {
    return {
      success: true,
      configured: true,
      mode: 'paused',
      message: 'مزامنة Gmail موقوفة مؤقتاً من الإعدادات.',
    };
  }

  if (job === 'pickup_otp' && !isWithinCairoPickupWindow()) {
    return {
      success: true,
      configured: true,
      mode: 'outside_window',
      imported: 0,
      message: 'خارج نافذة PickUp (9ص–2م القاهرة).',
    };
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const tokenJson = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenJson.access_token) {
    await cfgRef.set(
      { lastSyncAt: now, lastStatus: 'error', lastMessage: 'فشل تحديث رمز Gmail', updatedAt: now },
      { merge: true }
    );
    throw new Error('تعذر الحصول على رمز وصول Gmail.');
  }

  const senderFilter = 'from:(amazon.eg OR amazon.com OR amazon.ae) -in:drafts -in:sent';
  const queryMap = {
    orders: `${senderFilter} ("Sold, ship now" OR "تم البيع، اشحن الآن") newer_than:7d`,
    pickup_otp: `${senderFilter} ("Easy Ship" OR "Pickup" OR "handover") OTP -"sign-in" -"sign in" -"password" -"login" -"verification code" newer_than:2d`,
    mgmt2027: `${senderFilter} ("Return Notification" OR "SAFE-T" OR "refund initiated") newer_than:14d`,
    all: `${senderFilter} ("Sold, ship now" OR "تم البيع، اشحن الآن" OR "Return Notification" OR "SAFE-T" OR "refund initiated" OR "Easy Ship") -"sign-in" -"password" -"login" newer_than:7d`,
  };
  const q = encodeURIComponent(queryMap[job] || queryMap.all);
  const headers = { Authorization: `Bearer ${tokenJson.access_token}` };
  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=25&q=${q}`,
    { headers, signal: AbortSignal.timeout(10000) }
  );
  if (!listRes.ok) {
    await cfgRef.set(
      { lastSyncAt: now, lastStatus: 'error', lastMessage: `تعذر جلب قائمة الرسائل (${listRes.status})`, updatedAt: now },
      { merge: true }
    );
    throw new Error(`فشل جلب رسائل Gmail (HTTP ${listRes.status}).`);
  }
  const listJson = await listRes.json().catch(() => ({}));
  const messages = Array.isArray(listJson.messages) ? listJson.messages : [];

  const stats = { scanned: 0, imported: 0, duplicate: 0, ignored: 0, rejected: 0 };
  for (const m of messages) {
    const msgRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=full`,
      { headers, signal: AbortSignal.timeout(10000) }
    );
    if (!msgRes.ok) continue;
    const msg = await msgRes.json();
    const hdrs = msg.payload?.headers || [];
    const getHdr = (name) => hdrs.find((h) => h.name?.toLowerCase() === name)?.value || '';
    const fromHeaders = hdrs.filter((h) => h?.name?.toLowerCase() === 'from');
    const subject = getHdr('subject');
    const from = fromHeaders.length === 1 ? String(fromHeaders[0].value || '') : '';
    const authResults = extractTopmostGmailAuthResults(hdrs);
    const dateHdr = getHdr('date');
    const messageId = getHdr('message-id') || m.id;
    const body = extractBodyText(msg.payload);

    const out = await ingestEmailPayload(
      { messageId, from, authResults, subject, body, dateIso: dateHdr },
      actor,
      { trustedSource: 'gmail_oauth' }
    );
    stats.scanned += 1;
    if (out.status === 'imported') stats.imported += 1;
    else if (out.status === 'duplicate') stats.duplicate += 1;
    else if (String(out.status).startsWith('rejected')) stats.rejected += 1;
    else stats.ignored += 1;
  }

  await cfgRef.set(
    {
      lastSyncAt: now,
      lastStatus: 'ok',
      lastMessage: `تم فحص ${stats.scanned} واستيراد ${stats.imported} (مرفوض: ${stats.rejected})`,
      totalImported: FieldValue.increment(stats.imported),
      updatedAt: now,
    },
    { merge: true }
  );
  return { success: true, configured: true, mode: 'active', job, stats };
}
