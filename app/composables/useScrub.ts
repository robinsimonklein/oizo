/**
 * Dragging along a bar: `onRatio` gets where the pointer is across the element, between 0 and 1, from the press to the
 * release. Bind `handlers` with `v-on`.
 */
export const useScrub = (onRatio: (_ratio: number) => void) => {
  const scrubbing = ref(false);

  const report = (event: PointerEvent) => {
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (bounds.width) onRatio(Math.min(Math.max((event.clientX - bounds.left) / bounds.width, 0), 1));
  };

  const handlers = {
    pointerdown: (event: PointerEvent) => {
      if (event.button !== 0) return;
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
      scrubbing.value = true;
      report(event);
    },
    pointermove: (event: PointerEvent) => scrubbing.value && report(event),
    pointerup: () => (scrubbing.value = false),
    pointercancel: () => (scrubbing.value = false),
  };

  return { scrubbing, handlers };
};
