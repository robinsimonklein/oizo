<template>
  <!--
    The video's own room in the page, kept while it floats so that nothing below moves. On a phone, the room itself stays
    at the top of the page, at the very edge of its box.
  -->
  <div
    ref="frame"
    class="flex aspect-video max-h-[max(14rem,calc(100dvh-16rem))] w-full items-end justify-start"
    :class="{ 'bg-elevated/50 rounded-lg p-3': docked, [PINNED]: phone }"
    :style="phone ? { top: `${bar - inset}px` } : undefined"
  >
    <!-- Where it went, while it is away: at the bottom, the part of its room still in view. -->
    <UButton
      v-if="docked"
      :label="t('player.bringBack')"
      icon="i-ph-arrow-up"
      color="neutral"
      variant="ghost"
      @click="bringBack"
    />
    <div
      ref="float"
      :class="docked ? 'ring-default fixed z-20 rounded-lg shadow-lg ring' : 'size-full self-start'"
      :style="docked ? corner : undefined"
    >
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
// A video that, once its page has scrolled past it, floats small in the top right corner of the page, over what goes on
// passing under it, so that what is below can be looked at with the video in view; it goes back to its place when the
// page comes back up. It moves from one to the other in a short animation. A phone's screen is too small for both: the
// video stays at the top of the page, as wide as it, and the page passes under it.

// Floating once less than this share of its room is in view, back in place beyond the other: not one then the other
// at every pixel around a single limit.
const AWAY = 0.5;
const BACK = 0.65;
// Its width while floating, out of the page's, between two bounds in pixels; its margin from the page's edges.
const SHARE = 0.4;
const NARROWEST = 176;
const WIDEST = 352;
const MARGIN = 12;

const t = useTranslate();
const frame = useTemplateRef('frame');
const float = useTemplateRef('float');
const docked = ref(false);
const corner = ref<Record<string, string>>({});
// Pinned on a phone, over the page's own color: a square box, so that nothing shows around the video's rounded corners,
// with what passes under it fading out over a few pixels below it rather than cut short.
const PINNED =
  'sticky z-20 bg-default after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-5 after:bg-linear-to-b after:from-(--ui-bg) after:to-transparent';
// The width under which the dashboard is laid out for a phone (Tailwind's `sm`).
// Only once mounted: the server cannot tell, and the page it rendered must be the one the browser takes over first.
const narrow = useMediaQuery('(max-width: 639.98px)');
const mounted = useMounted();
const phone = computed(() => mounted.value && narrow.value);
// The page box's own top margin, which a pinned box would otherwise keep.
const inset = ref(0);
// The height of the title bar that stays above the page, where the window is what scrolls.
const bar = ref(0);

// What scrolls the page: its own box (the dashboard panel's body), or the window itself (a phone, a shared page).
// Null until mounted.
const scroller = shallowRef<HTMLElement | Window | null>(null);
// The box whose margin and scroll padding count, and the part of the window it shows.
const box = () => (scroller.value instanceof HTMLElement ? scroller.value : document.documentElement);
const port = () => {
  const element = scroller.value;
  if (!(element instanceof HTMLElement))
    return { top: bar.value, left: 0, width: document.documentElement.clientWidth };
  const rect = element.getBoundingClientRect();
  return { top: rect.top + element.clientTop, left: rect.left + element.clientLeft, width: element.clientWidth };
};

const find = () => {
  let parent = frame.value?.parentElement ?? null;
  while (parent && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement;
  scroller.value = parent ?? window;
  place();
  update();
};
onMounted(find);
// From one layout to the other, not the same box scrolls.
const wide = useMediaQuery('(min-width: 48rem)');
watch(
  wide,
  () => {
    if (scroller.value) box().style.removeProperty('scroll-padding-top');
    find();
  },
  { flush: 'post' },
);
onBeforeUnmount(() => scroller.value && box().style.removeProperty('scroll-padding-top'));

// The corner of the page's box, inside its scroll bar.
const place = () => {
  if (!scroller.value) return;
  inset.value = scroller.value instanceof HTMLElement ? parseFloat(getComputedStyle(box()).paddingTop) || 0 : 0;
  const navbar = frame.value?.closest('[id*="-panel-"]')?.querySelector<HTMLElement>('[data-app-navbar]');
  bar.value = scroller.value instanceof HTMLElement ? 0 : (navbar?.offsetHeight ?? 0);
  const { top, left, width: room } = port();
  const width = Math.round(Math.min(WIDEST, Math.max(NARROWEST, room * SHARE)));
  corner.value = { top: `${top + MARGIN}px`, left: `${left + room - MARGIN - width}px`, width: `${width}px` };
  // What the page brings into view (a row asked about) is not hidden under the video.
  const { style } = box();
  if (phone.value && frame.value) style.scrollPaddingTop = `${bar.value + frame.value.offsetHeight}px`;
  else if (docked.value) style.scrollPaddingTop = `${bar.value + (width * 9) / 16 + 2 * MARGIN}px`;
  else style.removeProperty('scroll-padding-top');
};

// From where it is to where it goes, the same box moved and scaled back (the video keeps playing all along).
const move = async (next: boolean) => {
  const element = float.value;
  if (!element) return;
  const first = element.getBoundingClientRect();
  docked.value = next;
  place();
  await nextTick();
  const last = element.getBoundingClientRect();
  if (!last.width || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  element.animate(
    [
      {
        transformOrigin: 'top left',
        transform: `translate(${first.left - last.left}px, ${first.top - last.top}px) scale(${first.width / last.width})`,
      },
      { transformOrigin: 'top left', transform: 'none' },
    ],
    { duration: 280, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
  );
};

const update = () => {
  if (!scroller.value || !frame.value) return;
  const room = frame.value.getBoundingClientRect();
  const seen = room.height ? (room.bottom - port().top) / room.height : 1;
  if (phone.value) {
    if (docked.value) void move(false);
  } else if (!docked.value && seen < AWAY) void move(true);
  else if (docked.value && seen > BACK) void move(false);
};

// Up to the video's room: it goes back there.
const bringBack = () => {
  if (!scroller.value || !frame.value) return;
  scroller.value.scrollBy({
    top: frame.value.getBoundingClientRect().top - port().top - inset.value,
    behavior: 'smooth',
  });
};

useEventListener(scroller, 'scroll', update, { passive: true });
useResizeObserver(
  () => scroller.value && box(),
  () => (place(), update()),
);
watch(phone, () => (place(), update()));
</script>
