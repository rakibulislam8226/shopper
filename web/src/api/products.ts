import { type ApiErrorResponse } from '@lib/apiErrors';
import { useDebouncedValue } from '@lib/useDebouncedValue';
import { axios } from '@plugins/axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import i18n from '@/i18n';

import { type MembershipRole } from './memberships';
import { type ApiResponse, type PaginationMeta } from './types';

export interface ProductCategory {
  uid: string;
  name: string;
}

export interface ProductStock {
  purchased: number;
  sold: number;
  customer_returned: number;
  supplier_returned: number;
  /** Net manual corrections (stock-outs and adjustments); usually negative. */
  adjusted: number;
  current: number;
}

export interface Product {
  uid: string;
  name: string;
  sku: string | null;
  unit: string;
  description: string | null;
  image: string | null;
  category: ProductCategory | null;
  stock_quantity: number;
  /** Lifetime quantities from the stock ledger; `current` equals `stock_quantity`. */
  stock: ProductStock;
  min_price: string | null;
  is_active: boolean;
  created_at: string;
}

const DEFAULT_LIMIT = 10;

function categoriesKey(shopUid: string | null) {
  return ['product-categories', shopUid] as const;
}

export function useCategories(shopUid: string | null) {
  return useQuery({
    queryKey: categoriesKey(shopUid),
    queryFn: async (): Promise<ProductCategory[]> => {
      const response = await axios.get<ApiResponse<{ categories: ProductCategory[] }>>(
        `/shops/${shopUid}/products/categories`,
      );
      return response.data.data?.categories ?? [];
    },
    enabled: Boolean(shopUid),
  });
}

export function useCreateCategory() {
  const queryClient = useQueryClient();

  return useMutation<
    ApiResponse<ProductCategory>,
    ApiErrorResponse,
    { shopUid: string; name: string }
  >({
    mutationFn: async ({ shopUid, name }) => {
      const response = await axios.post<ApiResponse<ProductCategory>>(
        `/shops/${shopUid}/products/categories`,
        { name },
        { toast: { error: i18n.t('products:toast.createCategoryError') } },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => {
      void queryClient.invalidateQueries({ queryKey: categoriesKey(shopUid) });
    },
  });
}

interface ProductsListData {
  products: Product[];
  viewer_role: MembershipRole;
}

export interface ProductsPageData extends ProductsListData {
  meta: PaginationMeta;
}

export interface ProductsQuery {
  q?: string;
  categoryUid?: string;
  status?: 'active' | 'inactive' | 'all';
  page?: number;
  limit?: number;
}

export function useProducts(shopUid: string | null, query: ProductsQuery = {}) {
  const { q, categoryUid, status = 'active', page = 1, limit = DEFAULT_LIMIT } = query;

  return useQuery({
    queryKey: ['products', shopUid, { q, categoryUid, status, page, limit }],
    queryFn: async (): Promise<ProductsPageData | null> => {
      const response = await axios.get<ApiResponse<ProductsListData>>(
        `/shops/${shopUid}/products`,
        {
          params: { q: q || undefined, category_uid: categoryUid, status, page, limit },
        },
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

export function useProduct(shopUid: string | null, productUid: string | null) {
  return useQuery({
    queryKey: ['product', shopUid, productUid],
    queryFn: async (): Promise<Product | null> => {
      const response = await axios.get<ApiResponse<Product>>(
        `/shops/${shopUid}/products/${productUid}`,
      );
      return response.data.data;
    },
    enabled: Boolean(shopUid) && Boolean(productUid),
  });
}

/** One page of picker results; the backend caps a page at 100. */
const PICKER_LIMIT = 100;

/**
 * Data for a searchable product picker (a `Combobox` with `onQueryChange`).
 *
 * The typed text is searched server-side, so every product is reachable no
 * matter how large the catalogue is. The currently selected product is always
 * included in `products`, even when it falls outside the current results
 * (e.g. preselected, or picked from an earlier search), so its label and
 * details stay available.
 */
export function useProductPicker(
  shopUid: string | null,
  status: 'active' | 'all',
  selectedUid: string | null,
) {
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim(), 300);
  const results = useProducts(shopUid, { status, q, limit: PICKER_LIMIT });
  const list = results.data?.products ?? [];
  const missing = Boolean(selectedUid) && !list.some((product) => product.uid === selectedUid);
  const selected = useProduct(shopUid, missing ? selectedUid : null);
  const products = missing && selected.data ? [selected.data, ...list] : list;
  return { products, onQueryChange: setSearch, isFetching: results.isFetching };
}

function invalidateProducts(queryClient: ReturnType<typeof useQueryClient>, shopUid: string) {
  void queryClient.invalidateQueries({ queryKey: ['products', shopUid] });
  void queryClient.invalidateQueries({ queryKey: ['product', shopUid] });
  // The dashboard's low-stock list and product counts read the catalogue too.
  void queryClient.invalidateQueries({ queryKey: ['overview', shopUid] });
}

export interface ProductFormFields {
  name: string;
  sku?: string | null;
  unit: string;
  description?: string | null;
  min_price?: string | null;
  category_uid?: string | null;
}

export interface CreateProductPayload extends ProductFormFields {
  shopUid: string;
}

export function useCreateProduct() {
  const queryClient = useQueryClient();

  return useMutation<ApiResponse<Product>, ApiErrorResponse, CreateProductPayload>({
    mutationFn: async ({ shopUid, ...body }) => {
      const response = await axios.post<ApiResponse<Product>>(`/shops/${shopUid}/products`, body, {
        toast: { error: i18n.t('products:toast.createError') },
      });
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => invalidateProducts(queryClient, shopUid),
  });
}

export interface UpdateProductPayload extends Partial<ProductFormFields> {
  shopUid: string;
  productUid: string;
}

export function useUpdateProduct() {
  const queryClient = useQueryClient();

  return useMutation<ApiResponse<Product>, ApiErrorResponse, UpdateProductPayload>({
    mutationFn: async ({ shopUid, productUid, ...body }) => {
      const response = await axios.patch<ApiResponse<Product>>(
        `/shops/${shopUid}/products/${productUid}`,
        body,
        { toast: { error: i18n.t('products:toast.updateError') } },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid, productUid }) => {
      invalidateProducts(queryClient, shopUid);
      void queryClient.invalidateQueries({ queryKey: ['product', shopUid, productUid] });
    },
  });
}

export function useSetProductActive() {
  const queryClient = useQueryClient();

  return useMutation<
    ApiResponse<Product>,
    ApiErrorResponse,
    { shopUid: string; productUid: string; active: boolean }
  >({
    mutationFn: async ({ shopUid, productUid, active }) => {
      const response = await axios.post<ApiResponse<Product>>(
        `/shops/${shopUid}/products/${productUid}/${active ? 'activate' : 'deactivate'}`,
        {},
        {
          toast: {
            error: active
              ? i18n.t('products:toast.activateError')
              : i18n.t('products:toast.deactivateError'),
          },
        },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid, productUid }) => {
      invalidateProducts(queryClient, shopUid);
      void queryClient.invalidateQueries({ queryKey: ['product', shopUid, productUid] });
    },
  });
}

export function useUploadProductImage() {
  const queryClient = useQueryClient();

  return useMutation<
    ApiResponse<Product>,
    ApiErrorResponse,
    { shopUid: string; productUid: string; file: File }
  >({
    mutationFn: async ({ shopUid, productUid, file }) => {
      const form = new FormData();
      form.append('file', file);
      const response = await axios.post<ApiResponse<Product>>(
        `/shops/${shopUid}/products/${productUid}/image`,
        form,
        { toast: { error: i18n.t('products:toast.imageError') } },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid, productUid }) => {
      invalidateProducts(queryClient, shopUid);
      void queryClient.invalidateQueries({ queryKey: ['product', shopUid, productUid] });
    },
  });
}
