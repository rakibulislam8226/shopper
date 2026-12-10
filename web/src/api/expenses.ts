import { type ApiErrorResponse } from '@lib/apiErrors';
import { axios } from '@plugins/axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { type ApiResponse, type PaginationMeta } from './types';

/** Mirrors `app/modules/expenses/schemas.py`. Money is a string. */
export interface ExpenseCategory {
  uid: string;
  name: string;
}

export interface Expense {
  uid: string;
  category: ExpenseCategory;
  amount: string;
  expense_date: string;
  description: string | null;
  staff: { uid: string; name: string } | null;
  added_by_name: string;
  created_at: string;
}

export interface ExpensesSummary {
  count: number;
  total_amount: string;
  by_category: { uid: string; name: string; amount: string }[];
}

export interface ExpensesPageData {
  expenses: Expense[];
  summary: ExpensesSummary;
  meta: PaginationMeta;
}

export interface ExpensesQuery {
  categoryUid?: string;
  /** `YYYY-MM-DD`, both inclusive. */
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
}

function categoriesKey(shopUid: string | null) {
  return ['expense-categories', shopUid] as const;
}

export function useExpenseCategories(shopUid: string | null) {
  return useQuery({
    queryKey: categoriesKey(shopUid),
    queryFn: async (): Promise<ExpenseCategory[]> => {
      const response = await axios.get<ApiResponse<{ categories: ExpenseCategory[] }>>(
        `/shops/${shopUid}/expenses/categories`,
      );
      return response.data.data?.categories ?? [];
    },
    enabled: Boolean(shopUid),
  });
}

export function useCreateExpenseCategory() {
  const queryClient = useQueryClient();

  return useMutation<
    ApiResponse<ExpenseCategory>,
    ApiErrorResponse,
    { shopUid: string; name: string }
  >({
    mutationFn: async ({ shopUid, name }) => {
      const response = await axios.post<ApiResponse<ExpenseCategory>>(
        `/shops/${shopUid}/expenses/categories`,
        { name },
        { toast: { error: 'Unable to create category' } },
      );
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => {
      void queryClient.invalidateQueries({ queryKey: categoriesKey(shopUid) });
    },
  });
}

export function useExpenses(shopUid: string | null, query: ExpensesQuery = {}) {
  const { categoryUid, startDate, endDate, page = 1, limit = 10 } = query;

  return useQuery({
    queryKey: ['expenses', shopUid, { categoryUid, startDate, endDate, page, limit }],
    queryFn: async (): Promise<ExpensesPageData | null> => {
      const response = await axios.get<
        ApiResponse<{ expenses: Expense[]; summary: ExpensesSummary }>
      >(`/shops/${shopUid}/expenses`, {
        params: {
          category_uid: categoryUid,
          start_date: startDate,
          end_date: endDate,
          page,
          limit,
        },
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

function invalidateExpenses(queryClient: ReturnType<typeof useQueryClient>, shopUid: string) {
  void queryClient.invalidateQueries({ queryKey: ['expenses', shopUid] });
  void queryClient.invalidateQueries({ queryKey: ['overview', shopUid] });
}

export interface ExpenseFields {
  category_uid: string;
  amount: string;
  expense_date: string;
  description?: string | null;
  staff_uid?: string | null;
}

export function useSaveExpense() {
  const queryClient = useQueryClient();

  return useMutation<
    ApiResponse<Expense>,
    ApiErrorResponse,
    ExpenseFields & { shopUid: string; expenseUid?: string }
  >({
    mutationFn: async ({ shopUid, expenseUid, ...body }) => {
      const toast = {
        success: expenseUid ? 'Expense updated' : 'Expense recorded',
        error: 'Unable to save expense',
      };
      const response = expenseUid
        ? await axios.patch<ApiResponse<Expense>>(
            `/shops/${shopUid}/expenses/${expenseUid}`,
            body,
            { toast },
          )
        : await axios.post<ApiResponse<Expense>>(`/shops/${shopUid}/expenses`, body, { toast });
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => invalidateExpenses(queryClient, shopUid),
  });
}

export function useDeleteExpense() {
  const queryClient = useQueryClient();

  return useMutation<ApiResponse, ApiErrorResponse, { shopUid: string; expenseUid: string }>({
    mutationFn: async ({ shopUid, expenseUid }) => {
      const response = await axios.delete<ApiResponse>(`/shops/${shopUid}/expenses/${expenseUid}`, {
        toast: { success: 'Expense deleted', error: 'Unable to delete expense' },
      });
      return response.data;
    },
    onSuccess: (_response, { shopUid }) => invalidateExpenses(queryClient, shopUid),
  });
}
