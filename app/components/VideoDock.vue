<template>
  <!--
    The video's own room in the page, kept while it floats so that nothing below moves. On a phone, the room itself stays
    at the top of the page, at the very edge of its box.
  -->
  <div
    ref="frame"
    class="flex aspect-video max-h-[max(14rem,calc(100dvh-16rem))] w-full items-end justify-start rounded-lg"
    :class="{ 'bg-elevated/50 p-3': docked, [PINNED]: phone }"
    :style="phone ? { top: `-${inset}px` } : undefined"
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
// Pinned on a phone, over the page's own color (behind its rounded corners), with what passes under it fading out over
// a few pixels below it rather than cut short.
const PINNED =
  'sticky z-20 bg-default after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-5 after:bg-linear-to-b after:from-(--ui-bg) after:to-transparent';
// The width under which the dashboard is laid out for a phone (Tailwind's `sm`).
const phone = useMediaQuery('(max-width: 639.98px)');
// The page box's own top margin, which a pinned box would otherwise keep.
const inset = ref(0);

// The page's own scrolling box (the dashboard panel's body), not the window.
const scroller = ref<HTMLElement | null>(null);
onMounted(() => {
  let parent = frame.value?.parentElement ?? null;
  while (parent && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement;
  scroller.value = parent;
  place();
  update();
});
onBeforeUnmount(() => scroller.value?.style.removeProperty('scroll-padding-top'));

// The corner of the page's box, inside its scroll bar.
const place = () => {
  const box = scroller.value;
  if (!box) return;
  inset.value = parseFloat(getComputedStyle(box).paddingTop) || 0;
  const rect = box.getBoundingClientRect();
  const width = Math.round(Math.min(WIDEST, Math.max(NARROWEST, box.clientWidth * SHARE)));
  corner.value = {
    top: `${rect.top + box.clientTop + MARGIN}px`,
    left: `${rect.left + box.clientLeft + box.clientWidth - MARGIN - width}px`,
    width: `${width}px`,
  };
  // What the page brings into view (a row asked about) is not hidden under the video.
  if (phone.value && frame.value) box.style.scrollPaddingTop = `${frame.value.offsetHeight}px`;
  else if (docked.value) box.style.scrollPaddingTop = `${(width * 9) / 16 + 2 * MARGIN}px`;
  else box.style.removeProperty('scroll-padding-top');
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
  const top = scroller.value.getBoundingClientRect().top + scroller.value.clientTop;
  const seen = room.height ? (room.bottom - top) / room.height : 1;
  if (phone.value) {
    if (docked.value) void move(false);
  } else if (!docked.value && seen < AWAY) void move(true);
  else if (docked.value && seen > BACK) void move(false);
};

// Up to the video's room: it goes back there.
const bringBack = () => {
  if (!scroller.value || !frame.value) return;
  const top = scroller.value.getBoundingClientRect().top + scroller.value.clientTop;
  const inset = parseFloat(getComputedStyle(scroller.value).paddingTop) || 0;
  scroller.value.scrollBy({ top: frame.value.getBoundingClientRect().top - top - inset, behavior: 'smooth' });
};

useEventListener(scroller, 'scroll', update, { passive: true });
useResizeObserver(scroller, () => (place(), update()));
watch(phone, () => (place(), update()));
</script>
