/** Whether the screen is at least a tablet's width, Tailwind's `md`: side panels and popovers instead of drawers. */
export const useWideScreen = () => useMediaQuery('(min-width: 768px)');
