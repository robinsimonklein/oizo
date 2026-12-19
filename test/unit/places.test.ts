import { afterEach, describe, expect, it, vi } from 'vitest';
import { placesOf, searchPlaces } from '../../server/utils/places';
import { areaCoordinate, parsePosition, placedSites, roundCoordinate } from '../../shared/utils/site';

// Shaped like Photon's answers (https://photon.komoot.io/api/?q=Paris).
const feature = (properties: Record<string, unknown>, coordinates: [number, number]) => ({
  type: 'Feature',
  properties: { osm_key: 'place', ...properties },
  geometry: { type: 'Point', coordinates },
});
const PARIS = feature(
  {
    name: 'Paris',
    state: 'Île-de-France',
    country: 'France',
    type: 'city',
    extent: [2.224122, 48.902156, 2.4697602, 48.8155755],
  },
  [2.3483915, 48.8534951],
);
const PARIS_DISTRICT = feature(
  { name: 'Paris', city: 'Paris', state: 'Île-de-France', country: 'France', type: 'district' },
  [2.320041, 48.8588897],
);
const ADDRESS = feature(
  { street: 'Rue de Rivoli', housenumber: '10', city: 'Paris', postcode: '75004', country: 'France' },
  [2.3561, 48.8556],
);

describe('place search', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('names each place with what it is in, and frames towns', () => {
    const [town, address] = placesOf({ type: 'FeatureCollection', features: [PARIS, ADDRESS] });
    expect(town).toEqual({
      label: 'Paris',
      detail: 'Île-de-France, France',
      latitude: 48.8534951,
      longitude: 2.3483915,
      // West, south, east, north.
      bounds: [2.224122, 48.8155755, 2.4697602, 48.902156],
    });
    expect(address).toMatchObject({ label: 'Rue de Rivoli 10', detail: 'Paris, France', bounds: null });
  });

  it('keeps one of the places Photon gives twice', () => {
    expect(placesOf({ features: [PARIS, PARIS_DISTRICT] })).toHaveLength(1);
  });

  it('refuses an answer of another shape', () => {
    expect(() => placesOf({ features: [{ geometry: { coordinates: 'here' } }] })).toThrow();
  });

  it('asks in the language of the interface when Photon has it', async () => {
    const fetch = vi.fn(async () => Response.json({ features: [PARIS] }));
    vi.stubGlobal('fetch', fetch);

    expect(await searchPlaces('Paris', 'fr')).toHaveLength(1);
    await searchPlaces('Paris', 'es');
    const [french, spanish] = fetch.mock.calls.map(call => new URL(String((call as unknown[])[0])));
    expect(french!.searchParams.get('q')).toBe('Paris');
    expect(french!.searchParams.get('lang')).toBe('fr');
    expect(spanish!.searchParams.get('lang')).toBe('default');
  });

  it('fails when Photon does not answer', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    await expect(searchPlaces('Paris', 'en')).rejects.toThrow('503');
  });
});

describe('site position', () => {
  it('keeps about 1 m of precision', () => {
    expect(roundCoordinate(48.8566123)).toBe(48.85661);
    expect(roundCoordinate(2.3522219)).toBe(2.35222);
    expect(roundCoordinate(-0.0000049)).toBe(-0);
  });

  it('tells outside services the area only, about 100 m', () => {
    expect(areaCoordinate(48.85661)).toBe(48.857);
    expect(areaCoordinate(-0.00049)).toBe(-0);
  });

  it('reads both coordinates of a form, or none', () => {
    expect(parsePosition('48.857', '2.352')).toEqual({ latitude: 48.857, longitude: 2.352 });
    expect(parsePosition('48.857', '')).toBeNull();
    expect(parsePosition('91', '2')).toBeNull();
    expect(parsePosition('48', '-181')).toBeNull();
    expect(parsePosition('abc', '2')).toBeNull();
  });

  it('lists the sites that have a position', () => {
    expect(
      placedSites([
        { name: 'Feeder', latitude: 48.857, longitude: 2.352 },
        { name: 'Nest box', latitude: null, longitude: null },
      ]),
    ).toEqual([{ name: 'Feeder', latitude: 48.857, longitude: 2.352 }]);
  });
});
