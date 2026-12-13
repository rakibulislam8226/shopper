import { type Shop } from '@api/shops';
import { type ApiErrorResponse } from '@lib/apiErrors';
import { applyAccountLanguage } from '@lib/language';
import { axios } from '@plugins/axios';
import { useAuthStore } from '@stores/auth';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import i18n from '@/i18n';

import { type ApiResponse } from './types';

/** Mirrors `UserPublic` in `app/modules/users/schemas.py`. */
export interface AuthUser {
  uid: string;
  name: string;
  phone: string;
  is_superuser: boolean;
  is_active: boolean;
  must_change_password: boolean;
  language: 'en' | 'bn';
  active_shop: Shop | null;
  last_login_at: string | null;
  created_at: string;
}

/** Mirrors `TokenPair`. `expires_in` is the *access* token's lifetime, in seconds. */
export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
}

export interface LoginPayload {
  phone: string;
  password: string;
  /** Admin portal sign-in; the server rejects a portal/account mismatch. */
  admin?: boolean;
}

export interface LoginData {
  user: AuthUser;
  tokens: TokenPair;
}

export interface RefreshData {
  tokens: TokenPair;
}

/** POST /api/users/login — phone + password, returns the user and a token pair. */
export function useLogin() {
  return useMutation<ApiResponse<LoginData>, ApiErrorResponse, LoginPayload>({
    mutationFn: async (payload: LoginPayload) => {
      const response = await axios.post<ApiResponse<LoginData>>('/users/login', payload, {
        toast: { error: i18n.t('auth:signInFailed') },
      });
      return response.data;
    },
    onSuccess: (response) => applyAccountLanguage(response.data?.user.language),
  });
}

export interface ForgotPasswordPayload {
  phone: string;
}

/**
 * POST /api/users/forgot-password — requests an OTP for the given phone.
 * Rejects with a distinct "phone not registered" error (surfaced via the
 * `toast` config) when the phone has no account.
 */
export function useForgotPassword() {
  return useMutation<ApiResponse<null>, ApiErrorResponse, ForgotPasswordPayload>({
    mutationFn: async (payload: ForgotPasswordPayload) => {
      const response = await axios.post<ApiResponse<null>>('/users/forgot-password', payload, {
        toast: { error: i18n.t('auth:toast.sendCodeFailed') },
      });
      return response.data;
    },
  });
}

export interface VerifyResetOtpPayload {
  phone: string;
  code: string;
}

export interface VerifyResetOtpData {
  reset_token: string;
  expires_in: number;
}

/** POST /api/users/verify-reset-otp — trades a correct OTP for a one-time reset token. */
export function useVerifyResetOtp() {
  return useMutation<ApiResponse<VerifyResetOtpData>, ApiErrorResponse, VerifyResetOtpPayload>({
    mutationFn: async (payload: VerifyResetOtpPayload) => {
      const response = await axios.post<ApiResponse<VerifyResetOtpData>>(
        '/users/verify-reset-otp',
        payload,
        { toast: { error: i18n.t('auth:toast.verifyCodeFailed') } },
      );
      return response.data;
    },
  });
}

export interface ResetPasswordPayload {
  reset_token: string;
  new_password: string;
  confirm_password: string;
}

/** POST /api/users/reset-password — consumes the reset token, sets the new password. */
export function useResetPassword() {
  return useMutation<ApiResponse<null>, ApiErrorResponse, ResetPasswordPayload>({
    mutationFn: async (payload: ResetPasswordPayload) => {
      const response = await axios.post<ApiResponse<null>>('/users/reset-password', payload, {
        toast: { error: i18n.t('auth:toast.resetPasswordFailed') },
      });
      return response.data;
    },
  });
}

export interface SwitchActiveShopPayload {
  shop_uid: string;
}

export interface SwitchActiveShopData {
  user: AuthUser;
}

/**
 * POST /api/users/active-shop — selects which shop the caller operates in.
 * Only an ACTIVE shop can be selected; a PENDING/REJECTED/SUSPENDED/REMOVED
 * shop is refused with a message explaining why.
 */
export function useSwitchActiveShop() {
  return useMutation({
    mutationFn: async (payload: SwitchActiveShopPayload) => {
      const response = await axios.post<ApiResponse<SwitchActiveShopData>>(
        '/users/active-shop',
        payload,
        { toast: { error: i18n.t('auth:toast.switchShopFailed') } },
      );
      return response.data;
    },
  });
}

/** Mirrors `MyShop` in `app/modules/users/schemas.py`. */
export interface MyShop {
  uid: string;
  name: string;
  logo: string | null;
  status: Shop['status'];
  role: 'owner' | 'manager' | 'salesman';
}

export interface MyShopsData {
  shops: MyShop[];
  active_shop_uid: string | null;
}

export const MY_SHOPS_KEY = ['my-shops'] as const;

/**
 * GET /api/users/me/shops — the shops the caller is an active member of.
 * Drives the shop switcher, which only appears when there is more than one.
 */
export function useMyShops(enabled = true) {
  return useQuery({
    queryKey: MY_SHOPS_KEY,
    queryFn: async (): Promise<MyShopsData> => {
      const response = await axios.get<ApiResponse<MyShopsData>>('/users/me/shops');
      return response.data.data ?? { shops: [], active_shop_uid: null };
    },
    enabled,
    staleTime: 60_000,
  });
}

/**
 * Switches the active shop, then points the app at it: the store's
 * `activeShopUid` changes and every cached query is dropped, so no screen can
 * show the previous shop's numbers under the new shop's name.
 */
export function useSwitchShop() {
  const switchShop = useSwitchActiveShop();
  const queryClient = useQueryClient();
  const setActiveShopUid = useAuthStore((state) => state.setActiveShopUid);

  const switchTo = (shopUid: string, onSwitched?: () => void) =>
    switchShop.mutate(
      { shop_uid: shopUid },
      {
        onSuccess: (response) => {
          const uid = response.data?.user.active_shop?.uid;
          if (!uid) return;
          queryClient.removeQueries({
            predicate: (query) => query.queryKey[0] !== MY_SHOPS_KEY[0],
          });
          setActiveShopUid(uid);
          void queryClient.invalidateQueries({ queryKey: MY_SHOPS_KEY });
          onSwitched?.();
        },
      },
    );

  return { switchTo, isPending: switchShop.isPending, pendingUid: switchShop.variables?.shop_uid };
}
