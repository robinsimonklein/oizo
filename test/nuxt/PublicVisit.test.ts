import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it } from 'vitest';
import PublicVisit from '~/components/PublicVisit.vue';

const STUBS = { stubs: { UTooltip: { template: '<span><slot /></span>' } } };

const startedAt = '2026-12-08T10:00:00.000Z';
const endedAt = '2026-12-08T10:00:36.000Z';

const visit: PublicVisitDetail = {
  id: 7,
  species: [{ name: 'Great tit', scientificName: 'Parus major', birds: 1, coverId: null }],
  birds: 1,
  startedAt,
  endedAt,
  duration: 36,
  inProgress: false,
  coverId: null,
  coverBox: null,
  weather: null,
  sun: null,
  video: null,
  timeline: {
    startedAt,
    endedAt,
    identifying: false,
    species: [
      {
        id: 1,
        name: 'Great tit',
        scientificName: 'Parus major',
        birds: 1,
        detections: 1,
        score: null,
        sure: true,
        reviewed: false,
        toReview: false,
        coverId: null,
        coverBox: null,
      },
    ],
    detections: [
      {
        id: 'a',
        startedAt,
        endedAt,
        lastSeenAt: null,
        videoShift: 0,
        species: 'Great tit',
        speciesScore: null,
        speciesId: 1,
        identifying: false,
        hasSnapshot: false,
        reviewed: false,
        reviewedAt: null,
        reviewedBy: null,
      },
    ],
    recordings: [],
    preRoll: 2,
  },
};

const mount = (showTimes: boolean, shown = visit) =>
  mountSuspended(PublicVisit, {
    props: { visit: shown, base: '/api/public/token', site: 'Feeder', placeLabel: null, showTimes },
    global: STUBS,
  });

describe('PublicVisit', () => {
  it('lists the birds of a visit without a video, with nothing to change nor to open', async () => {
    const page = await mount(true);
    expect(page.find('video').exists()).toBe(false);
    const row = page.find('[data-row="1"]');
    expect(row.text()).toContain('Great tit');
    expect(row.text()).toContain('Parus major');
    expect(row.find('a').exists()).toBe(false);
    expect(row.find('[data-confirm]').exists()).toBe(false);
    expect(page.find('section').text()).toMatch(/\d{1,2}:00:36/);
  });

  it('credits Open-Meteo next to the weather, and only then', async () => {
    const link = 'a[href="https://open-meteo.com"]';
    expect((await mount(true)).find(link).exists()).toBe(false);
    const weather = { temperature: 4, humidity: 80, windSpeed: 5, weatherCode: 3 };
    const page = await mount(true, { ...visit, weather });
    expect(page.find(link).exists()).toBe(true);
    expect(page.find('a[href="https://creativecommons.org/licenses/by/4.0"]').text()).toBe('CC BY 4.0');
  });

  it('keeps the times out of the list when the link hides them', async () => {
    const page = await mount(false);
    expect(page.find('[data-row="1"]').exists()).toBe(true);
    expect(page.text()).not.toMatch(/\d{1,2}:\d{2}/);
  });
});
