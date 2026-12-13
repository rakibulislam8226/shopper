import { type LoginData } from '@api/auth';
import { type ApiErrorResponse } from '@lib/apiErrors';
import { axios } from '@plugins/axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import i18n from '@/i18n';

import { type ApiResponse } from './types';

/** Mirrors `app/modules/invites/schemas.py`. */
export type InviteRole = 'manager' | 'salesman';
export type InviteStatus = 'pending' | 'expired' | 'accepted' | 'cancelled';

export interface Invite {
  uid: string;
  name: string;
  phone: string;
  role: InviteRole;
  status: InviteStatus;
  invited_by: string;
  expires_at: string;
  created_at: string;
}

/** Create and resend are the only responses carrying the link: the server keeps a hash. */
export interface InviteLinkData {
  invite: Invite;
  invite_url: string;
}

export interface InvitePreview {
  shop_name: string;
  role: InviteRole;
  name: string;
  phone: string;
  invited_by: string;
  expires_at: string;
  has_account: boolean;
}

export interface AcceptInviteData extends LoginData {
  shop_uid: string;
}

const invitesKey = (shopUid: string | null | undefined) => ['invites', shopUid] as const;

/** GET /api/shops/{shop_uid}/invites — open invites (pending or expired). Owner/manager only. */
export function useInvites(shopUid: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: invitesKey(shopUid),
    queryFn: async (): Promise<Invite[]> => {
      const response = await axios.get<ApiResponse<{ invites: Invite[] }>>(
        `/shops/${shopUid}/invites`,
      );
      return response.data.data?.invites ?? [];
    },
    enabled: Boolean(shopUid) && enabled,
  });
}

export interface CreateInvitePayload {
  shopUid: string;
  name: string;
  phone: string;
  role: InviteRole;
}

export function useCreateInvite() {
  const queryClient = useQueryClient();
  return useMutation<ApiResponse<InviteLinkData>, ApiErrorResponse, CreateInvitePayload>({
    mutationFn: async ({ shopUid, ...body }) => {
      const response = await axios.post<ApiResponse<InviteLinkData>>(
        `/shops/${shopUid}/invites`,
        body,
        { toast: { error: i18n.t('auth:toast.createInviteFailed') } },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => {
      void queryClient.invalidateQueries({ queryKey: invitesKey(shopUid) });
    },
  });
}

export interface InviteActionPayload {
  shopUid: string;
  inviteUid: string;
}

/** Issues a fresh link (the previous one stops working) and restarts the 7-day clock. */
export function useResendInvite() {
  const queryClient = useQueryClient();
  return useMutation<ApiResponse<InviteLinkData>, ApiErrorResponse, InviteActionPayload>({
    mutationFn: async ({ shopUid, inviteUid }) => {
      const response = await axios.post<ApiResponse<InviteLinkData>>(
        `/shops/${shopUid}/invites/${inviteUid}/resend`,
        null,
        { toast: { error: i18n.t('auth:toast.newLinkFailed') } },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => {
      void queryClient.invalidateQueries({ queryKey: invitesKey(shopUid) });
    },
  });
}

export function useCancelInvite() {
  const queryClient = useQueryClient();
  return useMutation<ApiResponse<null>, ApiErrorResponse, InviteActionPayload>({
    mutationFn: async ({ shopUid, inviteUid }) => {
      const response = await axios.delete<ApiResponse<null>>(
        `/shops/${shopUid}/invites/${inviteUid}`,
        {
          toast: {
            success: i18n.t('auth:toast.inviteCancelled'),
            error: i18n.t('auth:toast.cancelInviteFailed'),
          },
        },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => {
      void queryClient.invalidateQueries({ queryKey: invitesKey(shopUid) });
    },
  });
}

/** GET /api/invites/{token} — public; 404 for an unknown link, 410 once it can't be used. */
export function useInvitePreview(token: string | undefined) {
  return useQuery<InvitePreview | null, ApiErrorResponse>({
    queryKey: ['invite-preview', token],
    queryFn: async () => {
      const response = await axios.get<ApiResponse<InvitePreview>>(`/invites/${token}`);
      return response.data.data;
    },
    enabled: Boolean(token),
    retry: false,
  });
}

export interface AcceptInvitePayload {
  token: string;
  password: string;
  confirm_password?: string;
}

export function useAcceptInvite() {
  return useMutation<ApiResponse<AcceptInviteData>, ApiErrorResponse, AcceptInvitePayload>({
    mutationFn: async ({ token, ...body }) => {
      const response = await axios.post<ApiResponse<AcceptInviteData>>(
        `/invites/${token}/accept`,
        body,
        { toast: { error: i18n.t('auth:toast.acceptInviteFailed') } },
      );
      return response.data;
    },
  });
}
