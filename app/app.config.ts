export default defineAppConfig({
  ui: {
    // The palette (sage primary, green-tinted neutrals) is set in main.css on top of the neutral scale.
    colors: { primary: 'neutral', neutral: 'neutral' },
    // The side navigation shows from 768 px (Nuxt UI plans it for 1024 px). It is tinted, so its selected item takes
    // the next shade to stay visible.
    dashboardSidebar: { slots: { root: 'md:flex bg-muted [--ui-bg-elevated:var(--ui-bg-accented)]' } },
    // Below 768 px the panels share the height with the tab bar.
    dashboardPanel: { slots: { root: 'min-h-0 shrink md:min-h-0 md:not-last:border-e md:not-last:border-default' } },
    dashboardNavbar: { slots: { root: 'px-4 sm:px-4' } },
    // In a panel's scrolling column, an alert keeps its height instead of being squeezed and clipped.
    alert: { slots: { root: 'shrink-0' } },
  },
});
