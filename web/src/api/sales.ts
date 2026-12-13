import { type ApiErrorResponse } from '@lib/apiErrors';
import { useIdempotencyKey } from '@lib/idempotency';
import { axios } from '@plugins/axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import i18n from '@/i18n';

import { type MembershipRole } from './memberships';
import { type ApiResponse, type PaginationMeta } from './types';

/** Mirrors `app/modules/sales/schemas.py`. Quantities and money are strings. */
export interface SaleProductRef {
  uid: string;
  name: string;
  sku: string | null;
  unit: string;
}

export interface Sale {
  uid: string;
  product: SaleProductRef;
  batch_uid: string;
  quantity: number;
  unit_price: string;
  total_amount: string;
  returned_quantity: number;
  refunded_amount: string;
  sold_for: string | null;
  sold_by_name: string;
  sold_at: string;
}

export interface SalesSummary {
  count: number;
  gross_amount: string;
  refunded_amount: string;
  net_amount: string;
}

export interface SalesPageData {
  sales: Sale[];
  summary: SalesSummary;
  viewer_role: MembershipRole;
  meta: PaginationMeta;
}

export interface SalesQuery {
  productUid?: string;
  /** ISO timestamps; `start` inclusive, `end` exclusive. */
  start?: string;
  end?: string;
  page?: number;
  limit?: number;
}

export function useSales(shopUid: string | null, query: SalesQuery = {}) {
  const { productUid, start, end, page = 1, limit = 10 } = query;

  return useQuery({
    queryKey: ['sales', shopUid, { productUid, start, end, page, limit }],
    queryFn: async (): Promise<SalesPageData | null> => {
      const response = await axios.get<
        ApiResponse<{ sales: Sale[]; summary: SalesSummary; viewer_role: MembershipRole }>
      >(`/shops/${shopUid}/sales`, {
        params: { product_uid: productUid, start, end, page, limit },
      });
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

/** A sale or return moves stock, so every stock-derived view goes stale too. */
function invalidateAfterSale(queryClient: ReturnType<typeof useQueryClient>, shopUid: string) {
  for (const key of [
    'sales',
    'products',
    'product',
    'inventory-batches',
    'inventory-movements',
    'employees',
    'overview',
  ]) {
    void queryClient.invalidateQueries({ queryKey: [key, shopUid] });
  }
}

export interface CheckoutItem {
  product_uid: string;
  /** Sell from this batch only; omitted, the oldest batches go first. */
  batch_uid?: string;
  quantity: string;
  unit_price: string;
}

export interface CheckoutPayload {
  shopUid: string;
  items: CheckoutItem[];
  sold_for?: string;
}

export interface CheckoutResult {
  sales: Sale[];
  total_amount: string;
}

export function useCheckout() {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();

  return useMutation<ApiResponse<CheckoutResult>, ApiErrorResponse, CheckoutPayload>({
    mutationFn: async ({ shopUid, ...body }) => {
      const response = await axios.post<ApiResponse<CheckoutResult>>(
        `/shops/${shopUid}/sales`,
        body,
        {
          headers: idempotency.headers(),
          toast: {
            success: i18n.t('sales:toast.saleOk'),
            error: i18n.t('sales:toast.saleError'),
          },
        },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => invalidateAfterSale(queryClient, shopUid),
    onSettled: (_data, error) => idempotency.settle(error),
  });
}

export interface SaleReturnPayload {
  shopUid: string;
  saleUid: string;
  quantity: string;
  refund_amount?: string;
  reason?: string;
}

export function useReturnSale() {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();

  return useMutation<ApiResponse<unknown>, ApiErrorResponse, SaleReturnPayload>({
    mutationFn: async ({ shopUid, saleUid, ...body }) => {
      const response = await axios.post<ApiResponse<unknown>>(
        `/shops/${shopUid}/sales/${saleUid}/returns`,
        body,
        {
          headers: idempotency.headers(),
          toast: {
            success: i18n.t('sales:toast.returnOk'),
            error: i18n.t('sales:toast.returnError'),
          },
        },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => invalidateAfterSale(queryClient, shopUid),
    onSettled: (_data, error) => idempotency.settle(error),
  });
}
