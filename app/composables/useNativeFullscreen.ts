import type { Ref } from 'vue';

export type IosVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitSupportsFullscreen?: boolean;
  webkitDisplayingFullscreen?: boolean;
};

/**
 * Follows the iPhone's native video player (the only fullscreen a video has there) and keeps the page usable around it.
 *
 * In a home screen app, closing that player, or coming back to the app after a while, can leave the page showing but
 * deaf to touches until something makes WebKit lay it out and hit-test it again. So when the player closes or the page
 * comes back, the page is nudged (focus released, layout forced, scroll position rewritten); and a video removed from the
 * page while the native player still shows it is closed first.
 */
export const useNativeFullscreen = (video: Ref<HTMLVideoElement | null | undefined>, onEnd?: () => void) => {
  const active = ref(false);

  const enter = () => {
    const element = video.value as IosVideo | null | undefined;
    if (!element?.webkitEnterFullscreen || element.webkitSupportsFullscreen === false) return false;
    element.webkitEnterFullscreen();
    return true;
  };

  /** Closes the native player, when it shows the video. */
  const exit = () => {
    const element = video.value as IosVideo | null | undefined;
    if (element?.webkitDisplayingFullscreen) element.webkitExitFullscreen?.();
  };

  const wake = () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const root = document.scrollingElement;
    void root?.getBoundingClientRect();
    document.body.style.pointerEvents = 'auto';
    requestAnimationFrame(() => {
      root?.scrollTo({ top: root.scrollTop });
      document.body.style.pointerEvents = '';
    });
  };

  const began = () => (active.value = true);
  const ended = () => {
    active.value = false;
    wake();
    // The player is gone a moment after the event: once more when the page has settled.
    setTimeout(wake, 300);
    onEnd?.();
  };
  // Back from the background (or from the back/forward cache): nothing may be left from the last time.
  const returned = () => document.visibilityState === 'visible' && !active.value && wake();
  const restored = (event: PageTransitionEvent) => event.persisted && returned();

  onMounted(() => {
    video.value?.addEventListener('webkitbeginfullscreen', began);
    video.value?.addEventListener('webkitendfullscreen', ended);
    document.addEventListener('visibilitychange', returned);
    window.addEventListener('pageshow', restored);
  });
  // Removing a video from the page while the native player shows it can leave the app unable to take any tap.
  onBeforeUnmount(exit);
  onUnmounted(() => {
    video.value?.removeEventListener('webkitbeginfullscreen', began);
    video.value?.removeEventListener('webkitendfullscreen', ended);
    document.removeEventListener('visibilitychange', returned);
    window.removeEventListener('pageshow', restored);
  });

  return { active, enter, exit };
};
