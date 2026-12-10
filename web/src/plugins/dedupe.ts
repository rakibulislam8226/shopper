import Axios, {
  type AxiosInstance,
  type AxiosPromise,
  type InternalAxiosRequestConfig,
} from 'axios';

/**
 * Collapses identical writes that are already in flight into one request.
 *
 * A fast double click (or double tap) can fire a form's submit twice before
 * React re-renders the button as disabled, which would record a sale, a
 * stock-in or an expense twice. Two identical writes in flight at once are
 * never intended, so the second caller simply shares the first one's
 * response. Reads, file uploads (FormData) and anything sent after the first
 * request settles go through untouched.
 */
export function attachDedupePlugin(instance: AxiosInstance): void {
  const send = Axios.getAdapter(instance.defaults.adapter);
  const inFlight = new Map<string, AxiosPromise>();

  instance.defaults.adapter = (config: InternalAxiosRequestConfig) => {
    const method = (config.method ?? 'get').toLowerCase();
    if (method === 'get' || method === 'head' || typeof config.data === 'object') {
      return send(config);
    }
    // By the time an adapter runs, a JSON body is already serialized.
    const key = `${method} ${config.url} ${JSON.stringify(config.params ?? null)} ${String(config.data ?? '')}`;
    const existing = inFlight.get(key);
    if (existing) return existing;

    const request = send(config).finally(() => inFlight.delete(key));
    inFlight.set(key, request);
    return request;
  };
}
