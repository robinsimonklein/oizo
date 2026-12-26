/**
 * Keeps on the page how much of its bottom the on-screen keyboard covers (`--keyboard-inset`) and the height left
 * visible (`--visible-height`), for the sheets of a phone (`app.config.ts`, `drawer`). iOS slides its keyboard over the
 * page without resizing it: what is fixed to the bottom stays under it. Pinch-zoomed, the visible part says nothing of
 * the keyboard, and the last values stay.
 */
export default defineNuxtPlugin(() => {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const update = () => {
    if (viewport.scale > 1.01) return;
    const covered = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
    const { style } = document.documentElement;
    style.setProperty('--keyboard-inset', `${covered}px`);
    style.setProperty('--visible-height', `${Math.round(viewport.height)}px`);
  };
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  update();
});
