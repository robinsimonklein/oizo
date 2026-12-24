import { and, eq, isNull } from 'drizzle-orm';
import type { Locale } from '../../shared/utils/locale';
import type { SoundTrial } from '../../shared/utils/sound';
import { detectionTable, speciesTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { siteHistory, visitSound } from './local-history';
import { getSettings } from './settings';
import { speciesName } from './species';

/**
 * What the sound heard during a visit would change to the species suggested for its birds, without changing anything
 * (the trial before the sound is used to identify): each bird the image hesitated on, as the identification judges it
 * (its best species between the minimum and the sure confidence, other candidates), is ranked by the site's history
 * alone, as today, then with the sound. Null for a visit not listened to, or without hesitant birds.
 */
export const soundTrial = (
  visit: { id: number; siteId: number; soundModel: string | null },
  locale: Locale,
): SoundTrial | null => {
  if (visit.soundModel === null) return null;
  const { minSpeciesScore, sureSpeciesScore } = getSettings();
  const db = useDrizzle();
  const hesitant = db
    .select({ alternatives: detectionTable.alternatives })
    .from(detectionTable)
    .where(and(eq(detectionTable.visitId, visit.id), isNull(detectionTable.dismissedAt)))
    .all()
    .flatMap(({ alternatives }) => {
      const best = alternatives?.[0]?.score ?? 0;
      return alternatives && alternatives.length > 1 && best >= minSpeciesScore && best < sureSpeciesScore
        ? [alternatives]
        : [];
    });
  if (!hesitant.length) return null;

  const history = siteHistory(visit.siteId);
  const withSound = visitSound(visit.siteId, new Set([visit.id]));
  const changes = new Map<string, { from: number; to: number; birds: number }>();
  for (const alternatives of hesitant) {
    const candidates = withSound(visit.id, alternatives);
    const from = history.rank(candidates)[0]!.speciesId;
    const to = history.sound.rank(candidates)[0]!.speciesId;
    if (from === to) continue;
    const change = changes.get(`${from}:${to}`) ?? { from, to, birds: 0 };
    change.birds++;
    changes.set(`${from}:${to}`, change);
  }

  const named = (speciesId: number) => {
    const row = db.select().from(speciesTable).where(eq(speciesTable.id, speciesId)).get()!;
    return { speciesId, name: speciesName(row, locale) };
  };
  const { weight, heard, before, after } = history.sound;
  return {
    weight,
    heard,
    before,
    after,
    hesitant: hesitant.length,
    changes: [...changes.values()]
      .sort((a, b) => b.birds - a.birds)
      .map(({ from, to, birds }) => ({ from: named(from), to: named(to), birds })),
  };
};
