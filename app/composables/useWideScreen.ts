/** Whether the screen is at least a tablet's width, Tailwind's `md`: side panels and popovers instead of drawers. */
export const useWideScreen = () => useMediaQuery('(min-width: 768px)');

/** Room for a second column next to the content: the `detail` breakpoint of the styles. */
export const useDetailScreen = () => useMediaQuery('(min-width: 68.75rem)');
