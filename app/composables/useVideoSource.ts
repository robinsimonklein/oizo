import type Hls from 'hls.js';

/**
 * Gives a video element its source once mounted: an mp4 file as it is, an HLS playlist through hls.js where the browser
 * does not play it itself. `unavailable` turns true when it cannot be played.
 */
export const useVideoSource = (video: Readonly<Ref<HTMLVideoElement | null>>, src: () => string) => {
  const unavailable = ref(false);

  let hls: Hls | undefined;
  let destroyed = false;

  onMounted(async () => {
    const element = video.value!;
    // Safari plays HLS itself; other browsers go through hls.js, loaded only here.
    const native = !!element.canPlayType('application/vnd.apple.mpegurl');
    // An mp4 file copied into the application plays everywhere, without hls.js.
    const direct = src().endsWith('.mp4');

    if (!direct && (!native || !navigator.vendor.startsWith('Apple'))) {
      const { default: Player } = await import('hls.js/light');
      if (destroyed) return;

      if (Player.isSupported()) {
        hls = new Player();
        hls.on(Player.Events.ERROR, (_event, data) => {
          if (data.fatal) unavailable.value = true;
        });
        hls.loadSource(src());
        hls.attachMedia(element);
        return;
      }
    }

    element.addEventListener('error', () => (unavailable.value = true));
    element.src = src();
  });

  onBeforeUnmount(() => {
    destroyed = true;
    hls?.destroy();
  });

  return { unavailable };
};
