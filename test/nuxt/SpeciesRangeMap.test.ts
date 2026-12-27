import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime';
import { flushPromises } from '@vue/test-utils';
import { createError } from 'h3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SpeciesRangeMap from '~/components/SpeciesRangeMap.vue';

let appear: () => void;
class FakeObserver {
  constructor(callback: IntersectionObserverCallback) {
    appear = () => callback([{ isIntersecting: true } as IntersectionObserverEntry], this as never);
  }
  observe = vi.fn();
  disconnect = vi.fn();
}
beforeEach(() => void vi.stubGlobal('IntersectionObserver', FakeObserver));
afterEach(() => vi.unstubAllGlobals());

const asked = vi.fn();
const range = { path: 'M1 1l5 0l0 5z', view: [0, 0, 900, 506], source: 'https://www.inaturalist.org/taxa/1' };
registerEndpoint('/api/species/1/range', () => {
  asked();
  return { ...range, atSea: false };
});
registerEndpoint('/api/species/2/range', () => ({ ...range, atSea: true }));
registerEndpoint('/api/species/3/range', () => {
  throw createError({ statusCode: 404 });
});

const mount = async (speciesId: number) => {
  const map = await mountSuspended(SpeciesRangeMap, { props: { speciesId, species: 'Great tit' } });
  return map;
};

describe('species range map', () => {
  it('asks for the range once in view, then draws it on the land with its source', async () => {
    const map = await mount(1);
    await flushPromises();
    expect(asked).not.toHaveBeenCalled();

    appear();
    await vi.waitFor(() => expect(map.find('svg').exists()).toBe(true));
    expect(asked).toHaveBeenCalledOnce();
    expect(map.find('svg').attributes()).toMatchObject({ viewBox: '0 0 900 506', role: 'img' });
    expect(map.find('svg').attributes('aria-label')).toContain('Great tit');
    expect(map.find('path[clip-path]').attributes('d')).toBe(range.path);
    expect(map.findAll('a').map(link => link.attributes('href'))).toContain(range.source);
  });

  it('colors the sea too for a species that lives there', async () => {
    const map = await mount(2);
    appear();
    await vi.waitFor(() => expect(map.find('svg').exists()).toBe(true));
    expect(map.find('path[clip-path]').exists()).toBe(false);
  });

  it('says when the map cannot be had', async () => {
    const map = await mount(3);
    appear();
    await vi.waitFor(() => expect(map.find('[role=status]').exists()).toBe(true));
    expect(map.find('svg').exists()).toBe(false);
  });
});
