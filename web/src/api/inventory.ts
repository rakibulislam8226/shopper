import { type ApiErrorResponse } from '@lib/apiErrors';
import { useIdempotencyKey } from '@lib/idempotency';
import { axios } from '@plugins/axios';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import i18n from '@/i18n';

import { type MembershipRole } from './memberships';
import { type ApiResponse, type PaginationMeta } from './types';

/** Mirrors `app/modules/inventory/schemas.py`. Quantities and money are strings. */
export interface InventoryProductRef {
  uid: string;
  name: string;
  sku: string | null;
  unit: string;
}

export interface InventoryBatch {
  uid: string;
  product: InventoryProductRef;
  quantity: number;
  remaining_quantity: number;
  /** `null` for a salesman — cost is hidden from them. */
  unit_cost: string | null;
  carry_cost: string | null;
  other_cost: string | null;
  total_cost: string | null;
  min_price: string | null;
  /** Usual selling price per unit; a scanned batch QR code fills it in. */
  sale_price: string | null;
  supplier_name: string | null;
  purchased_at: string;
  created_at: string;
}

export type InventoryMovementType =
  'purchase' | 'sale' | 'sale_return' | 'purchase_return' | 'adjustment';

export interface InventoryMovement {
  uid: string;
  product: InventoryProductRef;
  batch_uid: string;
  type: InventoryMovementType;
  quantity_change: number;
  balance_after: number;
  note: string | null;
  created_by_name: string;
  created_at: string;
}

export type BatchStatusFilter = 'open' | 'depleted' | 'all';

const EMPTY_META = (page: number, limit: number): PaginationMeta => ({
  page,
  limit,
  total: 0,
  total_pages: 0,
  has_next: false,
  has_prev: false,
});

export interface BatchesPageData {
  batches: InventoryBatch[];
  viewer_role: MembershipRole;
  meta: PaginationMeta;
}

export interface BatchesQuery {
  productUid?: string;
  status?: BatchStatusFilter;
  page?: number;
  limit?: number;
}

export function useInventoryBatches(shopUid: string | null, query: BatchesQuery = {}) {
  const { productUid, status = 'open', page = 1, limit = 10 } = query;

  return useQuery({
    queryKey: ['inventory-batches', shopUid, { productUid, status, page, limit }],
    queryFn: async (): Promise<BatchesPageData | null> => {
      const response = await axios.get<
        ApiResponse<{ batches: InventoryBatch[]; viewer_role: MembershipRole }>
      >(`/shops/${shopUid}/inventory/batches`, {
        params: { product_uid: productUid, status, page, limit },
      });
      if (!response.data.data) return null;
      return { ...response.data.data, meta: response.data.meta ?? EMPTY_META(page, limit) };
    },
    enabled: Boolean(shopUid),
    placeholderData: (previous) => previous,
  });
}

export interface MovementsPageData {
  movements: InventoryMovement[];
  viewer_role: MembershipRole;
  meta: PaginationMeta;
}

export interface BatchDetail {
  batch: InventoryBatch;
  viewer_role: MembershipRole;
}

function batchDetailQuery(shopUid: string | null, batchUid: string | undefined) {
  return {
    queryKey: ['inventory-batches', shopUid, 'detail', batchUid],
    queryFn: async (): Promise<BatchDetail | null> => {
      const response = await axios.get<ApiResponse<BatchDetail>>(
        `/shops/${shopUid}/inventory/batches/${batchUid}`,
      );
      return response.data.data ?? null;
    },
  };
}

/** One batch. Keyed under `inventory-batches` so every stock change refreshes it. */
export function useInventoryBatch(shopUid: string | null, batchUid: string | undefined) {
  return useQuery({
    ...batchDetailQuery(shopUid, batchUid),
    enabled: Boolean(shopUid && batchUid),
  });
}

/**
 * Looks a batch up on demand (a scanned QR code). Always asks the server, so
 * the remaining quantity is current. Rejects when the batch isn't this shop's.
 */
export function fetchInventoryBatch(
  queryClient: QueryClient,
  shopUid: string,
  batchUid: string,
): Promise<BatchDetail | null> {
  return queryClient.fetchQuery({ ...batchDetailQuery(shopUid, batchUid), staleTime: 0 });
}

export interface MovementsQuery {
  productUid?: string;
  batchUid?: string;
  type?: InventoryMovementType;
  page?: number;
  limit?: number;
}

export function useInventoryMovements(shopUid: string | null, query: MovementsQuery = {}) {
  const { productUid, batchUid, type, page = 1, limit = 10 } = query;

  return useQuery({
    queryKey: ['inventory-movements', shopUid, { productUid, batchUid, type, page, limit }],
    queryFn: async (): Promise<MovementsPageData | null> => {
      const response = await axios.get<
        ApiResponse<{ movements: InventoryMovement[]; viewer_role: MembershipRole }>
      >(`/shops/${shopUid}/inventory/movements`, {
        params: { product_uid: productUid, batch_uid: batchUid, type, page, limit },
      });
      if (!response.data.data) return null;
      return { ...response.data.data, meta: response.data.meta ?? EMPTY_META(page, limit) };
    },
    enabled: Boolean(shopUid),
    placeholderData: (previous) => previous,
  });
}

/** A stock change moves batches, the ledger, and `Product.stock_quantity`. */
function invalidateStock(queryClient: ReturnType<typeof useQueryClient>, shopUid: string) {
  void queryClient.invalidateQueries({ queryKey: ['inventory-batches', shopUid] });
  void queryClient.invalidateQueries({ queryKey: ['inventory-movements', shopUid] });
  void queryClient.invalidateQueries({ queryKey: ['products', shopUid] });
  void queryClient.invalidateQueries({ queryKey: ['product', shopUid] });
  void queryClient.invalidateQueries({ queryKey: ['overview', shopUid] });
}

export interface StockInPayload {
  shopUid: string;
  /** An existing product… */
  product_uid?: string;
  /** …or a name: matched case-insensitively, or created as a new product. */
  product_name?: string;
  quantity: string;
  /** The goods price: per unit, or for the whole quantity. Send exactly one. */
  unit_cost?: string;
  purchase_total?: string;
  carry_cost?: string;
  other_cost?: string;
  min_price?: string;
  sale_price?: string;
  purchased_at?: string;
  supplier_name?: string;
  note?: string;
}

export function useStockIn() {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();

  return useMutation<ApiResponse<InventoryBatch>, ApiErrorResponse, StockInPayload>({
    mutationFn: async ({ shopUid, ...body }) => {
      const response = await axios.post<ApiResponse<InventoryBatch>>(
        `/shops/${shopUid}/inventory/batches`,
        body,
        {
          headers: idempotency.headers(),
          toast: {
            success: i18n.t('inventory:toast.stockInSuccess'),
            error: i18n.t('inventory:toast.stockInError'),
          },
        },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => invalidateStock(queryClient, shopUid),
    onSettled: (_data, error) => idempotency.settle(error),
  });
}

export interface StockOutPayload {
  shopUid: string;
  product_uid: string;
  quantity: string;
  note: string;
}

export function useStockOut() {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();

  return useMutation<ApiResponse<unknown>, ApiErrorResponse, StockOutPayload>({
    mutationFn: async ({ shopUid, ...body }) => {
      const response = await axios.post<ApiResponse<unknown>>(
        `/shops/${shopUid}/inventory/stock-out`,
        body,
        {
          headers: idempotency.headers(),
          toast: {
            success: i18n.t('inventory:toast.stockOutSuccess'),
            error: i18n.t('inventory:toast.stockOutError'),
          },
        },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => invalidateStock(queryClient, shopUid),
    onSettled: (_data, error) => idempotency.settle(error),
  });
}

export interface AdjustBatchPayload {
  shopUid: string;
  batchUid: string;
  quantity_change: string;
  note: string;
}

export function useAdjustBatch() {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();

  return useMutation<ApiResponse<InventoryBatch>, ApiErrorResponse, AdjustBatchPayload>({
    mutationFn: async ({ shopUid, batchUid, ...body }) => {
      const response = await axios.post<ApiResponse<InventoryBatch>>(
        `/shops/${shopUid}/inventory/batches/${batchUid}/adjust`,
        body,
        {
          headers: idempotency.headers(),
          toast: {
            success: i18n.t('inventory:toast.adjustSuccess'),
            error: i18n.t('inventory:toast.adjustError'),
          },
        },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => invalidateStock(queryClient, shopUid),
    onSettled: (_data, error) => idempotency.settle(error),
  });
}
