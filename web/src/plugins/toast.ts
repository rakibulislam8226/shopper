import { type AxiosError, type AxiosInstance } from 'axios';
import { toast } from 'sonner';

import { type ApiResponse } from '../api/types';
import i18n from '../i18n';
import { type ApiErrorResponse } from '../lib/apiErrors';

/** The backend's message, unless the body isn't our envelope (a proxy's HTML page, ...). */
function serverMessage(data: unknown): string | null {
  if (data && typeof data === 'object' && typeof (data as ApiResponse).message === 'string') {
    return (data as ApiResponse).message;
  }
  return null;
}

/**
 * Per-request fallback text — only shown when the API response itself has no
 * `message`. The API's `message` always wins when present.
 */
export interface ToastMessages {
  success?: string;
  error?: string;
}

declare module 'axios' {
  interface AxiosRequestConfig {
    /**
     * `true` toasts the backend's `message`. Pass `{ success, error }` to
     * supply fallback text for when the backend didn't send one. Omit (or
     * `false`) to stay silent.
     */
    toast?: boolean | ToastMessages;
  }
}

/**
 * Attaches opt-in success/error toasts to any axios instance returning the
 * backend's `ApiResponse` envelope. Toasts are silent by default — a request
 * only toasts when it explicitly asks for it via `{ toast: true }` or
 * `{ toast: { success: '...', error: '...' } }`. The API's `message` is
 * always shown when present; the config's text is only a fallback for when
 * it's missing.
 */
export function attachToastPlugin(instance: AxiosInstance): void {
  instance.interceptors.response.use(
    (response) => {
      const opt = response.config.toast;
      if (!opt) return response;

      const fallback = typeof opt === 'object' ? opt.success : undefined;
      const message = response.data?.message ?? fallback;
      if (message) toast.success(message);
      return response;
    },
    (error: AxiosError<ApiResponse>) => {
      const httpStatus = error.response?.status ?? 0;
      const data = error.response?.data;
      const message =
        serverMessage(data) ??
        (httpStatus === 0 ? i18n.t('common:errors.network') : i18n.t('common:errors.server'));
      const normalised: ApiErrorResponse = {
        ...(serverMessage(data) && data ? data : { data: null, error: null, meta: null }),
        status: false,
        message,
        // Client-side only — see `ApiErrorResponse`. 0 means no response at
        // all (the request never reached the server, or never came back).
        httpStatus,
      };

      const opt = error.config?.toast;
      if (opt) {
        // A 5xx shows its request id, so a user can quote it and it can be
        // found in the server logs.
        const requestId = httpStatus >= 500 ? error.response?.headers['x-request-id'] : undefined;
        const fallback = typeof opt === 'object' ? opt.error : undefined;
        toast.error(serverMessage(data) ?? fallback ?? message, {
          description: requestId
            ? i18n.t('common:errors.reference', { id: String(requestId).slice(0, 8) })
            : undefined,
        });
      }
      return Promise.reject(normalised);
    },
  );
}
