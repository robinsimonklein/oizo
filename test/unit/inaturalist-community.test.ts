import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { communityOpinion, type TaxonRank } from '../../shared/utils/inaturalist';
import { inaturalistCommunity } from '../../server/utils/inaturalist-community';
import { seedSpecies } from '../../server/utils/species';
import { emptyDatabase } from '../helpers';

const identification = (login: string, name: string, extra = {}) => ({
  id: 1,
  created_at: '2026-12-09T12:00:00+01:00',
  current: true,
  own_observation: false,
  disagreement: false,
  user: { login },
  taxon: { name, rank_level: 10, preferred_common_name: 'A bird' },
  ...extra,
});
const answer = (...identifications: ReturnType<typeof identification>[]) => ({
  results: [
    {
      id: 42,
      user: { login: 'me' },
      quality_grade: 'needs_id',
      comments_count: 2,
      faves_count: 1,
      comments: [],
      identifications,
    },
  ],
});
const answerWith = (body: unknown, status = 200) => {
  const fetching = vi.fn(async (_url: string) => Response.json(body, { status }));
  vi.stubGlobal('fetch', fetching);
  return fetching;
};
// Told as another species each time, so that nothing kept from a previous answer comes back.
let told = 0;
const anew = (taxonRank: TaxonRank = 'species') => [{ observationId: 42, speciesId: ++told, taxonRank }];
const opinionOf = async (scientificName: string, taxonRank?: TaxonRank) =>
  communityOpinion((await inaturalistCommunity(anew(taxonRank), 'fr'))[0]!, scientificName);

beforeEach(() => {
  emptyDatabase();
  seedSpecies();
});
afterEach(() => vi.unstubAllGlobals());

describe('what the community of iNaturalist says', () => {
  it('counts what others say now, under the names used here, and asks once', async () => {
    const fetching = answerWith(
      answer(
        identification('me', 'Parus major', { own_observation: true }),
        identification('ana', 'Periparus ater', { current: false }),
        identification('ana', 'Parus major'),
        identification('leo', 'Parus major newtoni', {
          taxon: { name: 'Parus major newtoni', rank_level: 5, preferred_common_name: null },
        }),
        identification('zoe', 'Unknownia avis'),
      ),
    );
    const sent = anew();
    const [community] = await inaturalistCommunity(sent, 'fr');
    expect(community).toMatchObject({ grade: 'needs_id', faves: 1, comments: 2 });
    expect(community!.identifications.map(({ login, name, speciesId }) => [login, name, speciesId !== null])).toEqual([
      ['ana', 'Mésange charbonnière', true],
      ['leo', 'Mésange charbonnière', true],
      ['zoe', 'A bird', false],
    ]);
    await inaturalistCommunity(sent, 'fr');
    expect(fetching).toHaveBeenCalledTimes(1);
    // Corrected there since.
    await inaturalistCommunity(anew(), 'fr');
    expect(fetching).toHaveBeenCalledTimes(2);
  });

  it('is disputed by one voice when no one confirmed, not by a lone one among confirmations', async () => {
    answerWith(answer(identification('ana', 'Periparus ater')));
    const alone = await opinionOf('Parus major');
    expect(alone).toMatchObject({ disputed: true, suggested: { name: 'Mésange noire' } });
    // Corrected here since: the same voice now agrees.
    expect(await opinionOf('Periparus ater')).toMatchObject({ disputed: false, suggested: null });

    answerWith(
      answer(
        identification('ana', 'Parus major'),
        identification('leo', 'Parus major'),
        identification('zoe', 'Periparus ater'),
      ),
    );
    const outvoted = await opinionOf('Parus major');
    expect(outvoted).toMatchObject({ disputed: false, suggested: null });
    expect(outvoted.opposing.map(item => item.login)).toEqual(['zoe']);
  });

  it('takes a genus as no opinion, unless its author disagrees', async () => {
    const genus = { taxon: { name: 'Parus', rank_level: 20, preferred_common_name: null } };
    answerWith(answer(identification('ana', 'Parus', genus)));
    expect(await opinionOf('Parus major')).toMatchObject({ agreeing: [], opposing: [], disputed: false });

    answerWith(answer(identification('ana', 'Parus', { ...genus, disagreement: true })));
    expect(await opinionOf('Parus major')).toMatchObject({ disputed: true, suggested: null });
  });

  it('answers one sent under its genus with the species most of them name, never disputing it', async () => {
    const genus = { taxon: { name: 'Parus', rank_level: 20, preferred_common_name: null } };
    answerWith(answer(identification('ana', 'Parus', genus)));
    expect(await opinionOf('Parus major', 'genus')).toMatchObject({ disputed: false, answer: null });

    answerWith(
      answer(
        identification('zoe', 'Periparus ater'),
        identification('ana', 'Poecile palustris'),
        identification('leo', 'Poecile palustris'),
      ),
    );
    expect(await opinionOf('Poecile montanus', 'genus')).toMatchObject({
      disputed: false,
      opposing: [],
      suggested: null,
      answer: { name: 'Mésange nonnette', votes: 2 },
    });
  });

  it('asks again when one is missing from the answer', async () => {
    const fetching = answerWith(answer());
    const sent = [...anew(), { observationId: 43, speciesId: 1, taxonRank: 'species' as const }];
    expect(await inaturalistCommunity(sent, 'fr')).toHaveLength(1);
    expect(await inaturalistCommunity(sent, 'fr')).toHaveLength(1);
    expect(fetching).toHaveBeenCalledTimes(2);
  });

  it('says nothing when iNaturalist does not answer, and asks again', async () => {
    const sent = anew();
    answerWith({}, 503);
    expect(await inaturalistCommunity(sent, 'fr')).toEqual([]);
    answerWith(answer());
    expect(await inaturalistCommunity(sent, 'fr')).toHaveLength(1);
  });
});
