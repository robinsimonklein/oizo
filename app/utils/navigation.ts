/** Main navigation; the label of each entry is `nav.<key>`. `admin` entries are for administrators only. */
export const NAV_ITEMS: { key: string; icon: string; to: string; admin?: boolean }[] = [
  { key: 'today', icon: 'i-lucide-sun', to: '/' },
  { key: 'visits', icon: 'i-lucide-list', to: '/visits' },
  { key: 'species', icon: 'i-lucide-bird', to: '/species' },
  { key: 'stats', icon: 'i-lucide-chart-column', to: '/stats' },
  { key: 'system', icon: 'i-lucide-activity', to: '/system', admin: true },
  { key: 'settings', icon: 'i-lucide-settings', to: '/settings' },
];

/** The entries an account sees. */
export const navItemsFor = (isAdmin: boolean) => NAV_ITEMS.filter(item => !item.admin || isAdmin);
