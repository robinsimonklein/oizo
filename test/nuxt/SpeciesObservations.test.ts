import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime';
import { flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import SpeciesObservations from '../../app/components/SpeciesObservations.vue';
import type { InaturalistCommunity } from '../../shared/utils/inaturalist';

const said = (observationId: number, grade: InaturalistCommunity['grade'], ...species: string[]) => ({
  observationId,
  taxonRank: 'species' as const,
  grade,
  faves: 0,
  comments: 0,
  identifications: species.map(scientificName => ({ login: 'ana', scientificName, disagrees: false })),
});

// A species of its own for each case: `useFetch` keeps the answers by address.
let speciesId = 0;
const line = async (observations: number[], answer: unknown[] | null) => {
  speciesId++;
  const asked = vi.fn(() => {
    if (!answer) throw new Error('away');
    return answer;
  });
  registerEndpoint(`/api/species/${speciesId}/community`, asked);
  const wrapper = await mountSuspended(SpeciesObservations, {
    props: { speciesId, scientificName: 'Parus major', observations },
  });
  await vi.waitFor(() => expect(asked).toHaveBeenCalled());
  await new Promise(resolve => setTimeout(resolve, 20));
  await flushPromises();
  const verdict = wrapper.find('[data-verdict]');
  return {
    href: wrapper.find('a').attributes('href'),
    text: wrapper.find('a').text(),
    verdict: verdict.exists() ? verdict.text() : null,
  };
};

describe("a species' observations on iNaturalist", () => {
  it('leads to the only one, with its grade', async () => {
    const { href, text, verdict } = await line([7], [said(7, 'research', 'Parus major')]);
    expect(href).toBe('https://www.inaturalist.org/observations/7');
    expect(text).toContain('1 observation on iNaturalist');
    expect(verdict).toBe('Research Grade');
    expect((await line([7], [said(7, 'needs_id')])).verdict).toBe('Needs ID');
  });

  it('counts those at Research Grade, and leads to all', async () => {
    const some = await line([7, 8], [said(7, 'research', 'Parus major'), said(8, 'needs_id')]);
    expect(some.href).toBe('https://www.inaturalist.org/observations?id=7%2C8&verifiable=any&place_id=any');
    expect(some.text).toContain('2 observations on iNaturalist');
    expect(some.verdict).toBe('1 at Research Grade');
    const all = await line([7, 8], [said(7, 'research', 'Parus major'), said(8, 'research', 'Parus major')]);
    expect(all.verdict).toBe('All Research Grade');
  });

  it('says a disagreement before anything else', async () => {
    const answer = [said(7, 'research', 'Parus major'), said(8, 'needs_id', 'Periparus ater')];
    expect((await line([7, 8], answer)).verdict).toBe('Disagreements on 1 observation');
  });

  it('keeps the count when iNaturalist does not answer', async () => {
    expect(await line([7, 8], [])).toMatchObject({ verdict: null });
    expect((await line([7, 8], null)).text).toContain('2 observations on iNaturalist');
  });
});
