import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it, vi } from 'vitest';
import VisitTimeline from '~/components/VisitTimeline.vue';

// Tooltips need the application's provider: their content is enough here.
const STUBS = { stubs: { UTooltip: { template: '<span><slot /></span>' } } };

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

const detection = (id: string, speciesId: number | null, from: number, to: number, extra = {}) => ({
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
  ...extra,
});

const visit = {
  id: 7,
  species: [species(1, 'Great tit', { birds: 2, detections: 2 }), species(2, 'Blue tit'), species(null, null)],
  identifying: false,
  toReview: true,
  favorite: false,
  locked: false,
  siteId: 1,
  site: 'Feeder',
  startedAt: '2026-12-08T10:00:00.000Z',
  endedAt: '2026-12-08T10:00:36.000Z',
  birds: 3,
  coverId: null,
  coverBox: null,
  weather: null,
  sun: null,
  clip: true,
  recordings: [],
  preRoll: 2,
  older: null,
  newer: null,
  detections: [
    detection('a', 1, 0, 20),
    detection('b', 1, 10, 30),
    detection('c', 2, 8, 16),
    detection('d', null, 26, 36),
  ],
};

describe('visit timeline', () => {
  it('draws one row per species, with a bar for each of its birds', async () => {
    const timeline = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit, editable: true },
    });

    expect(timeline.text()).toContain('Great tit');
    expect(timeline.text()).toContain('×2');
    expect(timeline.text()).toContain('Blue tit');
    expect(timeline.text()).toContain('Unknown species');
    expect(timeline.findAll('button[aria-pressed]:not([data-review])')).toHaveLength(4);
    // Only the unnamed bird is to review; the sure species can be changed.
    expect(timeline.findAll('button[data-review]').map(button => button.text())).toEqual(['Review']);
    expect(timeline.findAll('button[aria-label="Change the species"]')).toHaveLength(2);
  });

  it('selects a bird and moves the video to its arrival, without playing it', async () => {
    const timeline = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit, editable: true },
    });

    // The blue tit arrived 8 s into the visit, and the video starts 2 s before the visit.
    await timeline.findAll('button[aria-pressed]:not([data-review])')[2]!.trigger('click');
    expect(timeline.emitted('scrub')).toEqual([[10]]);
    expect(timeline.emitted('seek')).toBeUndefined();
    expect(timeline.emitted('update:selected')).toEqual([['c']]);
  });

  it('asks about a species to review in its own row', async () => {
    const closed = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit, editable: true },
    });
    await closed.find('button[data-review]').trigger('click');
    expect(closed.emitted('update:reviewing')).toEqual([['unknown']]);
    // The video shows the bird: it arrived 26 s into the visit.
    expect(closed.emitted('seek')).toEqual([[28]]);

    // The species asked about holds the question in place of its button.
    const asking = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit, editable: true, asking: 'unknown' },
      slots: { review: () => 'the question' },
    });
    expect(asking.text()).toContain('the question');
    expect(asking.find('button[data-review]').exists()).toBe(false);
  });

  it('heads the list with its counts of birds and species', async () => {
    const titled = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit, title: true },
    });
    expect(titled.text()).toContain('In this visit');
    expect(titled.find('header').text()).toMatch(/4 birds\s+· 2 species/);
  });

  it('through a shared link, asks the link for its images, leads nowhere and can leave times out', async () => {
    const shared = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit, base: '/api/public/token', hideTimes: true, selected: 'a' },
    });
    expect(shared.find('a').exists()).toBe(false);
    expect(shared.text()).toContain('Great tit');
    // Nothing to open: the species to review is only said to be.
    expect(shared.find('button[data-review]').exists()).toBe(false);
    expect(shared.text().match(/To review/g)).toHaveLength(1);
    expect(shared.text()).not.toMatch(/\d{2}:\d{2}:\d{2}/);
  });

  it('offers to correct the chosen bird, and to split the visit before it unless it is the first', async () => {
    const first = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit, editable: true, selected: 'a' },
    });
    expect(first.text()).toContain('Correct this bird’s species');
    expect(first.text()).not.toContain('Split the visit here');

    const later = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit, editable: true, selected: 'c' },
    });
    expect(later.text()).toContain('Split the visit here');

    const shared = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit, selected: 'c' },
    });
    expect(shared.text()).not.toContain('Split the visit here');
  });

  it('offers to confirm a sure species quietly, then says who confirmed it and offers to undo it', async () => {
    const timeline = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit, editable: true },
    });
    // The two sure species, not the one to review.
    expect(timeline.findAll('button[data-confirm]')).toHaveLength(2);
    await timeline.find('button[data-confirm]').trigger('click');
    expect(timeline.emitted('confirm')?.[0]?.[0]).toMatchObject({ id: 1 });

    const confirmed = {
      ...visit,
      species: [species(1, 'Great tit', { birds: 2, detections: 2, reviewed: true }), ...visit.species.slice(1)],
      detections: visit.detections.map(item =>
        item.speciesId === 1
          ? { ...item, reviewed: true, reviewedAt: '2026-12-08T11:00:00.000Z', reviewedBy: 'robin' }
          : item,
      ),
    };
    const after = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit: confirmed, editable: true },
    });
    expect(after.findAll('button[data-confirm]')).toHaveLength(1);
    expect(after.findAll('button[data-confirmed]')).toHaveLength(1);

    // Through a shared link, nothing to confirm.
    const shared = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit },
    });
    expect(shared.find('button[data-confirm]').exists()).toBe(false);
  });

  const mine = {
    ...visit,
    species: [
      species(1, 'Great tit', { scientificName: 'Parus major', reviewed: true, coverId: 'a' }),
      species(2, 'Blue tit', { scientificName: 'Cyanistes caeruleus', coverId: 'c' }),
    ],
  };
  const observation = {
    observationId: 42,
    detectionId: 'a',
    speciesId: 1,
    name: 'Great tit',
    taxonRank: 'species' as TaxonRank,
    taxonName: null as string | null,
    url: 'https://example.org/42',
    sentAt: '2026-12-08T12:00:00.000Z',
    projects: [{ id: 1, title: 'Bird Feeders' }],
  };
  const said = (login: string, name: string, scientificName: string, speciesId: number | null = null) => ({
    login,
    at: '2026-12-09T12:00:00.000Z',
    name,
    scientificName,
    speciesId,
    disagrees: false,
  });

  it('offers to send a confirmed bird only to who may, and shows a sent one to everyone', async () => {
    const admin = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit: mine, editable: true, publishable: true },
    });
    // The blue tit is not confirmed: it can still be sent under its genus.
    expect(admin.findAll('button[data-publish]')).toHaveLength(2);
    await admin.find('button[data-publish]').trigger('click');
    expect(admin.emitted('publish')?.[0]?.[0]).toMatchObject({ id: 1 });

    const other = await mountSuspended(VisitTimeline, { global: STUBS, props: { visit: mine, editable: true } });
    expect(other.find('button[data-publish]').exists()).toBe(false);

    const observer = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit: mine, observations: [observation] },
    });
    await observer.find('button[data-published]').trigger('click');
    // iNaturalist has not answered: what was sent is there all the same, and only to look at.
    expect(observer.text()).toContain('Bird Feeders');
    expect(observer.find('a[href="https://example.org/42"]').exists()).toBe(true);
    expect(observer.find('button[data-remove]').exists()).toBe(false);
  });

  it('says what the community sees, and gives its species to the bird when asked', async () => {
    const adopt = vi.fn(async () => {});
    const community = {
      observationId: 42,
      taxonRank: 'species' as TaxonRank,
      grade: 'needs_id' as const,
      faves: 1,
      comments: 2,
      identifications: [said('ana', 'Coal tit', 'Periparus ater', 9)],
    };
    const timeline = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit: mine, editable: true, observations: [observation], community: [community], adopt },
    });
    await timeline.find('button[data-published]').trigger('click');
    expect(timeline.find('[data-verdict]').text()).toBe('Rather: Coal tit?');
    await timeline.find('button[data-adopt]').trigger('click');
    expect(adopt).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), 9);

    await timeline.setProps({
      community: [{ ...community, grade: 'research', identifications: [said('ana', 'Great tit', 'Parus major', 1)] }],
    });
    expect(timeline.find('[data-verdict]').text()).toBe('Research Grade');
    expect(timeline.find('button[data-adopt]').exists()).toBe(false);
  });

  it('says when iNaturalist holds another species than here, and tells it when asked', async () => {
    const reidentify = vi.fn(async () => {});
    const observations = [{ ...observation, speciesId: 2, name: 'Blue tit' }];
    const visitOfOne = { ...mine, species: mine.species.slice(0, 1) };
    const timeline = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit: visitOfOne, editable: true, observations, reidentify },
    });
    await timeline.find('button[data-published]').trigger('click');
    expect(timeline.find('[data-told-otherwise]').text()).toContain('On iNaturalist: Blue tit');
    await timeline.find('button[data-reidentify]').trigger('click');
    expect(reidentify).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));

    const other = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit: visitOfOne, editable: true, observations },
    });
    await other.find('button[data-published]').trigger('click');
    expect(other.find('[data-told-otherwise]').exists()).toBe(true);
    expect(other.find('button[data-reidentify]').exists()).toBe(false);
  });

  it('confirms a bird sent under its genus as the community answers, then only offers to tell the species', async () => {
    const adopt = vi.fn(async () => {});
    const reidentify = vi.fn(async () => {});
    const [great] = mine.species;
    const unsure = { ...mine, species: [{ ...great!, reviewed: false, sure: false, toReview: true }] };
    const observations = [{ ...observation, taxonRank: 'genus' as const, taxonName: 'Parus' }];
    const community = {
      observationId: 42,
      taxonRank: 'genus' as const,
      grade: 'needs_id' as const,
      faves: 0,
      comments: 0,
      identifications: [] as ReturnType<typeof said>[],
    };
    const timeline = await mountSuspended(VisitTimeline, {
      global: STUBS,
      props: { visit: unsure, editable: true, observations, community: [community], adopt, reidentify },
    });
    await timeline.find('button[data-published]').trigger('click');
    expect(timeline.find('[data-sent-under]').text()).toBe('Sent as genus Parus');
    expect(timeline.find('[data-verdict]').text()).toBe('Needs ID');
    expect(timeline.text()).toContain('No opinion');
    expect(timeline.find('button[data-adopt]').exists()).toBe(false);
    expect(timeline.find('button[data-reidentify]').exists()).toBe(false);

    const answered = [said('ana', 'Great tit', 'Parus major', 1), said('leo', 'Great tit', 'Parus major', 1)];
    await timeline.setProps({ community: [{ ...community, identifications: answered }] });
    expect(timeline.find('[data-answer]').exists()).toBe(true);
    expect(timeline.find('[data-verdict]').text()).toBe('Great tit');
    expect(timeline.text()).toContain('2 opinions');
    expect(timeline.find('button[data-adopt]').text()).toBe('Confirm Great tit');
    await timeline.find('button[data-adopt]').trigger('click');
    expect(adopt).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), 1);

    await timeline.setProps({ visit: { ...mine, species: [great!] } });
    expect(timeline.find('[data-answer]').exists()).toBe(false);
    expect(timeline.find('button[data-adopt]').exists()).toBe(false);
    expect(timeline.find('button[data-reidentify]').exists()).toBe(true);
  });
});
