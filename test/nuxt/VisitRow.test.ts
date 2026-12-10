import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it } from 'vitest';
import VisitRow from '~/components/VisitRow.vue';

const visit = {
  id: 7,
  speciesId: 1,
  species: 'Pie bavarde',
  scientificName: 'Pica pica',
  speciesScore: 0.92,
  identifying: false,
  reviewed: false,
  toReview: false,
  siteId: 1,
  favorite: false,
  locked: false,
  site: 'Mangeoire',
  startedAt: '2026-12-08T10:00:00.000Z',
  endedAt: '2026-12-08T10:01:10.000Z',
  birds: 1,
  coverId: null,
  coverBox: null,
};

describe('ligne d’une visite', () => {
  // The interface is in English unless the browser or the account says otherwise.
  it('affiche l’espèce, la durée et mène à la fiche', async () => {
    const row = await mountSuspended(VisitRow, { props: { visit } });

    expect(row.text()).toContain('Pie bavarde');
    expect(row.text()).toContain('1 min 10 secs');
    expect(row.text()).not.toContain('To review');
    expect(row.get('a').attributes('href')).toBe('/visits/7');
  });

  it('signale l’effectif et une identification incertaine', async () => {
    const row = await mountSuspended(VisitRow, {
      props: { visit: { ...visit, birds: 3, speciesScore: 0.5, toReview: true } },
    });

    expect(row.text()).toContain('×3');
    expect(row.text()).toContain('To review');
  });

  it('distingue une identification en cours d’une espèce inconnue', async () => {
    const unknown = { ...visit, species: null, speciesScore: null };
    const pending = await mountSuspended(VisitRow, { props: { visit: { ...unknown, identifying: true } } });
    expect(pending.text()).toContain('Identification in progress');

    const row = await mountSuspended(VisitRow, { props: { visit: { ...unknown, endedAt: null } } });

    expect(row.text()).toContain('Unknown species');
    expect(row.text()).toContain('In progress');
  });
});
