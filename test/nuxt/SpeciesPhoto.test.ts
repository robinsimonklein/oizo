import { mountSuspended } from '@nuxt/test-utils/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SpeciesPhoto from '~/components/SpeciesPhoto.vue';

afterEach(() => vi.useRealTimers());

describe('species photo', () => {
  it('shows the icon while the server downloads the photo, then asks for it again', async () => {
    const photo = await mountSuspended(SpeciesPhoto, { props: { speciesId: 7, name: 'Great tit', photo: true } });
    expect(photo.find('img').attributes('src')).toBe('/api/species/7/photo?size=small');

    vi.useFakeTimers();
    await photo.find('img').trigger('error');
    expect(photo.find('img').exists()).toBe(false);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(photo.find('img').attributes('src')).toBe('/api/species/7/photo?size=small&attempt=1');
  });

  it('gives up after a few times', async () => {
    const photo = await mountSuspended(SpeciesPhoto, { props: { speciesId: 7, name: 'Great tit', photo: true } });
    vi.useFakeTimers();
    for (let asked = 0; asked < 6; asked++) {
      await photo.find('img').trigger('error');
      await vi.advanceTimersByTimeAsync(60_000);
    }
    expect(photo.find('img').exists()).toBe(false);
  });
});
