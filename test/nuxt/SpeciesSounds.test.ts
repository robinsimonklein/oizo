import { mountSuspended } from '@nuxt/test-utils/runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SpeciesSounds from '~/components/SpeciesSounds.vue';
import type { SpeciesSound } from '#shared/utils/sound';

const sound = (kind: SpeciesSound['kind'], key: string): SpeciesSound => ({
  kind,
  duration: 12.4,
  audio: `/api/species/7/sounds/${key}.m4a`,
  spectrogram: `/api/species/7/sounds/${key}.webp`,
  maxFrequency: 12_000,
  author: 'Jo Recordist',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
  source: 'https://commons.wikimedia.org/wiki/File:Example.mp3',
});

const played: FakeAudio[] = [];
class FakeAudio extends EventTarget {
  duration = 12.4;
  currentTime = 0;
  error = null;
  src: string;
  constructor(src: string) {
    super();
    this.src = src;
    played.push(this);
  }
  play = vi.fn(async () => void this.dispatchEvent(new Event('playing')));
  pause = vi.fn(() => void this.dispatchEvent(new Event('pause')));
  removeAttribute = vi.fn();
}

beforeEach(() => {
  played.length = 0;
  vi.stubGlobal('Audio', FakeAudio);
});
afterEach(() => vi.unstubAllGlobals());

const mount = () => mountSuspended(SpeciesSounds, { props: { sounds: [sound('song', 'a'), sound(null, 'b')] } });

describe('species sounds', () => {
  it('says what each recording is and how long, and downloads nothing yet', async () => {
    const list = await mount();
    const rows = list.findAll('li');
    expect(rows.map(row => row.find('p').text())).toEqual(['Song', 'Recording']);
    expect(rows[0]!.text()).toContain('0:12');
    expect(played).toHaveLength(0);
    expect(list.find('canvas').exists()).toBe(false);
  });

  it('tells apart several recordings of the same thing', async () => {
    const list = await mountSuspended(SpeciesSounds, { props: { sounds: [sound(null, 'a'), sound(null, 'b')] } });
    expect(list.findAll('li').map(row => row.find('p').text())).toEqual(['Recording 1', 'Recording 2']);
  });

  it('plays one recording at a time, with its spectrogram, its author and its license', async () => {
    const list = await mount();
    const [song, other] = list.findAll('li button');
    await song!.trigger('click');
    expect(played[0]!.src).toBe('/api/species/7/sounds/a.m4a');
    expect(list.findAll('[role=slider]')).toHaveLength(1);
    expect(song!.attributes('aria-label')).toBe('Pause: Song');
    expect(list.text()).toContain('Jo Recordist');
    expect(list.text()).toContain('CC BY-SA 4.0');

    await other!.trigger('click');
    expect(played[0]!.pause).toHaveBeenCalled();
    expect(played[1]!.src).toBe('/api/species/7/sounds/b.m4a');
    expect(list.findAll('[role=slider]')).toHaveLength(1);
    expect(song!.attributes('aria-label')).toBe('Play: Song');
  });

  it('goes on where it was paused', async () => {
    const list = await mount();
    const button = list.find('li button');
    await button.trigger('click');
    await button.trigger('click');
    expect(button.attributes('aria-label')).toBe('Play: Song');
    await button.trigger('click');
    expect(played).toHaveLength(1);
    expect(played[0]!.play).toHaveBeenCalledTimes(2);
  });

  it('says when a recording cannot be had, and tries again on another press', async () => {
    const list = await mount();
    const button = list.find('li button');
    await button.trigger('click');
    played[0]!.dispatchEvent(new Event('error'));
    await list.vm.$nextTick();
    expect(list.find('[role=status]').text()).toContain('cannot be loaded');

    await button.trigger('click');
    expect(played).toHaveLength(2);
    expect(list.find('[role=status]').exists()).toBe(false);
  });
});
