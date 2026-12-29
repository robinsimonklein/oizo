import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime';
import { flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import VisitReview from '~/components/VisitReview.vue';

const group = (id: number | null, name: string | null, extra = {}) => ({
  id,
  name,
  scientificName: null,
  birds: 1,
  detections: 1,
  score: id ? 0.55 : null,
  sure: false,
  reviewed: false,
  toReview: true,
  coverId: null,
  coverBox: null,
  ...extra,
});

const detection = (id: string, speciesId: number | null, from: number) => ({
  id,
  startedAt: new Date(Date.UTC(2026, 11, 8, 10, 0, from)).toISOString(),
  endedAt: new Date(Date.UTC(2026, 11, 8, 10, 0, from + 10)).toISOString(),
  lastSeenAt: null,
  videoShift: 0,
  species: speciesId ? 'Blue tit' : null,
  speciesScore: speciesId ? 0.55 : null,
  speciesId,
  identifying: false,
  hasSnapshot: false,
  reviewed: false,
  reviewedAt: null as string | null,
  reviewedBy: null as string | null,
});

const visit = {
  id: 7,
  siteId: 1,
  startedAt: '2026-12-08T10:00:00.000Z',
  recordings: [],
  preRoll: 2,
  detections: [detection('a', 2, 0), detection('b', 2, 12), detection('c', null, 26)],
};

const blueTit = group(2, 'Blue tit', { birds: 2, detections: 2 });
const unnamed = group(null, null);

const saved = vi.fn();
registerEndpoint('/api/visits/7/suggestions', () => ({
  referenceId: 'reference',
  suggestions: [
    { id: 3, name: 'Coal tit', score: 0.3, referenceId: 'coal' },
    { id: 4, name: 'Great tit', score: 0.1, referenceId: 'great' },
  ],
}));
registerEndpoint('/api/visits/7/species', { method: 'PUT', handler: () => (saved(), { ok: true, visitId: 7 }) });
const savedOne = vi.fn();
registerEndpoint('/api/detections/b/species', { method: 'PUT', handler: () => (savedOne(), { visitId: 7 }) });

const mount = async (props = {}) => {
  const review = await mountSuspended(VisitReview, { props: { visit, group: blueTit, ...props } });
  await flushPromises();
  return review;
};

beforeEach(() => (saved.mockClear(), savedOne.mockClear()));

describe('visit review', () => {
  it('asks whether the birds are the species the model suggested, with a picture to compare with', async () => {
    const review = await mount();

    expect(review.text()).toContain('Blue tit ?');
    expect(review.text()).toContain('These 2 birds');
    expect(review.text()).toContain('55');
    // Each bird shown, to tell them apart.
    expect(review.findAll('button[aria-label="Play from this bird’s arrival"]')).toHaveLength(2);
    // The picture of the species, taken here.
    expect(review.find('img[src="/api/detections/reference/crop.jpg?w=640&f=webp"]').exists()).toBe(true);
    // Alone to review: nothing to go through.
    expect(review.find('nav').exists()).toBe(false);
  });

  it('confirms the species in one press', async () => {
    const review = await mount();

    await review
      .findAll('button')
      .find(button => button.text().includes('That’s right'))!
      .trigger('click');
    await vi.waitFor(() => expect(review.emitted('reviewed')).toEqual([[false, 7]]));
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('answers for one bird alone once it is picked among several', async () => {
    const review = await mount();
    const second = review.findAll('button[aria-label="Play from this bird’s arrival"]')[1]!;
    expect(second.attributes('aria-pressed')).toBe('false');

    await second.trigger('click');
    expect(second.attributes('aria-pressed')).toBe('true');
    expect(review.text()).toContain('This bird alone');
    // The second blue tit arrives 12 s into the visit, 14 s into its video: played from 2 s before.
    expect(review.emitted('play')).toEqual([[12]]);

    await review
      .findAll('button')
      .find(button => button.text().includes('That’s right'))!
      .trigger('click');
    // The other bird is still to name.
    await vi.waitFor(() => expect(review.emitted('reviewed')).toEqual([[true, 7]]));
    expect(savedOne).toHaveBeenCalledTimes(1);
    expect(saved).not.toHaveBeenCalled();
  });

  it('plays the video from the bird shown', async () => {
    const review = await mount();
    await review.find('button[aria-label="Play from this bird’s arrival"]').trigger('click');
    // The first blue tit arrives with the visit, 2 s into its video: played from 2 s before, its very start.
    expect(review.emitted('play')).toEqual([[0]]);
  });

  it('only asks to name the birds the model could not name', async () => {
    const review = await mount({ group: unnamed });

    expect(review.text()).toContain('Which species?');
    expect(review.text()).toContain('This bird');
    expect(review.findAll('button').some(button => button.text().includes('That’s right'))).toBe(false);
    expect(review.findAll('button').some(button => button.text().includes('Name the species'))).toBe(true);
    expect(review.find('img').exists()).toBe(false);
  });

  it('says which of the species to review it is, and leads to the others', async () => {
    const review = await mount({ position: 2, count: 3 });

    expect(review.find('nav').text()).toBe('2 / 3');
    await review.find('button[aria-label="Next species to review"]').trigger('click');
    await review.find('button[aria-label="Previous species to review"]').trigger('click');
    expect(review.emitted('go')).toEqual([[1], [-1]]);
  });

  it('confirms with Enter when the keyboard is enough', async () => {
    const review = await mount({ shortcuts: true });
    expect(review.text()).toContain('↵');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await vi.waitFor(() => expect(review.emitted('reviewed')).toHaveLength(1));
    expect(saved).toHaveBeenCalledTimes(1);
  });
});
