/** Opened from its icon on the home screen, not in a browser tab. The second one is Safari's own. */
export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true;
