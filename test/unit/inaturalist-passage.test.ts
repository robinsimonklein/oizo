import { expect, it, vi } from 'vitest';
import { MAX_SOUND_SECONDS, MIN_SOUND_SECONDS } from '../../shared/utils/inaturalist';

// Auto-imported in the application.
vi.stubGlobal('MAX_SOUND_SECONDS', MAX_SOUND_SECONDS);
vi.stubGlobal('MIN_SOUND_SECONDS', MIN_SOUND_SECONDS);
const { movePassage } = await import('../../app/utils/inaturalist');

it('moves an end of a passage, within the sound', () => {
  expect(movePassage({ start: 2, end: 8 }, 'start', 4.04, 12)).toEqual({ start: 4, end: 8 });
  expect(movePassage({ start: 2, end: 8 }, 'end', 50, 12.07)).toEqual({ start: 2, end: 12 });
  expect(movePassage({ start: 2, end: 8 }, 'start', -3, 12)).toEqual({ start: 0, end: 8 });
});

it('takes the other end along when they meet, or are too far apart', () => {
  expect(movePassage({ start: 2, end: 8 }, 'start', 9, 12)).toEqual({ start: 9, end: 10 });
  expect(movePassage({ start: 2, end: 8 }, 'end', 1.5, 12)).toEqual({ start: 0.5, end: 1.5 });
  expect(movePassage({ start: 0, end: 30 }, 'end', 45, 90)).toEqual({ start: 15, end: 45 });
  expect(movePassage({ start: 20, end: 50 }, 'start', 10, 90)).toEqual({ start: 10, end: 40 });
});

it('moves the whole passage without changing its length', () => {
  expect(movePassage({ start: 2, end: 8 }, 'whole', 5, 12)).toEqual({ start: 5, end: 11 });
  expect(movePassage({ start: 2, end: 8 }, 'whole', 11, 12)).toEqual({ start: 6, end: 12 });
});
