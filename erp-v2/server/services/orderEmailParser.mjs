/**
 * Amazon Egypt Order Email Parser (English & Arabic — Real Seller Central + Sample formats)
 * - Extracts Order ID, Ship By (ISO, English dates like "Tue, Dec 29, 2026" or "Dec 29, 2026", DD/MM/YYYY, Arabic digits),
 *   and ALL line items (ASIN, Product Name, Qty, Expected Unit Price).
 * - Strictly ignores/strips customer PII (name, phone, address).
 * - Returns `needsReview: true` with explicit `missingFields` & `reasonAr` whenever ANY required field is missing
 *   so NO email is ever silently dropped.
 */

const ORDER_ID_RE = /(?:Order\s*ID|Order\s*#|رقم\s*الطلب)\s*[:：#]?\s*(\d{3}-\d{7}-\d{7})/i;
const RAW_ORDER_ID_RE = /\b(\d{3}-\d{7}-\d{7})\b/;
const SUBJECT_VALID_RE = /(?:sold,\s*ship\s*now|تم\s*البيع[،,]?\s*اشحن\s*الآن|order|طلب)/i;

const MONTH_MAP = {
  jan: '01', january: '01', يناير: '01',
  feb: '02', february: '02', فبراير: '02',
  mar: '03', march: '03', مارس: '03',
  apr: '04', april: '04', أبريل: '04', ابريل: '04',
  may: '05', مايو: '05',
  jun: '06', june: '06', يونيو: '06',
  jul: '07', july: '07', يوليو: '07',
  aug: '08', august: '08', أغسطس: '08', اغسطس: '08',
  sep: '09', sept: '09', september: '09', سبتمبر: '09',
  oct: '10', october: '10', أكتوبر: '10', اكتوبر: '10',
  nov: '11', november: '11', نوفمبر: '11',
  dec: '12', december: '12', ديسمبر: '12',
};

function normalizeDigits(str) {
  return String(str || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export function normalizeDateString(raw) {
  const s = normalizeDigits(raw).trim();
  if (!s) return '';

  // 1. YYYY-MM-DD
  const iso = s.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }

  // 3. English "Dec 29, 2026" or "Tue, Dec 29, 2026"
  const mdy = s.match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (mdy) {
    const mm = MONTH_MAP[mdy[1].toLowerCase()];
    if (mm) return `${mdy[3]}-${mm}-${mdy[2].padStart(2, '0')}`;
  }

  // 4. "29 Dec 2026" or Arabic "29 ديسمبر 2026"
  const dMy = s.match(/(\d{1,2})\s+([A-Za-z\u0600-\u06FF]+)[,،]?\s+(\d{4})/);
  if (dMy) {
    const mm = MONTH_MAP[dMy[2].toLowerCase()];
    if (mm) return `${dMy[3]}-${mm}-${dMy[1].padStart(2, '0')}`;
  }

  return '';
}

function extractShipBy(text) {
  const re = /(?:Ship\s*by|Dispatch\s*by|الشحن\s*قبل|اشحن\s*قبل|تاريخ\s*الشحن)\s*[:：]?\s*([^\r\n]+)/gi;
  for (const m of String(text || '').matchAll(re)) {
    const parsed = normalizeDateString(m[1]);
    if (parsed) return parsed;
  }
  return '';
}

function extractOrderDate(body) {
  const lineMatch = body.match(
    /(?:Order\s*Date|تاريخ\s*الطلب)\s*[:：]?\s*([^\r\n]+)/i
  );
  if (!lineMatch) return '';
  const raw = normalizeDigits(lineMatch[1]).trim();
  const datePart = normalizeDateString(raw);
  if (!datePart) return '';
  const timePart = raw.match(/(\d{1,2}:\d{2})/);
  return timePart ? `${datePart} ${timePart[1].padStart(5, '0')}` : datePart;
}

export function parseAmazonOrderEmail(rawEmail) {
  const subject = normalizeDigits(String(rawEmail?.subject || '')).trim();
  // Normalize per-line indentation (Amazon HTML emails have heavy leading spaces/tabs)
  const body = normalizeDigits(String(rawEmail?.body || ''))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .join('\n')
    .trim();
  const receivedAt = String(
    rawEmail?.receivedAt || new Date().toISOString().slice(0, 16).replace('T', ' ')
  );

  const missingFields = [];

  if (!SUBJECT_VALID_RE.test(subject) && !ORDER_ID_RE.test(body)) {
    return {
      valid: false,
      needsReview: true,
      reason: 'subject_not_order_notification',
      reasonAr: 'عنوان الإيميل لا يطابق صيغة إشعار طلب أمازون',
      missingFields: ['subject', 'orderId'],
      orderId: '',
      shipBy: '',
      items: [],
    };
  }

  const orderMatch =
    body.match(ORDER_ID_RE) || subject.match(RAW_ORDER_ID_RE) || body.match(RAW_ORDER_ID_RE);
  if (!orderMatch) {
    return {
      valid: false,
      needsReview: true,
      reason: 'missing_order_id',
      reasonAr: 'تعذّر استخراج رقم الطلب (Order ID) من الإيميل',
      missingFields: ['orderId'],
      orderId: '',
      shipBy: '',
      items: [],
    };
  }
  const orderId = orderMatch[1];

  const orderLevelShipBy = extractShipBy(body);
  const orderDate = extractOrderDate(body) || receivedAt;

  // Split into item blocks by "---", per-item "Ship by:", or "Item N:" / "الصنف N:"
  const rawBlocks = body
    .split(/(?:\n---+\n|\n(?=(?:Ship\s*by|Dispatch\s*by|الشحن\s*قبل|Item\s*\d*|الصنف\s*\d*)\s*[:：]))/i)
    .map((b) => b.trim())
    .filter(Boolean);

  // Merge leading "Ship by: ..." chunk with its immediately following "Item: ..." chunk when split separately
  const mergedBlocks = [];
  for (const chunk of rawBlocks) {
    const hasAsin = /\bB0[A-Z0-9]{8}\b/i.test(chunk);
    const isShipByOnly = !hasAsin && /^(?:Ship\s*by|Dispatch\s*by|الشحن\s*قبل)\s*[:：]/i.test(chunk);
    if (isShipByOnly) {
      mergedBlocks.push(chunk);
    } else if (
      mergedBlocks.length > 0 &&
      !/\bB0[A-Z0-9]{8}\b/i.test(mergedBlocks[mergedBlocks.length - 1]) &&
      /^(?:Ship\s*by|Dispatch\s*by|الشحن\s*قبل)\s*[:：]/i.test(mergedBlocks[mergedBlocks.length - 1])
    ) {
      mergedBlocks[mergedBlocks.length - 1] = `${mergedBlocks[mergedBlocks.length - 1]}\n${chunk}`;
    } else {
      mergedBlocks.push(chunk);
    }
  }

  // If any single block still contains multiple ASINs, split right before each Item/Product/SKU/ASIN line
  const expandedBlocks = [];
  for (const b of mergedBlocks) {
    const asinMatches = [...b.matchAll(/\b(B0[A-Z0-9]{8})\b/gi)];
    if (asinMatches.length <= 1) {
      expandedBlocks.push(b);
    } else {
      const splitOnItem = b
        .split(/\n(?=(?:Ship\s*by|Item\s*Name|Product\s*Name|Item|Product|اسم\s*المنتج|المنتج|SKU|ASIN)\s*[:：])/i)
        .map((s) => s.trim())
        .filter(Boolean);
      let buf = '';
      for (const chunk of splitOnItem) {
        if (buf && /\bB0[A-Z0-9]{8}\b/i.test(buf) && /\bB0[A-Z0-9]{8}\b/i.test(chunk)) {
          expandedBlocks.push(buf);
          buf = chunk;
        } else {
          buf = buf ? `${buf}\n${chunk}` : chunk;
        }
      }
      if (buf) expandedBlocks.push(buf);
    }
  }

  const items = [];
  const seenAsinsInEmail = new Set();

  for (const block of expandedBlocks) {
    const asinMatch =
      block.match(/(?:ASIN|SKU|رقم\s*ASIN)\s*[:：]?\s*(B0[A-Z0-9]{8})/i) ||
      block.match(/\b(B0[A-Z0-9]{8})\b/i);
    if (!asinMatch) continue;
    const asin = asinMatch[1].toUpperCase();
    if (seenAsinsInEmail.has(asin)) continue;
    seenAsinsInEmail.add(asin);

    const blockShipBy = extractShipBy(block) || orderLevelShipBy;
    if (!blockShipBy && !missingFields.includes('shipBy')) {
      missingFields.push('shipBy');
    }

    const qtyMatch = block.match(/(?:Quantity|Qty|الكمية)\s*[:：]?\s*(\d+)/i);
    if (!qtyMatch && !missingFields.includes('qty')) {
      missingFields.push('qty');
    }
    const qty = Math.max(1, Number(qtyMatch ? qtyMatch[1] : 1));

    const nameEnMatch = block.match(/(?:Product\s*Name|Item\s*Name|Item|Product)\s*[:：]\s*(.+)/i);
    const nameArMatch = block.match(/(?:اسم\s*المنتج|المنتج)\s*[:：]\s*(.+)/i);

    if (!nameEnMatch && !nameArMatch && !missingFields.includes('productName')) {
      missingFields.push('productName');
    }

    const nameAr = (nameArMatch?.[1] || nameEnMatch?.[1] || `منتج أمازون (${asin})`).trim();
    const nameEn = (nameEnMatch?.[1] || nameArMatch?.[1] || `Amazon Item (${asin})`).trim();

    const priceMatch = block.match(
      /(?:Price|Unit\s*Price|Item\s*Price|السعر)\s*[:：]?\s*(?:EGP|LE|ج\.م\.?|جنيه)?\s*([\d,.]+)/i
    );
    const unitPriceEgp = priceMatch
      ? Math.max(0, Number(priceMatch[1].replace(/,/g, '')))
      : 0;

    items.push({
      id: `${orderId}_${asin}`,
      orderId,
      asin,
      orderDate,
      shipBy: blockShipBy || receivedAt.slice(0, 10),
      qty,
      purchasedQty: 0,
      nameAr,
      nameEn,
      unitPriceEgp,
      amazonLink: `https://www.amazon.eg/dp/${asin}`,
      status: 'قيد المراجعة',
      opsNotes: '',
      suggestedStore: 'فتح الله — سموحة',
      warehouseStock: 0,
    });
  }

  const shipBy = orderLevelShipBy || items[0]?.shipBy || '';

  if (items.length === 0) {
    if (!orderLevelShipBy && !missingFields.includes('shipBy')) {
      missingFields.push('shipBy');
    }
    return {
      valid: false,
      needsReview: true,
      reason: 'no_asins_found',
      reasonAr: 'تم العثور على رقم الطلب ولكن تعذّر استخراج أي ASIN من الإيميل',
      missingFields: ['asin', ...missingFields],
      orderId,
      shipBy: orderLevelShipBy || '',
      items: [],
    };
  }

  const needsReview = missingFields.length > 0;
  const fieldLabels = {
    shipBy: 'موعد الشحن (Ship by)',
    qty: 'الكمية',
    productName: 'اسم المنتج',
  };
  const reasonAr = needsReview
    ? `تم استخراج الطلب جزئياً — حقول ناقصة تحتاج مراجعة: ${missingFields
        .map((f) => fieldLabels[f] || f)
        .join('، ')}`
    : '';

  return {
    valid: true,
    needsReview,
    reason: needsReview ? 'partial_parse' : '',
    reasonAr,
    missingFields,
    orderId,
    shipBy,
    items,
  };
}
