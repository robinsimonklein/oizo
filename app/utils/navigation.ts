/** Main navigation; the label of each entry is `nav.<key>`. The filled icon marks the current section. `admin` entries are for administrators only. */
export const NAV_ITEMS: { key: string; icon: string; activeIcon: string; to: string; admin?: boolean }[] = [
  { key: 'today', icon: 'i-ph-sun', activeIcon: 'i-ph-sun-fill', to: '/' },
  { key: 'visits', icon: 'i-ph-list-bullets', activeIcon: 'i-ph-list-bullets-fill', to: '/visits' },
  { key: 'species', icon: 'i-ph-bird', activeIcon: 'i-ph-bird-fill', to: '/species' },
  { key: 'stats', icon: 'i-ph-chart-bar', activeIcon: 'i-ph-chart-bar-fill', to: '/stats' },
  { key: 'system', icon: 'i-ph-pulse', activeIcon: 'i-ph-pulse-fill', to: '/system', admin: true },
  { key: 'settings', icon: 'i-ph-gear', activeIcon: 'i-ph-gear-fill', to: '/settings' },
];

/** Whether `path` is inside the section an entry leads to. */
export const isNavActive = (to: string, path: string) =>
  to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`);

/** The entries an account sees. */
export const navItemsFor = (isAdmin: boolean) => NAV_ITEMS.filter(item => !item.admin || isAdmin);
