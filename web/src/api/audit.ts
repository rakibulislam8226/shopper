import { axios } from '@plugins/axios';
import { useQuery } from '@tanstack/react-query';

import { type ApiResponse, type PaginationMeta } from './types';

/** Mirrors `app/modules/audit/schemas.py`. States are small JSON snapshots. */
export type AuditState = Record<string, unknown>;

export interface AuditEntry {
  uid: string;
  action: string;
  entity_type: string;
  before: AuditState | null;
  after: AuditState | null;
  actor: { uid: string; name: string; is_platform_admin: boolean };
  created_at: string;
}

export type AuditCategory =
  'product' | 'inventory' | 'sale' | 'purchase' | 'expense' | 'member' | 'shop';

export interface AuditQuery {
  category?: AuditCategory;
  actorUid?: string;
  start?: string;
  page?: number;
  limit?: number;
}

export interface AuditPageData {
  entries: AuditEntry[];
  meta: PaginationMeta;
}

export function useAuditLog(shopUid: string | null, query: AuditQuery = {}) {
  const { category, actorUid, start, page = 1, limit = 20 } = query;

  return useQuery({
    queryKey: ['audit', shopUid, { category, actorUid, start, page, limit }],
    // Every write elsewhere adds entries; never serve a cached page as current.
    staleTime: 0,
    queryFn: async (): Promise<AuditPageData | null> => {
      const response = await axios.get<ApiResponse<{ entries: AuditEntry[] }>>(
        `/shops/${shopUid}/audit`,
        { params: { category, actor_uid: actorUid, start, page, limit } },
      );
      if (!response.data.data) return null;
      return {
        ...response.data.data,
        meta: response.data.meta ?? {
          page,
          limit,
          total: 0,
          total_pages: 0,
          has_next: false,
          has_prev: false,
        },
      };
    },
    enabled: Boolean(shopUid),
    placeholderData: (previous) => previous,
  });
}
