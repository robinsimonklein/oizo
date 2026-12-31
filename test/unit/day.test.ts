import { describe, expect, it } from 'vitest';
import {
  absenceOf,
  dayHighlight,
  daysBefore,
  dayThread,
  firstVisitOutlook,
  isEvening,
  shownDay,
  speciesOfVisits,
  standoutOf,
  twilightAt,
  usualFirstVisit,
  visitsBetween,
  type Standout,
  type StandoutKind,
} from '../../shared/utils/day';

// Uplengen: on 9 December 2026, sun from 8:35 to 16:10 (Paris time), light from about 7:50 to 16:55.
const POSITION = { latitude: 53.3053, longitude: 7.7365 };
const on = (time: string, day = '2026-12-09') => new Date(`${day}T${time}:00`);

const SPECIES = { tit: 1, robin: 2, nuthatch: 3 } as const;
type Name = keyof typeof SPECIES;
let nextId = 1;
/** A visit from a time to another (null: in progress), with an image. */
const visit = (from: string, to: string | null, names: Name[], extra: { siteId?: number; birds?: number } = {}) => ({
  id: nextId++,
  siteId: 1,
  startedAt: on(from).toISOString(),
  endedAt: to && on(to).toISOString(),
  birds: 1,
  coverId: 'visit',
  species: names.map(name => ({
    id: SPECIES[name],
    name,
    scientificName: null,
    birds: 1,
    detections: 1,
    score: 0.9,
    sure: true,
    reviewed: false,
    toReview: false,
    coverId: name,
    coverBox: null,
  })),
  ...extra,
});
const thread = (visits: ReturnType<typeof visit>[], now = on('12:00'), sunrise: Date | null = null) =>
  dayThread(visits, sunrise, now, []).map(entry =>
    entry.kind === 'sunrise' ? 'sunrise' : entry.visits.map(({ id }) => visits.findIndex(item => item.id === id)),
  );

describe('the day shown', () => {
  it('goes from midnight to midnight, with the sun of that day', () => {
    const day = shownDay(on('12:00'), POSITION);
    expect([day.from, day.to, day.over]).toEqual([on('00:00'), on('00:00', '2026-12-10'), false]);
    expect([day.sunrise!.getHours(), day.sunset!.getHours()]).toEqual([8, 16]);
  });

  it('stays the day before until dawn, unless a bird of the night came', () => {
    const day = shownDay(on('06:00'), POSITION);
    expect([day.from, day.to, day.over]).toEqual([on('00:00', '2026-12-08'), on('00:00'), true]);
    expect(day.sunrise!.getDate()).toBe(8);
    expect(shownDay(on('08:10'), POSITION).over).toBe(false);
    expect(shownDay(on('06:00'), POSITION, true)).toMatchObject({ from: on('00:00'), over: false });
  });

  it('is today at any hour without a position', () => {
    expect(shownDay(on('03:00'))).toMatchObject({ from: on('00:00'), over: false, sunrise: null });
  });

  it('counts days on the calendar, whatever the length of one', () => {
    // Clocks go back on 25 October 2026.
    expect(daysBefore(on('12:00', '2026-10-26'))).toEqual(on('00:00', '2026-10-25'));
    expect(daysBefore(on('12:00', '2026-10-26'), 2)).toEqual(on('00:00', '2026-10-24'));
  });

  it('knows dawn, dusk and the evening', () => {
    const at = (time: string) => twilightAt(on(time), POSITION);
    expect(['07:30', '08:10', '08:55', '12:00', '15:55', '16:30', '18:00'].map(at)).toEqual([
      null,
      'dawn',
      'dawn',
      null,
      'dusk',
      'dusk',
      null,
    ]);
    const evening = (time: string, position?: typeof POSITION) => isEvening(on(time), shownDay(on(time), position));
    expect([evening('15:00', POSITION), evening('16:00', POSITION), evening('23:00', POSITION)]).toEqual([
      false,
      true,
      true,
    ]);
    // The day before, still shown: neither its evening nor today's.
    expect(evening('05:00', POSITION)).toBe(false);
    expect([evening('17:00'), evening('18:00')]).toEqual([false, true]);
  });

  it('keeps the visits that began in it', () => {
    const visits = [visit('09:00', '09:10', ['tit']), visit('11:00', '11:10', ['tit'])];
    expect(visitsBetween(visits, on('09:00'), on('11:00'))).toEqual([visits[0]]);
  });
});

describe('the highlight', () => {
  type TestVisit = ReturnType<typeof visit>;
  const standout = (of: TestVisit, name: Name, kind: StandoutKind, previousAt: string | null = null): Standout => ({
    visitId: of.id,
    speciesId: SPECIES[name],
    kind,
    previousAt,
  });
  const kindOf = (item: TestVisit, standouts: Standout[] = []) => dayHighlight([item], standouts)?.reason.kind;

  it('leaves out a visit in progress, or without an image', () => {
    const live = visit('10:00', null, ['tit', 'robin']);
    const blind = { ...visit('09:00', '09:30', []), coverId: null };
    expect(dayHighlight([live, blind], [])).toBeNull();
  });

  it('takes the strongest reason: new, back, rare, several species, the longest', () => {
    const longest = visit('08:00', '08:50', ['tit']);
    const several = visit('09:00', '09:20', ['tit', 'robin'], { birds: 1 });
    const together = visit('09:30', '09:40', ['tit', 'robin'], { birds: 2 });
    const rare = visit('10:00', '10:03', ['robin']);
    const back = visit('11:00', '11:02', ['tit']);
    const fresh = visit('12:00', '12:01', ['tit', 'nuthatch']);
    const standouts = [
      standout(rare, 'robin', 'rare'),
      standout(back, 'tit', 'back', '2026-10-01T09:00:00.000Z'),
      standout(fresh, 'tit', 'rare'),
      standout(fresh, 'nuthatch', 'new'),
    ];
    const best = [];
    for (const left = [longest, several, together, rare, back, fresh]; left.length;) {
      const { visit: found, reason } = dayHighlight(left, standouts)!;
      best.push(reason.kind);
      left.splice(left.indexOf(found), 1);
    }
    expect(best).toEqual(['new', 'back', 'rare', 'together', 'several', 'longest']);
    expect(dayHighlight([fresh], standouts)!.reason).toEqual({
      kind: 'new',
      species: 'nuthatch',
      coverId: 'nuthatch',
      previousAt: null,
    });
  });

  it('prefers the longest visit for the same reason', () => {
    const [short, long] = [visit('09:00', '09:02', ['tit']), visit('10:00', '10:20', ['robin'])];
    expect(dayHighlight([short, long], [])!.visit).toBe(long);
    const standouts = [standout(short, 'tit', 'new'), standout(long, 'robin', 'new')];
    expect(dayHighlight([short, long], standouts)!.visit).toBe(long);
  });

  it('never announces a doubtful species', () => {
    const unsure = visit('09:00', '09:10', ['tit']);
    const toReview = visit('10:00', '10:10', ['tit']);
    unsure.species[0]!.sure = false;
    toReview.species[0]!.toReview = true;
    for (const item of [unsure, toReview]) expect(kindOf(item, [standout(item, 'tit', 'new')])).toBe('longest');
  });

  it('needs three visits, unless a species stands out', () => {
    const visits = [visit('09:00', '09:10', ['tit']), visit('10:00', '10:10', ['robin'])];
    const highlights = (standouts: Standout[]) =>
      dayThread(visits, null, on('12:00'), standouts).map(entry => entry.kind === 'visits' && entry.highlight?.kind);
    expect(highlights([])).toEqual([undefined, undefined]);
    expect(highlights([standout(visits[0]!, 'tit', 'rare')])).toEqual([undefined, 'rare']);
  });
});

describe('a species that stands out', () => {
  const first = on('09:00', '2026-01-01');
  const now = on('09:00', '2026-06-22');

  it('is new, back from three weeks on, or rare', () => {
    expect(standoutOf(now, null, first, true)).toBe('new');
    expect(standoutOf(now, on('09:00', '2026-06-01'), first, true)).toBe('back');
    expect(standoutOf(now, on('09:01', '2026-06-01'), first, true)).toBe('rare');
    expect(standoutOf(now, on('09:01', '2026-06-01'), first, false)).toBeNull();
  });

  it('is not new while the feeder settles', () => {
    expect(standoutOf(on('09:00', '2026-01-07'), null, first, false)).toBeNull();
    expect(standoutOf(on('09:00', '2026-01-08'), null, first, false)).toBe('new');
  });

  it('was away for weeks, then months', () => {
    const away = (days: number) =>
      absenceOf(first.toISOString(), new Date(first.getTime() + days * 86_400_000).toISOString());
    expect([21, 59, 60, 400].map(away)).toEqual([
      { unit: 'weeks', count: 3 },
      { unit: 'weeks', count: 8 },
      { unit: 'months', count: 2 },
      { unit: 'months', count: 13 },
    ]);
  });
});

describe('the thread', () => {
  it('goes from the newest to the oldest, a visit in progress first', () => {
    const visits = [
      visit('09:00', '09:05', ['tit']),
      visit('10:00', null, ['tit']),
      visit('11:00', '11:05', ['robin']),
    ];
    expect(thread(visits)).toEqual([[1], [2], [0]]);
    expect(dayThread(visits, null, on('12:00'), [])[0]).toMatchObject({ live: true, highlight: null });
  });

  it('tells close passages of the same single species together', () => {
    const visits = [
      visit('09:00', '09:05', ['tit']),
      visit('09:30', '09:32', ['tit']),
      visit('09:50', '09:51', ['tit']),
      // Too long after.
      visit('10:40', '10:41', ['tit']),
      // Another species, several, or none known.
      visit('10:50', '10:51', ['robin']),
      visit('10:55', '10:56', ['robin', 'tit']),
      visit('11:00', '11:01', []),
      visit('11:05', '11:06', []),
    ];
    expect(thread(visits)).toEqual([[7], [6], [5], [4], [3], [2, 1, 0]]);
  });

  it('does not mix two sites, nor hide the highlight in a group', () => {
    const sites = [visit('09:00', '09:05', ['tit']), visit('09:10', '09:15', ['tit'], { siteId: 2 })];
    expect(thread(sites)).toEqual([[1], [0]]);
    const visits = [
      visit('09:00', '09:02', ['tit']),
      visit('09:10', '09:20', ['tit']),
      visit('09:30', '09:32', ['tit']),
    ];
    expect(thread(visits)).toEqual([[2], [1], [0]]);
    expect(dayThread(visits, null, on('12:00'), [])[1]).toMatchObject({ highlight: { kind: 'longest' } });
  });

  it('has no highlight with only two visits', () => {
    const visits = [visit('09:00', '09:05', ['tit']), visit('11:00', '11:05', ['robin'])];
    expect(dayThread(visits, null, on('12:00'), []).some(entry => entry.kind === 'visits' && entry.highlight)).toBe(
      false,
    );
  });

  it('places the sunrise at its time, once it is past', () => {
    const visits = [visit('08:20', '08:22', ['robin']), visit('09:00', '09:05', ['tit'])];
    expect(thread(visits, on('12:00'), on('08:35'))).toEqual([[1], 'sunrise', [0]]);
    expect(thread(visits.slice(1), on('12:00'), on('08:35'))).toEqual([[0], 'sunrise']);
    expect(thread(visits.slice(0, 1), on('08:30'), on('08:35'))).toEqual([[0]]);
  });
});

it('sums up the species of some visits, each with its best image', () => {
  const better = visit('10:00', '10:05', ['tit']);
  better.species[0] = { ...better.species[0]!, score: 0.95, coverId: 'better' };
  const visits = [visit('09:00', '09:05', ['tit', 'robin']), better];
  expect(speciesOfVisits(visits)).toEqual([
    { id: 1, name: 'tit', coverId: 'better', visits: 2 },
    { id: 2, name: 'robin', coverId: 'robin', visits: 1 },
  ]);
});

describe('the first visit of a day', () => {
  const firsts = (times: string[]) =>
    times.flatMap((time, index) => {
      const day = `2026-12-0${index + 1}`;
      return [time, '14:00'].map(at => ({ startedAt: on(at, day).toISOString() }));
    });

  it('usually comes at the median of the last days, rounded to ten minutes', () => {
    expect(usualFirstVisit(firsts(['08:40', '08:52', '08:47', '11:00', '08:30']), on('07:00'))).toBe(8 * 60 + 50);
    expect(usualFirstVisit(firsts(['08:40', '08:50', '09:00', '09:10', '08:00', '10:00']), on('07:00'))).toBe(535 + 5);
  });

  it('says nothing from too few days, nor from today or long ago', () => {
    expect(usualFirstVisit(firsts(['08:40', '08:50', '08:45', '08:30']), on('07:00'))).toBeNull();
    const today = { startedAt: on('08:00').toISOString() };
    const old = { startedAt: on('08:00', '2026-11-20').toISOString() };
    expect(usualFirstVisit([...firsts(['08:40', '08:50', '08:45', '08:30']), today, old], on('09:00'))).toBeNull();
  });

  it('is expected until ten minutes past its time, then late', () => {
    expect(firstVisitOutlook(530, on('08:00'))).toBe('expected');
    expect(firstVisitOutlook(530, on('09:00'))).toBe('expected');
    expect(firstVisitOutlook(530, on('09:01'))).toBe('late');
    expect(firstVisitOutlook(null, on('08:00'))).toBe('unknown');
  });
});
