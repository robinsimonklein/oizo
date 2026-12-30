export type NowPlaying = {
  title: string;
  /** A second line: where it is. */
  subtitle?: string;
  /** Shown instead of the application's icon, when it can be loaded. */
  image?: string;
};

/**
 * What the system's player says of a video or a sound (an iPhone's lock screen, a keyboard's media keys), from the moment it plays
 * until its page is left. Without it, an iPhone shows the page's SVG icon, whose transparent corners it paints white.
 */
export const useNowPlaying = (media: Readonly<Ref<HTMLMediaElement | null | undefined>>, info: () => NowPlaying) => {
  let mine: MediaMetadata | undefined;

  const say = () => {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const { title, subtitle, image } = info();
    mine = new MediaMetadata({
      title,
      artist: subtitle ?? 'Oizo',
      artwork: [
        ...(image ? [{ src: image, sizes: '480x480', type: 'image/jpeg' }] : []),
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
    });
    navigator.mediaSession.metadata = mine;
  };
  // Another may have spoken since: what it says stays.
  const forget = () => {
    if (mine && navigator.mediaSession.metadata === mine) navigator.mediaSession.metadata = null;
    mine = undefined;
  };

  // Again after another spoke, but not each time this one resumes: its image would load again.
  useEventListener(media, 'playing', () => {
    if (!mine || navigator.mediaSession.metadata !== mine) say();
  });
  // A species corrected or identified while its video plays.
  watch(
    () => JSON.stringify(info()),
    () => mine && say(),
  );
  onDeactivated(forget);
  onBeforeUnmount(forget);
  return { forget };
};
