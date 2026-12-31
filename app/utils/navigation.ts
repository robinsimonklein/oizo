/**
 * Main navigation; the label of each entry is `nav.<key>`. The filled icon marks the current section. `admin` entries
 * are for administrators only. `review` entries carry the number of visits left to review.
 */
export const NAV_ITEMS: {
  key: string;
  icon: string;
  activeIcon: string;
  to: string;
  admin?: boolean;
  review?: boolean;
}[] = [
  { key: 'today', icon: 'i-ph-sun', activeIcon: 'i-ph-sun-fill', to: '/' },
  { key: 'visits', icon: 'i-ph-list-bullets', activeIcon: 'i-ph-list-bullets-fill', to: '/visits', review: true },
  { key: 'species', icon: 'i-ph-bird', activeIcon: 'i-ph-bird-fill', to: '/species' },
  { key: 'stats', icon: 'i-ph-chart-bar', activeIcon: 'i-ph-chart-bar-fill', to: '/stats' },
  { key: 'settings', icon: 'i-ph-gear', activeIcon: 'i-ph-gear-fill', to: '/settings' },
];

/** Whether `path` is inside the section an entry leads to; the weather page belongs to the home page. */
export const isNavActive = (to: string, path: string) =>
  to === '/' ? path === '/' || path === '/weather' : path === to || path.startsWith(`${to}/`);

/** The entries an account sees. */
export const navItemsFor = (isAdmin: boolean) => NAV_ITEMS.filter(item => !item.admin || isAdmin);
