/**
 * Batch QR codes.
 *
 * A batch's QR code holds nothing but the batch's UID. The UID is assigned
 * once when the batch is stocked in and never changes, so a printed label
 * stays valid for the batch's whole life — editing the product, adjusting
 * the count or selling from the batch never invalidates it.
 */

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** The text encoded in a batch's QR code. */
export function batchQrValue(batchUid: string): string {
  return batchUid;
}

/**
 * The batch UID inside a scanned value, or `null` if there is none. Lenient on
 * purpose: tolerates whitespace and surrounding text (a URL, a prefix a
 * scanner adds), so a label keeps working however it was read.
 */
export function parseBatchQr(raw: string): string | null {
  const match = UUID_PATTERN.exec(raw.trim());
  return match ? match[0].toLowerCase() : null;
}

/** Short human-readable code printed under the QR, for reading it aloud. */
export function batchShortCode(batchUid: string): string {
  return batchUid.slice(0, 8).toUpperCase();
}
