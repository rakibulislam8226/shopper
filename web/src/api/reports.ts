import { axios } from '@plugins/axios';
import { useQuery } from '@tanstack/react-query';

import { type MembershipRole } from './memberships';
import { type ApiResponse } from './types';

/** Mirrors `app/modules/reports/schemas.py`. Money and quantities are strings. */
export interface PeriodTotals {
  sales_count: number;
  items_sold: number;
  gross_amount: string;
  refunded_amount: string;
  net_amount: string;
  /** `null` for a salesman. */
  cost_of_goods: string | null;
  gross_profit: string | null;
  expenses: string | null;
  net_profit: string | null;
}

export interface DailyPoint {
  date: string;
  sales_count: number;
  net_amount: string;
}

export interface TopProduct {
  uid: string;
  name: string;
  unit: string;
  quantity: number;
  net_amount: string;
}

export interface LowStockProduct {
  uid: string;
  name: string;
  unit: string;
  stock_quantity: number;
}

export interface Overview {
  viewer_role: MembershipRole;
  timezone: string;
  start_date: string;
  end_date: string;
  totals: PeriodTotals;
  daily: DailyPoint[];
  top_products: TopProduct[];
  low_stock_threshold: number;
  low_stock_count: number;
  low_stock: LowStockProduct[];
  inventory_value: string | null;
  active_staff: number;
}

/** The browser's IANA zone, so "today" means the user's today, not the server's. */
function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function useOverview(shopUid: string | null, days: number, lowStockThreshold = 5) {
  const tz = browserTimeZone();

  return useQuery({
    queryKey: ['overview', shopUid, { days, tz, lowStockThreshold }],
    queryFn: async (): Promise<Overview | null> => {
      const response = await axios.get<ApiResponse<Overview>>(
        `/shops/${shopUid}/reports/overview`,
        { params: { days, tz, low_stock_threshold: lowStockThreshold } },
      );
      return response.data.data;
    },
    enabled: Boolean(shopUid),
    placeholderData: (previous) => previous,
  });
}
