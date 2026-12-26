/**
 * Keeps on the page how much of its bottom the on-screen keyboard covers (`--keyboard-inset`) and the height left
 * visible (`--visible-height`), for the sheets of a phone (`app.config.ts`, `drawer`). iOS slides its keyboard over the
 * page without resizing it: what is fixed to the bottom stays under it. Pinch-zoomed, the visible part says nothing of
 * the keyboard, and the last values stay.
 *
 * A sheet that shrinks above the keyboard may leave the field being filled in below its edge: its body is scrolled back
 * to it.
 */
export default defineNuxtPlugin(() => {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const showField = () => {
    const field = document.activeElement;
    const body = field?.closest('[data-vaul-drawer] [data-slot="body"]');
    if (!field?.matches('input, textarea') || !body) return;
    const inside = body.getBoundingClientRect();
    const { top, bottom } = field.getBoundingClientRect();
    // The lowest part is under the bar iOS adds over its keyboard.
    if (top >= inside.top && bottom <= inside.bottom - 64) return;
    body.scrollTop += (top + bottom - inside.top - inside.bottom) / 2;
  };
  let covered = 0;
  const update = () => {
    if (viewport.scale > 1.01) return;
    const before = covered;
    covered = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
    const { style } = document.documentElement;
    style.setProperty('--keyboard-inset', `${covered}px`);
    style.setProperty('--visible-height', `${Math.round(viewport.height)}px`);
    if (covered > before) requestAnimationFrame(showField);
  };
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  // From one field to the next, the keyboard stays and nothing is resized.
  document.addEventListener('focusin', () => covered && requestAnimationFrame(showField));
  update();
});
