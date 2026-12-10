import { type TokenPair } from '@api/auth';
import { queryClient } from '@app/queryClient';
import { useAuthStore } from '@stores/auth';

/** Route the user signs in on. */
export const LOGIN_PATH = '/login';

/** Route platform admins sign in on. */
export const ADMIN_LOGIN_PATH = '/login/_admn';

/**
 * Whether a redirect target is safe to send the browser to.
 *
 * Only same-origin, single-slash paths qualify. `//evil.com` and
 * `https://evil.com` are both browser-valid navigation targets, so a `next`
 * parameter copied straight out of the URL is an open-redirect hole — the kind
 * used to make a phishing link look like it points at this app.
 */
export function isSafeRedirect(path: string | null | undefined): path is string {
  return typeof path === 'string' && path.startsWith('/') && !path.startsWith('//');
}

/**
 * Wipe the session from memory *and* from localStorage.
 *
 * The store's own `clearSession` only nulls the fields, and the persist
 * middleware faithfully writes those nulls back — leaving a `shopper.auth`
 * entry behind after sign-out. `clearStorage()` removes the key outright.
 *
 * Order matters: reset the state first, then drop the key. Reversed, the
 * state change would immediately re-persist the entry.
 */
export function clearStoredSession(): void {
  useAuthStore.getState().clearSession();
  useAuthStore.persist.clearStorage();
}

/**
 * Sign in: store the new session and drop every cached query.
 *
 * Cached data belongs to whoever was signed in before (possibly another
 * user on the same browser), so it must never be shown to this session.
 */
export function startSession(
  name: string,
  tokens: TokenPair,
  activeShopUid: string | null = null,
  isSuperuser = false,
): void {
  queryClient.clear();
  useAuthStore.getState().setSession(name, tokens, activeShopUid, isSuperuser);
}

/**
 * User-initiated sign-out: revoke the refresh token server-side, then wipe
 * the local session and every cached query.
 *
 * The revoke call is fire-and-forget (`keepalive` lets it finish even when
 * the page navigates away); the local sign-out never waits on the network.
 */
export function signOut(): void {
  const { refreshToken } = useAuthStore.getState();
  if (refreshToken) {
    void fetch('/api/users/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
      keepalive: true,
    }).catch(() => undefined);
  }
  clearStoredSession();
  queryClient.clear();
}

/**
 * Tear down the session and send the user to the login page.
 *
 * Called from the axios interceptors, which live outside React and have no
 * router access, so this navigates through the browser. The resulting full
 * reload is deliberate: it drops every scrap of in-memory state (react-query
 * caches included) that belonged to the dead session.
 */
export function endSession(): void {
  const { isSuperuser } = useAuthStore.getState();
  clearStoredSession();

  // Platform admins sign in on their own page, never the shop login.
  const loginPath = isSuperuser ? ADMIN_LOGIN_PATH : LOGIN_PATH;

  // Already on (or heading to) a login page — nothing to redirect.
  if (window.location.pathname.startsWith(LOGIN_PATH)) return;

  const next = `${window.location.pathname}${window.location.search}`;
  const target =
    isSafeRedirect(next) && next !== '/'
      ? `${loginPath}?next=${encodeURIComponent(next)}`
      : loginPath;

  window.location.assign(target);
}
