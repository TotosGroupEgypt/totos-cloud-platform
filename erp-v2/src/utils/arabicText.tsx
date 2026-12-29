import React from 'react';
import { LtrValue } from '../components/LtrValue';

/**
 * Formats Arabic nouns cleanly according to count:
 * 1 -> singular ("طلب واحد" / "صنف واحد")
 * 2 -> dual ("طلبان" / "صنفان")
 * 3..10 -> plural ("4 طلبات" / "3 أصناف")
 * 11+ -> accusative singular ("12 طلباً" / "12 صنفاً")
 */
export function formatArabicCount(
  count: number,
  singular: string,
  dual: string,
  plural: string,
  singularAcc?: string
): string {
  if (count === 0) return `لا توجد ${plural}`;
  if (count === 1) return `${singular} واحد`;
  if (count === 2) return dual;
  if (count >= 3 && count <= 10) return `${count} ${plural}`;
  return `${count} ${singularAcc ?? singular}`;
}

/**
 * Renders an Arabic sentence while wrapping embedded LTR codes/IDs
 * (Order IDs like 405-4410982-3391021, SKUs like SKU-AMZ-041, Claims like CLM-2026-87901,
 * ASINs like B074QLW6VC, Custody IDs like CST-20261229-1) inside <bdi dir="ltr">
 * so they always display and copy left-to-right.
 */
const EMBEDDED_ID_RE =
  /(\b\d{3}-\d{7}-\d{7}\b|\b(?:SKU|CLM|CST|ORD|TSK|AUD)-[A-Z0-9-]+\b|\bB0[A-Z0-9]{8}\b)/g;

export function renderArabicWithLtrIds(text: string): React.ReactNode {
  const parts = text.split(EMBEDDED_ID_RE);
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <LtrValue key={idx} value={part} mono strong />
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}
