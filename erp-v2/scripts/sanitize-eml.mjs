#!/usr/bin/env node
/**
 * Local Zero-Dependency .eml Decoder & Customer PII Sanitizer (Windows / macOS / Linux)
 *
 * Usage:
 *   node sanitize-eml.mjs "C:\Users\Totos\Desktop\New folder" "C:\Users\Totos\Desktop\totos-sanitized-emails"
 *
 * - Decodes MIME headers (RFC 2047 UTF-8 Base64 / Quoted-Printable)
 * - Decodes multipart MIME bodies (text/plain preferred, text/html fallback with tags stripped)
 * - Decodes Content-Transfer-Encoding (base64 & quoted-printable)
 * - Redacts customer PII: emails, phone numbers, buyer/ship-to names, and street/delivery addresses
 * - NEVER prints original email content to stdout
 * - Writes clean .txt (for your visual review) and sanitized-emails.json (for parser testing)
 *   into a separate output folder OUTSIDE git.
 */

import fs from 'node:fs';
import path from 'node:path';

const inputDir = process.argv[2];
const outputDir =
  process.argv[3] ||
  (inputDir ? path.resolve(path.dirname(inputDir), 'totos-sanitized-emails') : '');

if (!inputDir) {
  console.error('Usage: node sanitize-eml.mjs "<input_eml_folder>" ["<output_clean_folder>"]');
  process.exit(1);
}

if (!fs.existsSync(inputDir) || !fs.statSync(inputDir).isDirectory()) {
  console.error(`Input folder not found: ${inputDir}`);
  process.exit(1);
}

// Guard: warn if outputDir is inside a .git repository
function isInsideGitRepo(dirPath) {
  let cur = path.resolve(dirPath);
  for (let i = 0; i < 10; i++) {
    if (fs.existsSync(path.join(cur, '.git'))) return true;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return false;
}

if (isInsideGitRepo(outputDir)) {
  console.error(
    `REFUSED: Output folder "${outputDir}" is inside a git repository. Choose a folder outside git.`
  );
  process.exit(1);
}

function decodeQuotedPrintable(input) {
  const unfolded = input.replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < unfolded.length; i++) {
    if (unfolded[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(unfolded.charCodeAt(i) & 0xff);
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function decodeRfc2047(headerVal) {
  return String(headerVal || '').replace(
    /=\?([^?]+)\?([BQ])\?([^?]+)\?=/gi,
    (_, _charset, enc, payload) => {
      try {
        if (enc.toUpperCase() === 'B') {
          return Buffer.from(payload, 'base64').toString('utf8');
        }
        return decodeQuotedPrintable(payload.replace(/_/g, ' '));
      } catch {
        return payload;
      }
    }
  );
}

function parseHeaders(rawHeaderBlock) {
  const unfolded = rawHeaderBlock.replace(/\r?\n[ \t]+/g, ' ');
  const headers = {};
  for (const line of unfolded.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (!headers[key]) headers[key] = val;
  }
  return headers;
}

function decodePartBody(rawBody, transferEncoding) {
  const enc = String(transferEncoding || '').trim().toLowerCase();
  if (enc === 'base64') {
    return Buffer.from(rawBody.replace(/\s+/g, ''), 'base64').toString('utf8');
  }
  if (enc === 'quoted-printable') {
    return decodeQuotedPrintable(rawBody);
  }
  return rawBody;
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try {
        return String.fromCodePoint(parseInt(dec, 10));
      } catch {
        return '';
      }
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function stripHtml(html) {
  const cleaned = html
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<head[\s\S]*?<\/head>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|tr|li|h[1-6]|table|section|article)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(cleaned)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractBodyRecursive(rawEntity) {
  const sepMatch = rawEntity.match(/\r?\n\r?\n/);
  if (!sepMatch) return { headers: {}, plainText: rawEntity, htmlText: '' };

  const headerPart = rawEntity.slice(0, sepMatch.index);
  const bodyPart = rawEntity.slice(sepMatch.index + sepMatch[0].length);
  const headers = parseHeaders(headerPart);
  const contentType = String(headers['content-type'] || 'text/plain');
  const transferEncoding = headers['content-transfer-encoding'] || '';

  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (/^multipart\//i.test(contentType) && boundaryMatch) {
    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const parts = bodyPart.split(new RegExp(`--${boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?`));
    let plainText = '';
    let htmlText = '';
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed || trimmed === '--') continue;
      const sub = extractBodyRecursive(trimmed);
      if (sub.plainText && sub.plainText.length > plainText.length) {
        plainText = sub.plainText;
      }
      if (sub.htmlText && sub.htmlText.length > htmlText.length) {
        htmlText = sub.htmlText;
      }
    }
    return { headers, plainText, htmlText };
  }

  const decoded = decodePartBody(bodyPart, transferEncoding);
  if (contentType.toLowerCase().includes('text/html')) {
    return { headers, plainText: '', htmlText: stripHtml(decoded) };
  }
  if (contentType.toLowerCase().includes('text/plain')) {
    return { headers, plainText: decoded.replace(/\r\n/g, '\n').trim(), htmlText: '' };
  }
  // Skip binary attachments (images, pdfs, etc.)
  return { headers, plainText: '', htmlText: '' };
}

function chooseBestEmailText({ plainText, htmlText }) {
  const plain = String(plainText || '').trim();
  const html = String(htmlText || '').trim();
  if (!plain) return html;
  if (!html) return plain;

  // Prefer whichever version contains more product/order details (Amazon often sends a short text/plain stub and a full text/html body)
  const score = (t) => {
    let s = 0;
    if (/\b\d{3}-\d{7}-\d{7}\b/.test(t)) s += 3;
    if (/\bB0[A-Z0-9]{8}\b/i.test(t) || /\bASIN\b/i.test(t)) s += 4;
    if (/\b(?:Quantity|Qty|الكمية)\b/i.test(t)) s += 3;
    if (/\b(?:Ship\s*by|Dispatch\s*by|الشحن\s*قبل)\b/i.test(t)) s += 3;
    if (/\b(?:SKU|Item|Product|Condition|Price|EGP|ج\.م)\b/i.test(t)) s += 2;
    return s;
  };

  const plainScore = score(plain);
  const htmlScore = score(html);
  if (htmlScore > plainScore) return html;
  if (plainScore > htmlScore) return plain;
  return html.length > plain.length * 1.25 ? html : plain;
}

const ORDER_FIELD_STOP_RE =
  /^\s*(?:Order\s*(?:ID|Number|Date|Summary|Details)|Item|Product|ASIN|SKU|Quantity|Qty|Condition|Listing\s*ID|Price|Subtotal|Total|Tax|Shipping\s*(?:Service|Method|Cost|Fee|Charges)|Ship\s*by|Deliver\s*by|Dispatch\s*by|Purchase\s*date|Payment|Your\s*earnings|Amazon\s*fees|Sold\s*by|Fulfillment|رقم\s*الطلب|تاريخ\s*الطلب|الشحن\s*قبل|الكمية|السعر|اسم\s*المنتج|المنتج|حالة\s*المنتج|الإجمالي|تفاصيل\s*الطلب)\b/i;

/**
 * Redacts customer PII (emails, phone numbers, buyer/recipient names, delivery addresses)
 * while preserving Amazon Order IDs, ASINs, SKUs, Quantities, Product Names, Prices, and Ship-by dates.
 */
function sanitizeCustomerPii(text) {
  let stats = { emails: 0, phones: 0, addressBlocks: 0, names: 0 };
  let out = String(text || '').replace(/\r\n/g, '\n');

  // 1. Redact all email addresses
  out = out.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, () => {
    stats.emails += 1;
    return '[REDACTED_EMAIL]';
  });

  // 2. Redact phone numbers (only explicit labeled phone fields at line start, plus standalone Egyptian mobile numbers)
  out = out.replace(
    /^(\s*(?:Phone|Phone\s*Number|Tel|Telephone|Mobile\s*Number|Contact\s*Phone|الهاتف|رقم\s*الهاتف|الموبايل|رقم\s*الموبايل|رقم\s*التليفون|التليفون)\s*[:：]\s*)([^\n]+)$/gim,
    (_, prefix) => {
      stats.phones += 1;
      return `${prefix}[REDACTED_PHONE]`;
    }
  );
  out = out.replace(/(?:\+20|0020)[\s-]?\d{2,3}[\s-]?\d{3,4}[\s-]?\d{4}\b/g, () => {
    stats.phones += 1;
    return '[REDACTED_PHONE]';
  });
  out = out.replace(/\b01[0125]\d[\s-]?\d{3}[\s-]?\d{4}\b/g, () => {
    stats.phones += 1;
    return '[REDACTED_PHONE]';
  });

  // 3. Redact explicit Customer / Buyer / Recipient name lines (start-of-line with colon only)
  out = out.replace(
    /^(\s*(?:Buyer\s*Name|Customer\s*Name|Recipient\s*Name|Buyer|Customer|Recipient|اسم\s*العميل|اسم\s*المشتري|المشتري|المستلم|العميل)\s*[:：]\s*)([^\n]+)$/gim,
    (_, prefix) => {
      stats.names += 1;
      return `${prefix}[REDACTED_NAME]`;
    }
  );

  // 4. Redact Ship-to / Delivery Address blocks safely (line-by-line, max 5 lines, never swallowing order/product lines)
  const lines = out.split('\n');
  const resultLines = [];
  const addressHeaderRe =
    /^(\s*(?:Ship\s*to|Shipping\s*Address|Deliver\s*to|Delivery\s*Address|Billing\s*Address|عنوان\s*الشحن|الشحن\s*إلى|عنوان\s*التوصيل)\s*[:：]?)\s*(.*)$/i;
  const addressFieldLineRe =
    /^\s*(?:Address\s*Line\s*\d*|Street\s*Address|Postal\s*Code|Zip\s*Code|Governorate|المحافظة|الرقم\s*البريدي|العنوان)\s*[:：]\s*.+$/i;
  const arabicStreetDetailRe =
    /(?:^|\s)(?:شارع\s+\S+|عمارة\s*\d+|الدور\s*\d+|شقة\s*\d+)/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const headerMatch = line.match(addressHeaderRe);
    if (headerMatch) {
      stats.addressBlocks += 1;
      const prefix = headerMatch[1];
      const inlineRest = (headerMatch[2] || '').trim();
      resultLines.push(`${prefix} [REDACTED_ADDRESS]`);
      // If the address was inline on the same line, only consume following lines if they look like continuation (up to 4 lines)
      let consumed = inlineRest ? 1 : 0;
      while (i + 1 < lines.length && consumed < 5) {
        const nextLine = lines[i + 1];
        if (!nextLine.trim()) break; // stop at blank line
        if (ORDER_FIELD_STOP_RE.test(nextLine)) break; // stop before any order/product field
        if (/\b\d{3}-\d{7}-\d{7}\b/.test(nextLine) || /\bB0[A-Z0-9]{8}\b/i.test(nextLine)) break;
        i += 1;
        consumed += 1;
      }
      continue;
    }

    // 5. Redact explicit labeled address lines or Arabic street/building/floor/apt lines (never touch product titles containing "Floor" or "Building")
    if (addressFieldLineRe.test(line) || (arabicStreetDetailRe.test(line) && !ORDER_FIELD_STOP_RE.test(line))) {
      stats.addressBlocks += 1;
      resultLines.push('[REDACTED_ADDRESS_LINE]');
      continue;
    }

    resultLines.push(line);
  }

  return { cleanText: resultLines.join('\n').trim(), stats };
}

fs.mkdirSync(outputDir, { recursive: true });

const emlFiles = fs
  .readdirSync(inputDir)
  .filter((f) => f.toLowerCase().endsWith('.eml'))
  .sort();

if (emlFiles.length === 0) {
  console.error(`No .eml files found in: ${inputDir}`);
  process.exit(1);
}

const sanitizedRecords = [];
let totalEmailsRedacted = 0;
let totalPhonesRedacted = 0;
let totalAddressBlocksRedacted = 0;
let totalNamesRedacted = 0;

for (let i = 0; i < emlFiles.length; i++) {
  const filename = emlFiles[i];
  const raw = fs.readFileSync(path.join(inputDir, filename), 'utf8');
  const extracted = extractBodyRecursive(raw);
  const { headers } = extracted;
  const text = chooseBestEmailText(extracted);

  const rawSubject = decodeRfc2047(headers.subject || '');
  const cleanSubject = sanitizeCustomerPii(rawSubject).cleanText;
  const receivedAt = headers.date ? new Date(headers.date).toISOString().slice(0, 16).replace('T', ' ') : '';

  const { cleanText, stats } = sanitizeCustomerPii(text);
  totalEmailsRedacted += stats.emails;
  totalPhonesRedacted += stats.phones;
  totalAddressBlocksRedacted += stats.addressBlocks;
  totalNamesRedacted += stats.names;

  const cleanFileBase = `clean_${String(i + 1).padStart(3, '0')}`;
  const cleanTxtPath = path.join(outputDir, `${cleanFileBase}.txt`);
  fs.writeFileSync(
    cleanTxtPath,
    `FILE: ${filename}\nSUBJECT: ${cleanSubject}\nDATE: ${receivedAt}\n${'='.repeat(50)}\n${cleanText}\n`,
    'utf8'
  );

  sanitizedRecords.push({
    messageId: cleanFileBase,
    sourceFile: filename,
    subject: cleanSubject,
    receivedAt,
    body: cleanText,
  });
}

const jsonOutPath = path.join(outputDir, 'sanitized-emails.json');
fs.writeFileSync(jsonOutPath, JSON.stringify(sanitizedRecords, null, 2), 'utf8');

console.log('SANITIZATION COMPLETE ✅ (No original content printed)');
console.log(`- Files processed: ${emlFiles.length}`);
console.log(`- Output folder (outside git): ${outputDir}`);
console.log(`- Reviewable .txt files: clean_001.txt .. clean_${String(emlFiles.length).padStart(3, '0')}.txt`);
console.log(`- Combined JSON for parser test: ${jsonOutPath}`);
console.log(
  `- Redactions applied: emails=${totalEmailsRedacted}, phones=${totalPhonesRedacted}, names=${totalNamesRedacted}, addresses=${totalAddressBlocksRedacted}`
);
