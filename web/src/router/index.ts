import { RouteError } from '@components/layout/RouteError';
import { createElement } from 'react';
import { createBrowserRouter } from 'react-router-dom';

import { createAdminRoutes } from './admin/router';
import { createDashboardRoutes } from './dashboard/router';
import { createPublicRoutes } from './public/router';

export const ROUTES = {
  home: '/',
  login: '/login',
  signup: '/signup',
  forgotPassword: '/forgot-password',
  invite: '/invite',

  dashboard: {
    root: '/dashboard',
    products: '/dashboard/products',
    inventory: '/dashboard/inventory',
    inventoryBatch: '/dashboard/inventory/batches/:batchUid',
    sales: '/dashboard/sales',
    expenses: '/dashboard/expenses',
    employees: '/dashboard/employees',
    organizations: '/dashboard/organizations',
    audit: '/dashboard/audit',
    settings: {
      root: '/dashboard/settings',
      profile: '/dashboard/settings/profile',
      documents: '/dashboard/settings/documents',
      appearance: '/dashboard/settings/appearance',
    },
  },

  admin: {
    root: '/admin',
    shops: '/admin/shops',
    shopDetail: (shopUid: string) => `/admin/shops/${shopUid}`,
    users: '/admin/users',
    userDetail: (userUid: string) => `/admin/users/${userUid}`,
  },
} as const;

export type RoutePaths = typeof ROUTES;

export const router = createBrowserRouter([
  {
    // Pathless root: catches any render or loader error below it.
    errorElement: createElement(RouteError),
    children: [
      ...createPublicRoutes(ROUTES),
      ...createDashboardRoutes(ROUTES),
      ...createAdminRoutes(ROUTES),
    ],
  },
]);
