import { mountSuspended } from '@nuxt/test-utils/runtime';
import { beforeEach, describe, expect, it } from 'vitest';
import VisitRow from '~/components/VisitRow.vue';

const magpie = {
  id: 1,
  name: 'Pie bavarde',
  scientificName: 'Pica pica',
  birds: 1,
  detections: 1,
  score: 0.92,
  sure: true,
  reviewed: false,
  toReview: false,
  coverId: null,
  coverBox: null,
};

const visit = {
  id: 7,
  species: [magpie],
  identifying: false,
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

const signInAs = (role: string) => {
  useState('auth:session').value = { user: { id: 'me', name: 'Me', role }, session: {} };
};
beforeEach(() => signInAs('user'));

describe('ligne d’une visite', () => {
  // The interface is in English unless the browser or the account says otherwise.
  it('affiche l’espèce, la durée et mène à la fiche', async () => {
    const row = await mountSuspended(VisitRow, { props: { visit } });

    expect(row.text()).toContain('Pie bavarde');
    expect(row.text()).toContain('1 min');
    expect(row.text()).toContain('1 bird');
    expect(row.text()).not.toContain('To review');
    expect(row.get('a').attributes('href')).toBe('/visits/7');
  });

  it('signale l’effectif et une identification incertaine', async () => {
    const row = await mountSuspended(VisitRow, {
      props: {
        visit: { ...visit, birds: 3, species: [{ ...magpie, birds: 3, score: 0.5, sure: false }], toReview: true },
      },
    });

    expect(row.text()).toContain('×3');
    expect(row.text()).toContain('To review');
  });

  it('asks an observer to review nothing', async () => {
    signInAs('observer');
    const row = await mountSuspended(VisitRow, { props: { visit: { ...visit, toReview: true } } });

    expect(row.text()).not.toContain('To review');
  });

  it('names every species of the visit', async () => {
    const tit = { ...magpie, id: 2, name: 'Mésange bleue', birds: 2 };
    const row = await mountSuspended(VisitRow, { props: { visit: { ...visit, species: [magpie, tit] } } });

    expect(row.text()).toContain('Pie bavarde and Mésange bleue ×2');
  });

  it('distingue une identification en cours d’une espèce inconnue', async () => {
    const unknown = { ...visit, species: [] };
    const pending = await mountSuspended(VisitRow, { props: { visit: { ...unknown, identifying: true } } });
    expect(pending.text()).toContain('Identification in progress');

    const row = await mountSuspended(VisitRow, { props: { visit: { ...unknown, endedAt: null } } });

    expect(row.text()).toContain('Unknown species');
    expect(row.text()).toContain('In progress');
  });
});
