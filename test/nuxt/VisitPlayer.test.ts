import { mountSuspended } from '@nuxt/test-utils/runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VisitPlayer from '~/components/VisitPlayer.vue';

const species = (id: number | null, name: string | null, extra = {}) => ({
  id,
  name,
  scientificName: null,
  birds: 1,
  detections: 1,
  score: id ? 0.9 : null,
  sure: !!id,
  reviewed: false,
  toReview: !id,
  coverId: null,
  coverBox: null,
  ...extra,
});

const detection = (id: string, speciesId: number | null, from: number, to: number) => ({
  id,
  startedAt: new Date(Date.UTC(2026, 11, 8, 10, 0, from)).toISOString(),
  endedAt: new Date(Date.UTC(2026, 11, 8, 10, 0, to)).toISOString(),
  lastSeenAt: null,
  videoShift: 0,
  species: speciesId === 1 ? 'Great tit' : speciesId === 2 ? 'Blue tit' : null,
  speciesScore: speciesId ? 0.9 : null,
  speciesId,
  identifying: false,
  hasSnapshot: false,
  reviewed: false,
  reviewedAt: null as string | null,
  reviewedBy: null as string | null,
});

// 36 s of visit in a video of 40 s: 2 s added on each side.
const visit = {
  startedAt: '2026-12-08T10:00:00.000Z',
  endedAt: '2026-12-08T10:00:36.000Z',
  identifying: false,
  species: [species(1, 'Great tit', { birds: 2 }), species(2, 'Blue tit'), species(null, null)],
  detections: [
    detection('a', 1, 0, 20),
    detection('b', 1, 10, 30),
    detection('c', 2, 8, 16),
    detection('d', null, 26, 36),
  ],
  recordings: [],
  preRoll: 2,
};

const LENGTH = 40;

/** The player with a video of 40 s, as a browser would report it, stopped unless `playing`. */
const mount = async (props = {}, slots = {}) => {
  const player = await mountSuspended(VisitPlayer, { props: { src: '/clip.mp4', visit, ...props }, slots });
  const video = player.find('video');
  const state = { paused: true, currentTime: 0 };
  Object.defineProperties(video.element, {
    duration: { value: LENGTH },
    paused: { get: () => state.paused },
    currentTime: { get: () => state.currentTime, set: (value: number) => (state.currentTime = value) },
    play: { value: vi.fn(async () => void (state.paused = false)) },
    pause: { value: vi.fn(() => void (state.paused = true)) },
  });
  await video.trigger('durationchange');
  const play = async () => {
    state.paused = false;
    await video.trigger('play');
  };
  const bar = player.find('[role="slider"]');
  // The bar is 400 px wide from the left edge: 10 px a second.
  bar.element.getBoundingClientRect = () => ({ left: 0, width: 400 }) as DOMRect;
  const controls = () => bar.element.parentElement!;
  return {
    player,
    video,
    bar,
    play,
    controls,
    element: video.element as unknown as Record<'play' | 'pause', ReturnType<typeof vi.fn>>,
  };
};

afterEach(() => vi.useRealTimers());

describe('visit player', () => {
  it('draws its own controls, with a line per species along the bar', async () => {
    const { player, video, bar } = await mount();

    expect(video.attributes('controls')).toBeUndefined();
    expect(bar.attributes('aria-valuemax')).toBe('40');
    expect(player.find('button[aria-label="Play"]').exists()).toBe(true);
    expect(player.find('button[aria-label="Full screen"]').exists()).toBe(true);

    // One line per species, each bird a bar; the unnamed bird, still to review, is hatched.
    const passages = bar.findAll('span.min-w-1');
    expect(passages).toHaveLength(4);
    // Each in its species' color; the unnamed bird's, still to review, is a hatching the test environment cannot draw.
    const colors = passages.map(passage => /background: var\(--species-\d\)/.test(passage.attributes('style')!));
    expect(colors).toEqual([true, true, true, false]);
    // The first great tit arrives with the visit, 2 s into the 40 s of video, and stays 20 s.
    expect(passages[0]!.attributes('style')).toContain('left: 5%');
    expect(passages[0]!.attributes('style')).toContain('width: 50%');
  });

  it('is a plain bar without a visit', async () => {
    const { bar } = await mount({ visit: undefined });
    expect(bar.findAll('span.min-w-1')).toHaveLength(0);
  });

  it('names the birds there at the moment pointed on the bar', async () => {
    const { bar } = await mount();
    expect(bar.text()).toBe('');

    // 14 s into the video, 12 s into the visit: both great tits and the blue tit.
    await bar.trigger('pointermove', { clientX: 140 });
    expect(bar.findAll('li').map(item => item.text())).toEqual(['Great tit', 'Great tit', 'Blue tit']);
    expect(bar.text()).toContain('0:14');

    // 35 s into the video: the unnamed bird alone.
    await bar.trigger('pointermove', { clientX: 350 });
    expect(bar.findAll('li').map(item => item.text())).toEqual(['Unknown species']);

    await bar.trigger('pointerleave');
    expect(bar.text()).toBe('');
  });

  it('names the species on screen at the moment played, and lets the species asked about stand out', async () => {
    const { player, video, bar, play } = await mount({ highlight: 'unknown' });
    expect(player.find('ul.pointer-events-none').exists()).toBe(false);

    (video.element as HTMLVideoElement).currentTime = 14;
    await play();
    await video.trigger('timeupdate');
    expect(
      player
        .find('ul.pointer-events-none')
        .findAll('li')
        .map(item => item.text()),
    ).toEqual(['Great tit ×2', 'Blue tit']);

    // Every line but the one of the species asked about steps back.
    const lines = [...new Set(bar.findAll('span.min-w-1').map(passage => passage.element.parentElement!))];
    expect(lines.map(line => line.classList.contains('opacity-35'))).toEqual([true, true, false]);
  });

  it('moves the video where the bar is pressed, without starting it', async () => {
    const { video, bar, element } = await mount();
    bar.element.setPointerCapture = () => {};

    await bar.trigger('pointerdown', { clientX: 100, button: 0 });
    expect((video.element as HTMLVideoElement).currentTime).toBe(10);
    expect(element.play).not.toHaveBeenCalled();
  });

  it('stops and starts on a click, but shows or hides its controls on a tap while it plays', async () => {
    vi.useFakeTimers();
    const { video, play, controls, element } = await mount();
    const hidden = () => controls().classList.contains('opacity-0');

    // Stopped: a tap starts it.
    await video.trigger('pointerdown', { pointerType: 'touch' });
    await video.trigger('click');
    expect(element.play).toHaveBeenCalledTimes(1);
    await play();
    expect(hidden()).toBe(true);

    // Playing: a tap shows the controls and leaves it playing, another puts them away.
    await video.trigger('pointerdown', { pointerType: 'touch' });
    await video.trigger('click');
    expect(hidden()).toBe(false);
    await video.trigger('pointerdown', { pointerType: 'touch' });
    await video.trigger('click');
    expect(hidden()).toBe(true);
    expect(element.pause).not.toHaveBeenCalled();

    // Shown, they go away by themselves.
    await video.trigger('pointerdown', { pointerType: 'touch' });
    await video.trigger('click');
    vi.advanceTimersByTime(3000);
    await video.trigger('timeupdate');
    expect(hidden()).toBe(true);

    // With a mouse, a click stops it.
    await video.trigger('pointerdown', { pointerType: 'mouse' });
    await video.trigger('click');
    expect(element.pause).toHaveBeenCalledTimes(1);
  });

  it('starts with its sound, then keeps the sound as it was left', async () => {
    const { player, video, play, element } = await mount();
    const media = video.element as HTMLVideoElement;
    expect(media.muted).toBe(true);

    await player.find('button[aria-label]').trigger('click');
    expect(element.play).toHaveBeenCalledTimes(1);
    expect(media.muted).toBe(false);
    await play();

    // Muted while it plays, it stays so when started again.
    media.muted = true;
    await video.trigger('click');
    await video.trigger('click');
    expect(element.play).toHaveBeenCalledTimes(2);
    expect(media.muted).toBe(true);
  });

  it('plays muted when the browser refuses the sound', async () => {
    const { video, element } = await mount();
    const media = video.element as HTMLVideoElement;
    element.play.mockImplementationOnce(async () => {
      throw new DOMException('Sound needs a press', 'NotAllowedError');
    });

    await video.trigger('click');
    await vi.waitFor(() => expect(element.play).toHaveBeenCalledTimes(2));
    expect(media.muted).toBe(true);
  });

  it('shows the review line under the image, framed with it', async () => {
    const { player } = await mount({}, { review: () => 'the question' });
    expect(player.text()).toContain('the question');
    expect(player.classes()).toContain('border');

    const { player: plain } = await mount({});
    expect(plain.classes()).not.toContain('border');
  });

  it('says where the video is to the page', async () => {
    const { player } = await mount({ length: 38 });
    // 2 s more than the visit's own video: added at its start by Frigate.
    expect(player.emitted('update:playback')!.at(-1)).toEqual([{ current: 0, duration: 40, lead: 2 }]);
  });

  describe('what the system says is playing', () => {
    const session: { metadata: MediaMetadata | null } = { metadata: null };
    beforeEach(() => {
      session.metadata = null;
      vi.stubGlobal(
        'MediaMetadata',
        vi.fn(function (this: object, init: MediaMetadataInit) {
          Object.assign(this, init);
        }),
      );
      Object.defineProperty(navigator, 'mediaSession', { value: session, configurable: true });
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(navigator, 'mediaSession');
    });
    const withPhoto = { ...visit, species: [species(1, 'Great tit', { coverId: 'a' })] };

    it('names the birds and the site with the bird’s image, until the page is left', async () => {
      const { player, video } = await mount({ visit: withPhoto, site: 'Feeder' });
      expect(session.metadata).toBeNull();
      await video.trigger('playing');
      expect(session.metadata).toMatchObject({ title: 'Great tit', artist: 'Feeder' });
      // Alone: an iPhone would prefer the icon, for its size.
      expect(session.metadata!.artwork.map(image => image.src)).toEqual(['/api/detections/a/crop.jpg']);
      player.unmount();
      expect(session.metadata).toBeNull();
    });

    it('shows the application’s icon when the image cannot be loaded', async () => {
      const images: { src?: string; onerror?: () => void }[] = [];
      vi.stubGlobal(
        'Image',
        class {
          src = '';
          onerror?: () => void;
          constructor() {
            images.push(this);
          }
        },
      );
      const { video } = await mount({ visit: withPhoto });
      await video.trigger('playing');
      images.find(image => image.src?.endsWith('/a/crop.jpg'))!.onerror!();
      expect(session.metadata!.artwork.map(image => image.src)).toEqual(['/icon-512.png']);
    });

    it('asks the shared link for the image, without naming the site', async () => {
      const { video } = await mount({ visit: withPhoto, base: '/api/public/token' });
      await video.trigger('playing');
      expect(session.metadata).toMatchObject({ title: 'Great tit', artist: 'Oizo' });
      expect(session.metadata!.artwork[0]!.src).toBe('/api/public/token/detections/a/crop.jpg');
    });
  });
});
