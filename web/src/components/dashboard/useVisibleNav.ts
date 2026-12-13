import { useMyShops } from '@api/auth';
import { useAuthStore } from '@stores/auth';

import { NAV_SECTIONS, type NavItem, type NavSection } from './navigation';

/** The navigation the signed-in user may see, shared by the sidebar and command palette. */
export function useVisibleNav(): NavSection[] {
  const activeShopUid = useAuthStore((state) => state.activeShopUid);
  const myShops = useMyShops().data?.shops ?? [];
  const hasManyShops = myShops.length > 1;
  // Unknown role (still loading) counts as not-owner, so owner-only rows
  // appear once confirmed rather than flash and vanish.
  const isOwner = myShops.find((shop) => shop.uid === activeShopUid)?.role === 'owner';
  const visible = (item: NavItem) =>
    (!item.requiresMultipleShops || hasManyShops) && (!item.ownerOnly || isOwner);

  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items
      .filter(visible)
      .map((item) => (item.children ? { ...item, children: item.children.filter(visible) } : item))
      .filter((item) => !item.children || item.children.length > 0),
  })).filter((section) => section.items.length > 0);
}
