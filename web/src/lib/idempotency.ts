import { type ApiErrorResponse } from '@lib/apiErrors';
import { useRef } from 'react';

/** RFC 4122 v4 UUID; `crypto.randomUUID` is missing on plain-http LAN hosts. */
function newKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * One `Idempotency-Key` per user intent, for a write mutation.
 *
 * The key stays the same until the server answers, so a double submit or a
 * retry after a lost response is recognised by the backend and never runs
 * twice. Once any answer arrives (success or a validation error), the next
 * submit is a new intent and gets a new key. Use one per mutation hook.
 */
export function useIdempotencyKey() {
  const key = useRef<string | null>(null);

  return {
    headers(): Record<string, string> {
      key.current ??= newKey();
      return { 'Idempotency-Key': key.current };
    },
    /** Call from the mutation's `onSettled`. */
    settle(error: ApiErrorResponse | null) {
      // httpStatus 0 = no response (network drop, timeout): keep the key so
      // a retry is matched to the first attempt.
      if (!error || error.httpStatus !== 0) key.current = null;
    },
  };
}
