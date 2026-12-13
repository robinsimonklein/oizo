import { z } from 'zod';
import type { Locale } from '../../shared/utils/locale';
import type { Place } from '../../shared/utils/site';

// Photon (Komoot): search of OpenStreetMap places, free and keyless, which allows a search while typing
// (https://photon.komoot.io). Nominatim forbids it.
const SEARCH_URL = 'https://photon.komoot.io/api/';
const USER_AGENT = 'oizo/1.0 (self-hosted bird feeder application)';
const LIMIT = 6;
// Photon names places in these languages only; in the others, it gives their local name.
const PHOTON_LANGUAGES: readonly Locale[] = ['en', 'fr', 'de'];

const featureSchema = z.object({
  geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
  properties: z.object({
    name: z.string().optional(),
    street: z.string().optional(),
    housenumber: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    country: z.string().optional(),
    // West, north, east, south.
    extent: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  }),
});
const answerSchema = z.object({ features: z.array(featureSchema) });

/** Places of an answer of Photon, without the duplicates it gives (a town and its district of the same name). */
export const placesOf = (answer: unknown): Place[] => {
  const places = new Map<string, Place>();
  for (const { geometry, properties } of answerSchema.parse(answer).features) {
    const label =
      (properties.name ?? [properties.street, properties.housenumber].filter(Boolean).join(' ')) || properties.city;
    if (!label) continue;
    const detail = [...new Set([properties.city, properties.state, properties.country])]
      .filter(part => part && part !== label)
      .join(', ');
    const [longitude, latitude] = geometry.coordinates;
    const extent = properties.extent;
    const key = `${label}|${detail}`;
    if (places.has(key)) continue;
    places.set(key, {
      label,
      detail,
      latitude,
      longitude,
      bounds: extent ? [extent[0], extent[3], extent[2], extent[1]] : null,
    });
  }
  return [...places.values()];
};

/** Places whose name or address matches a search, named in the language of the interface when Photon knows it. */
export const searchPlaces = async (query: string, locale: Locale): Promise<Place[]> => {
  const url = new URL(SEARCH_URL);
  url.search = new URLSearchParams({
    q: query,
    limit: String(LIMIT),
    lang: PHOTON_LANGUAGES.includes(locale) ? locale : 'default',
  }).toString();

  const response = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Photon answered ${response.status}`);
  return placesOf(await response.json());
};
