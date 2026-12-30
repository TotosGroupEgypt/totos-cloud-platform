#!/usr/bin/env node
/**
 * Runs the UNMODIFIED Phase 2 Part 1 orderEmailParser on a sanitized-emails.json file
 * and prints a Markdown comparison table:
 *   | الملف | رقم الطلب | ASIN | الكمية | Ship by | حالة القراءة |
 *
 * Usage:
 *   node erp-v2/scripts/test-parser-on-sanitized.mjs "C:\Users\Totos\Desktop\totos-sanitized-emails\sanitized-emails.json"
 */

import fs from 'node:fs';
import { parseAmazonOrderEmail } from '../server/services/orderEmailParser.mjs';

const jsonPath = process.argv[2];
if (!jsonPath || !fs.existsSync(jsonPath)) {
  console.error('Usage: node test-parser-on-sanitized.mjs "<path/to/sanitized-emails.json>"');
  process.exit(1);
}

const emails = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

console.log('| # | الملف | رقم الطلب | ASIN | الكمية | Ship by | حالة القراءة |');
console.log('|---:|---|---|---|---:|---|---|');

let rowNum = 0;
let completeCount = 0;
let needsReviewCount = 0;

for (const em of emails) {
  const parsed = parseAmazonOrderEmail(em);
  const label = em.messageId || em.sourceFile || '—';

  if (!parsed.valid || parsed.items.length === 0) {
    rowNum += 1;
    needsReviewCount += 1;
    console.log(
      `| ${rowNum} | ${label} | ${parsed.orderId || '—'} | — | — | ${parsed.shipBy || '—'} | يحتاج مراجعة (${parsed.reasonAr}) |`
    );
    continue;
  }

  for (const item of parsed.items) {
    rowNum += 1;
    if (parsed.needsReview) {
      needsReviewCount += 1;
    } else {
      completeCount += 1;
    }
    const statusText = parsed.needsReview
      ? `يحتاج مراجعة (${parsed.reasonAr})`
      : 'مقروء بالكامل ✅';
    console.log(
      `| ${rowNum} | ${label} | ${item.orderId} | ${item.asin} | ${item.qty} | ${parsed.shipBy || '—'} | ${statusText} |`
    );
  }
}

console.log('');
console.log(`الإجمالي: ${emails.length} إيميل · صفوف مقروءة بالكامل: ${completeCount} · يحتاج مراجعة: ${needsReviewCount}`);
