<template>
  <!-- Where the frame would begin, unpinned: how far the page went past it says how much the video shrinks. -->
  <div ref="mark" class="mb-0" aria-hidden="true" />
  <!--
    The frame keeps the video's own room in the page, so that nothing below moves while it shrinks; what it leaves
    uncovered shows, and takes the clicks of, what passes under it.
  -->
  <div
    ref="frame"
    class="pointer-events-none sticky z-10 aspect-video max-h-[max(14rem,calc(100dvh-16rem))] w-full"
    :style="{ top: `-${inset}px` }"
  >
    <div
      class="bg-default pointer-events-auto flex justify-center"
      :style="{ paddingTop: `${gap}px`, paddingBottom: `${gap}px` }"
    >
      <div class="max-w-full" :style="{ width: height ? `${(height * 16) / 9}px` : '100%' }">
        <slot />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// A video that stays at the top of its page as the page scrolls, shrinking with it down to a third of the window (no
// more than its size on a phone), so that what is below can be looked at with the video in view. It shrinks as much as
// the page went past it, so it follows the scroll without a jump either way.
const SHARE = 0.35;
// Between the pinned video and what passes under it, in pixels.
const GAP = 12;

const mark = useTemplateRef('mark');
const frame = useTemplateRef('frame');
// The video's height (null: as it comes, before the page is measured), and the margin around it while pinned.
const height = ref<number | null>(null);
const gap = ref(0);
// The scrolling box's own top margin, which a pinned box would otherwise keep: the video is pinned at its very edge.
const inset = ref(0);

// The page's own scrolling box (the dashboard panel's body), not the window.
const scroller = ref<HTMLElement | null>(null);
onMounted(() => {
  let parent = frame.value?.parentElement ?? null;
  while (parent && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement;
  scroller.value = parent;
  measure();
});
onBeforeUnmount(() => scroller.value?.style.removeProperty('scroll-padding-top'));

const update = () => {
  if (!scroller.value || !mark.value || !frame.value) return;
  const past =
    scroller.value.getBoundingClientRect().top + scroller.value.clientTop - mark.value.getBoundingClientRect().top;
  const full = frame.value.clientHeight;
  const least = Math.min(full, Math.round(window.innerHeight * SHARE));
  if (past <= 0) {
    height.value = full;
    gap.value = 0;
    scroller.value.style.removeProperty('scroll-padding-top');
    return;
  }
  gap.value = Math.min(GAP, past / 2);
  height.value = Math.max(least, full - past);
  // What the page brings into view (a row asked about) is not hidden under the video.
  scroller.value.style.scrollPaddingTop = `${height.value + 2 * gap.value}px`;
};

// The margin changes with the window's width.
const measure = () => {
  if (scroller.value) inset.value = parseFloat(getComputedStyle(scroller.value).paddingTop) || 0;
  update();
};

useEventListener(scroller, 'scroll', update, { passive: true });
useResizeObserver(frame, measure);
</script>
