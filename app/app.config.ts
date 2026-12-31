export default defineAppConfig({
  ui: {
    // Phosphor everywhere, including the icons Nuxt UI's own components draw.
    icons: {
      arrowDown: 'i-ph-arrow-down',
      arrowLeft: 'i-ph-arrow-left',
      arrowRight: 'i-ph-arrow-right',
      arrowUp: 'i-ph-arrow-up',
      caution: 'i-ph-warning-circle',
      check: 'i-ph-check',
      chevronDoubleLeft: 'i-ph-caret-double-left',
      chevronDoubleRight: 'i-ph-caret-double-right',
      chevronDown: 'i-ph-caret-down',
      chevronLeft: 'i-ph-caret-left',
      chevronRight: 'i-ph-caret-right',
      chevronUp: 'i-ph-caret-up',
      close: 'i-ph-x',
      copy: 'i-ph-copy',
      copyCheck: 'i-ph-check',
      dark: 'i-ph-moon',
      drag: 'i-ph-dots-six-vertical',
      edit: 'i-ph-pencil-simple',
      ellipsis: 'i-ph-dots-three',
      error: 'i-ph-x-circle',
      external: 'i-ph-arrow-up-right',
      eye: 'i-ph-eye',
      eyeOff: 'i-ph-eye-slash',
      file: 'i-ph-file',
      folder: 'i-ph-folder',
      folderOpen: 'i-ph-folder-open',
      hash: 'i-ph-hash',
      info: 'i-ph-info',
      light: 'i-ph-sun',
      loading: 'i-ph-circle-notch',
      menu: 'i-ph-list',
      minus: 'i-ph-minus',
      panelClose: 'i-ph-sidebar-simple',
      panelOpen: 'i-ph-sidebar-simple',
      plus: 'i-ph-plus',
      reload: 'i-ph-arrow-counter-clockwise',
      search: 'i-ph-magnifying-glass',
      stop: 'i-ph-stop',
      star: 'i-ph-star',
      success: 'i-ph-check-circle',
      system: 'i-ph-monitor',
      tip: 'i-ph-lightbulb',
      trash: 'i-ph-trash',
      upload: 'i-ph-upload-simple',
      warning: 'i-ph-warning',
    },
    // The palette (sage primary, green-tinted neutrals) is set in main.css on top of the neutral scale.
    colors: { primary: 'neutral', neutral: 'neutral' },
    // The side navigation shows from 768 px (Nuxt UI plans it for 1024 px). It is tinted, so its selected item takes
    // the next shade to stay visible.
    dashboardSidebar: { slots: { root: 'md:flex bg-muted [--ui-bg-elevated:var(--ui-bg-accented)]' } },
    // Below 768 px the page itself scrolls, between a title bar and a tab bar that stay (`AppNavbar`, `AppTabBar`): iOS
    // goes back to the top of nothing else when its status bar is touched. Above, each panel scrolls on its own.
    dashboardGroup: {
      base: 'max-md:static max-md:min-h-[calc(min(100lvh,100dvh+env(safe-area-inset-top,0px))-env(safe-area-inset-top,0px))] max-md:overflow-x-clip max-md:overflow-y-visible',
    },
    dashboardPanel: {
      slots: {
        root: 'min-h-0 max-md:shrink-0 max-md:basis-auto md:min-h-0 md:shrink md:not-last:border-e md:not-last:border-default',
        body: 'max-md:overflow-y-visible',
      },
    },
    // On a phone its buttons keep their size but answer over 44 px: the gap is what each gains on its sides.
    // The narrowest screens keep the small gap, for the title.
    dashboardNavbar: {
      slots: { root: 'px-4 sm:px-4', left: 'touch-targets', right: 'touch-targets min-[22.5rem]:max-md:gap-3' },
    },
    // On a phone, a tab answers over 44 px too.
    tabs: { slots: { trigger: 'max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-2' } },
    // On a phone, rows of 44 px to touch, and an opening that visibly comes out of the button.
    skeleton: { base: 'animate-skeleton' },
    dropdownMenu: {
      slots: {
        content:
          'max-md:min-w-56 max-md:data-[state=open]:animate-[menu-in_200ms_var(--ease-out)] max-md:data-[state=closed]:animate-[menu-out_150ms_var(--ease-out)]',
        label: 'max-md:min-h-11 max-md:px-3',
        item: 'max-md:min-h-11 max-md:items-center max-md:gap-3 max-md:px-3 max-md:text-base',
      },
    },
    // In a panel's scrolling column, an alert keeps its height instead of being squeezed and clipped.
    alert: { slots: { root: 'shrink-0', close: 'max-md:relative max-md:after:absolute max-md:after:-inset-3' } },
    // The close button sits over the end of the header: a long title or description wraps before reaching it.
    // The header and the footer keep their height above and below a long body.
    modal: { slots: { header: 'shrink-0', wrapper: 'min-w-0 pe-10', footer: 'shrink-0' } },
    // The sheets of a phone (`ResponsiveModal`): the header stays while the body scrolls, clear of the status bar, of
    // the home indicator and of the keyboard (`keyboard-inset.client.ts`).
    drawer: {
      slots: {
        container: 'min-h-0 flex-1 gap-0 overflow-hidden p-0',
        header: 'shrink-0 items-start px-4 pt-3 pb-4',
        close: '-me-1.5 -mt-1',
        body: 'min-h-0 not-last:pb-4 overflow-y-auto overscroll-contain px-4 pt-1 pb-[max(1rem,calc(env(safe-area-inset-bottom)-var(--keyboard-inset,0px)))]',
        footer:
          'shrink-0 flex-col-reverse gap-2 px-4 pt-1 pb-[max(1rem,calc(env(safe-area-inset-bottom)-var(--keyboard-inset,0px)))]',
      },
      // Compound, as the values they replace.
      compoundVariants: [
        {
          direction: 'bottom' as const,
          inset: false,
          class: {
            content:
              'mt-0 bottom-(--keyboard-inset,0px) max-h-[calc(var(--visible-height,100dvh)-env(safe-area-inset-top)-1rem)] rounded-t-2xl',
            handle: 'mt-2.5',
          },
        },
      ],
    },
  },
});
