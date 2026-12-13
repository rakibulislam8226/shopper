import { type ApiErrorResponse } from '@lib/apiErrors';
import { useIdempotencyKey } from '@lib/idempotency';
import { axios } from '@plugins/axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import i18n from '@/i18n';

import { type ApiResponse, type PaginationMeta } from './types';

/** Mirrors `app/modules/purchases/schemas.py`. Money and quantities are strings. */
export interface PurchaseReturn {
  uid: string;
  product: { uid: string; name: string; unit: string };
  batch_uid: string;
  batch_purchased_at: string;
  supplier_name: string | null;
  quantity: number;
  refund_amount: string;
  reason: string | null;
  processed_by_name: string;
  returned_at: string;
}

export interface PurchaseReturnsPageData {
  returns: PurchaseReturn[];
  total_refunded: string;
  meta: PaginationMeta;
}

export function usePurchaseReturns(
  shopUid: string | null,
  query: { productUid?: string; page?: number; limit?: number } = {},
) {
  const { productUid, page = 1, limit = 10 } = query;

  return useQuery({
    queryKey: ['purchase-returns', shopUid, { productUid, page, limit }],
    queryFn: async (): Promise<PurchaseReturnsPageData | null> => {
      const response = await axios.get<
        ApiResponse<{ returns: PurchaseReturn[]; total_refunded: string }>
      >(`/shops/${shopUid}/purchases/returns`, {
        params: { product_uid: productUid, page, limit },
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

export interface PurchaseReturnPayload {
  shopUid: string;
  batch_uid: string;
  quantity: string;
  refund_amount?: string;
  reason?: string;
}

export function useReturnToSupplier() {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();

  return useMutation<ApiResponse<PurchaseReturn>, ApiErrorResponse, PurchaseReturnPayload>({
    mutationFn: async ({ shopUid, ...body }) => {
      const response = await axios.post<ApiResponse<PurchaseReturn>>(
        `/shops/${shopUid}/purchases/returns`,
        body,
        {
          headers: idempotency.headers(),
          toast: {
            success: i18n.t('inventory:toast.returnSuccess'),
            error: i18n.t('inventory:toast.returnError'),
          },
        },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => {
      for (const key of [
        'purchase-returns',
        'inventory-batches',
        'inventory-movements',
        'products',
        'product',
        'overview',
      ]) {
        void queryClient.invalidateQueries({ queryKey: [key, shopUid] });
      }
    },
    onSettled: (_data, error) => idempotency.settle(error),
  });
}
