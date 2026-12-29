/**
 * Amazon Egypt Order Email Parser (English & Arabic)
 * - Extracts Order ID, Ship By, and ALL line items (ASIN, Product Name, Qty, Expected Unit Price).
 * - Strictly ignores/strips customer PII (name, phone, address).
 * - Composite deduplication key: `${orderId}_${asin}`.
 */

const ORDER_ID_RE = /(?:Order\s*ID|رقم\s*الطلب)\s*[:：#]?\s*(\d{3}-\d{7}-\d{7})/i;
const SHIP_BY_RE = /(?:Ship\s*by|الشحن\s*قبل|اشحن\s*قبل)\s*[:：]?\s*(\d{4}-\d{2}-\d{2})/i;
const ORDER_DATE_RE = /(?:Order\s*Date|تاريخ\s*الطلب)\s*[:：]?\s*(\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?)/i;

const SUBJECT_VALID_RE = /(?:sold,\s*ship\s*now|تم\s*البيع[،,]?\s*اشحن\s*الآن)/i;

/**
 * Splits multi-item email bodies into per-item blocks and extracts every (ASIN, name, qty, price).
 * Supports both English and Arabic Amazon Seller order notifications.
 */
export function parseAmazonOrderEmail(rawEmail) {
  const subject = String(rawEmail?.subject || '').trim();
  const body = String(rawEmail?.body || '').trim();
  const receivedAt = String(rawEmail?.receivedAt || new Date().toISOString().slice(0, 16).replace('T', ' '));

  if (!SUBJECT_VALID_RE.test(subject)) {
    return { valid: false, reason: 'subject_not_order_notification', items: [] };
  }

  const orderMatch = body.match(ORDER_ID_RE) || subject.match(/(\d{3}-\d{7}-\d{7})/);
  if (!orderMatch) {
    return { valid: false, reason: 'missing_order_id', items: [] };
  }
  const orderId = orderMatch[1];

  const shipByMatch = body.match(SHIP_BY_RE);
  const shipBy = shipByMatch ? shipByMatch[1] : receivedAt.slice(0, 10);

  const orderDateMatch = body.match(ORDER_DATE_RE);
  const orderDate = orderDateMatch ? orderDateMatch[1] : receivedAt;

  // Split into item blocks using "---" or "Item #" / "الصنف" markers, or treat whole body as 1 block
  const rawBlocks = body
    .split(/(?:\r?\n\s*---+\s*\r?\n|\r?\n(?=(?:Item\s*\d*|الصنف\s*\d*)\s*[:：]))/i)
    .map((b) => b.trim())
    .filter(Boolean);

  const items = [];
  const seenAsinsInEmail = new Set();

  for (const block of rawBlocks) {
    const asinMatch = block.match(/(?:ASIN|رقم\s*ASIN)\s*[:：]?\s*(B0[A-Z0-9]{8})/i);
    if (!asinMatch) continue;
    const asin = asinMatch[1].toUpperCase();
    if (seenAsinsInEmail.has(asin)) continue;
    seenAsinsInEmail.add(asin);

    const qtyMatch = block.match(/(?:Quantity|Qty|الكمية)\s*[:：]?\s*(\d+)/i);
    const qty = Math.max(1, Number(qtyMatch ? qtyMatch[1] : 1));

    const nameEnMatch = block.match(/(?:Product\s*Name|Item\s*Name|Product)\s*[:：]\s*(.+)/i);
    const nameArMatch = block.match(/(?:اسم\s*المنتج|المنتج)\s*[:：]\s*(.+)/i);

    const nameAr = (nameArMatch?.[1] || nameEnMatch?.[1] || `منتج أمازون (${asin})`).trim();
    const nameEn = (nameEnMatch?.[1] || nameArMatch?.[1] || `Amazon Item (${asin})`).trim();

    const priceMatch = block.match(/(?:Price|Unit\s*Price|السعر)\s*[:：]?\s*([\d,.]+)/i);
    const unitPriceEgp = priceMatch
      ? Math.max(0, Number(priceMatch[1].replace(/,/g, '')))
      : 0;

    items.push({
      id: `${orderId}_${asin}`,
      orderId,
      asin,
      orderDate,
      shipBy,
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

  if (items.length === 0) {
    return { valid: false, reason: 'no_asins_found', items: [] };
  }

  return { valid: true, orderId, shipBy, items };
}
