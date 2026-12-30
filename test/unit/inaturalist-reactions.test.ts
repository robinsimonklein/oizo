import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cameraTable,
  detectionTable,
  inaturalistObservationTable,
  notificationTable,
  pushSubscriptionTable,
  sessionTable,
  siteTable,
  speciesTable,
  userTable,
  visitSpeciesTable,
  visitTable,
} from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { commentText, watchInaturalistReactions } from '../../server/utils/inaturalist-reactions';
import { writeIntegration } from '../../server/utils/integrations/store';
import { saveSettings } from '../../server/utils/settings';
import { seedSpecies } from '../../server/utils/species';
import { emptyDatabase } from '../helpers';

const db = () => useDrizzle();
const NOW = new Date('2026-12-30T12:00:00Z');
const idOf = (scientificName: string) =>
  db().select().from(speciesTable).where(eq(speciesTable.scientificName, scientificName)).get()!.id;

let ids = 0;
let visitId: number;
const said = (login: string, minute: number, extra = {}) => ({
  id: ++ids,
  created_at: `2026-12-30T10:${String(minute).padStart(2, '0')}:00+00:00`,
  hidden: false,
  user: { login },
  ...extra,
});
const names = (login: string, name: string, minute: number, extra = {}) =>
  said(login, minute, {
    current: true,
    own_observation: false,
    disagreement: false,
    taxon: { name, rank_level: name.includes(' ') ? 10 : 20, preferred_common_name: null },
    ...extra,
  });

const answer = (identifications: object[], comments: object[] = [], status = 200) => {
  const fetching = vi.fn(async (_url: string) =>
    Response.json(
      {
        results: [
          {
            id: 42,
            user: { login: 'observer' },
            quality_grade: 'needs_id',
            comments_count: comments.length,
            faves_count: 0,
            identifications,
            comments,
          },
        ],
      },
      { status },
    ),
  );
  vi.stubGlobal('fetch', fetching);
  return fetching;
};

const account = (id: string, role: string) => {
  db()
    .insert(userTable)
    .values({
      id,
      name: id,
      email: `${id}@oizo.test`,
      emailVerified: false,
      role,
      locale: 'fr',
      createdAt: NOW,
      updatedAt: NOW,
    })
    .run();
  db()
    .insert(sessionTable)
    .values({ id, userId: id, token: id, expiresAt: new Date('2027-12-30'), createdAt: NOW, updatedAt: NOW })
    .run();
  db()
    .insert(pushSubscriptionTable)
    .values({
      userId: id,
      sessionId: id,
      endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
      p256dh: 'p',
      auth: 'a',
      createdAt: NOW,
    })
    .run();
};

const queued = () =>
  db()
    .select()
    .from(notificationTable)
    .orderBy(notificationTable.id)
    .all()
    .map(({ userId, title, body, url }) => ({ userId, title, body, url }));
const bodies = () => queued().map(row => row.body);
const sentUnder = (values: Partial<typeof inaturalistObservationTable.$inferInsert>) =>
  db().update(inaturalistObservationTable).set(values).run();

beforeEach(() => {
  emptyDatabase();
  seedSpecies();
  const siteId = db()
    .insert(siteTable)
    .values({ name: 'Mangeoire', type: 'feeder', createdAt: NOW })
    .returning()
    .get().id;
  const cameraId = db()
    .insert(cameraTable)
    .values({ siteId, frigateName: 'mangeoire', createdAt: NOW })
    .returning()
    .get().id;
  visitId = db().insert(visitTable).values({ siteId, startedAt: NOW, endedAt: NOW }).returning().get().id;
  const speciesId = idOf('Poecile montanus');
  db()
    .insert(detectionTable)
    .values({ id: 'bird', visitId, cameraId, startedAt: NOW, endedAt: NOW, speciesId, hasSnapshot: true })
    .run();
  db()
    .insert(visitSpeciesTable)
    .values({ visitId, speciesId, birds: 1, detections: 1, score: 0.6, reviewed: false })
    .run();
  db()
    .insert(inaturalistObservationTable)
    .values({ observationId: 42, detectionId: 'bird', speciesId, sentAt: NOW })
    .run();
  account('admin', 'admin');
  account('ornithologist', 'user');
});
afterEach(() => {
  vi.unstubAllGlobals();
  saveSettings({ frigateReadOnly: false });
});

describe('reactions on iNaturalist', () => {
  it('notifies administrators of another species, once, and opens the visit', async () => {
    answer([names('ana', 'Poecile palustris', 1)]);
    expect(await watchInaturalistReactions(NOW)).toBe(1);
    expect(queued()).toEqual([
      {
        userId: 'admin',
        title: 'Mésange boréale',
        body: 'Plutôt Mésange nonnette ? (ana, iNaturalist)',
        url: `/visits/${visitId}`,
      },
    ]);
    // Even once the log of the notifications is emptied.
    db().delete(notificationTable).run();
    expect(await watchInaturalistReactions(NOW)).toBe(0);
    expect(queued()).toEqual([]);
  });

  it('says nothing of confirmations, of a compatible genus, nor of a species already given', async () => {
    answer([
      names('ana', 'Poecile montanus', 1),
      names('leo', 'Poecile', 2),
      names('zoe', 'Poecile palustris', 3, { current: false }),
      names('max', 'Poecile palustris', 4, { hidden: true }),
    ]);
    expect(await watchInaturalistReactions(NOW)).toBe(0);

    const first = names('ana', 'Poecile palustris', 5);
    answer([first]);
    expect(await watchInaturalistReactions(NOW)).toBe(1);
    answer([first, names('leo', 'Poecile palustris', 6)]);
    expect(await watchInaturalistReactions(NOW)).toBe(0);
  });

  it('notifies a genus given to disagree', async () => {
    answer([names('ana', 'Poecile', 1, { disagreement: true })]);
    await watchInaturalistReactions(NOW);
    expect(bodies()).toEqual(['Espèce contestée (ana, iNaturalist)']);
  });

  it('leaves out what the observer and the connected account wrote', async () => {
    writeIntegration<{ login: string }>('inaturalist', { config: { login: 'connected' } });
    answer(
      [names('observer', 'Poecile palustris', 1, { own_observation: true }), names('connected', 'Parus major', 2)],
      [said('observer', 3, { body: 'Thanks' }), said('connected', 4, { body: 'Thanks' })],
    );
    expect(await watchInaturalistReactions(NOW)).toBe(0);
  });

  it('gives the species of a bird sent under its genus, unless a person settled on it', async () => {
    sentUnder({ taxonRank: 'genus', taxonName: 'Poecile' });
    const confirmed = names('ana', 'Poecile montanus', 1);
    answer([confirmed]);
    await watchInaturalistReactions(NOW);
    expect(queued()).toMatchObject([{ title: 'Poecile', body: 'Réponse : Mésange boréale (ana, iNaturalist)' }]);

    db().delete(notificationTable).run();
    sentUnder({ reactionsSeenAt: null });
    db().update(visitSpeciesTable).set({ reviewed: true }).run();
    expect(await watchInaturalistReactions(NOW)).toBe(0);
  });

  it('gives the first words of a comment, and only of those later than the last ones seen', async () => {
    sentUnder({ reactionsSeenAt: new Date('2026-12-30T10:05:00Z') });
    answer(
      [names('ana', 'Poecile palustris', 1)],
      [said('leo', 5, { body: 'Old' }), said('leo', 6, { body: 'Avez-vous\n<b>le chant</b> ?' })],
    );
    await watchInaturalistReactions(NOW);
    expect(bodies()).toEqual(['« Avez-vous le chant ? » (leo, iNaturalist)']);
  });

  it('stays short with a long login and a long comment', async () => {
    answer([], [said('a'.repeat(40), 1, { body: 'word '.repeat(60) })]);
    await watchInaturalistReactions(NOW);
    expect(bodies()[0]!.length).toBeLessThanOrEqual(125);
    expect(bodies()[0]).toMatch(/word… » \(a{19}…, iNaturalist\)$/);
  });

  it('catches up after a failure', async () => {
    answer([], [], 503);
    await expect(watchInaturalistReactions(NOW)).rejects.toThrow();
    answer([names('ana', 'Poecile palustris', 1)]);
    expect(await watchInaturalistReactions(NOW)).toBe(1);
  });

  it('prepares nothing while Frigate is read-only, and does not catch up after', async () => {
    saveSettings({ frigateReadOnly: true });
    answer([names('ana', 'Poecile palustris', 1)]);
    expect(await watchInaturalistReactions(NOW)).toBe(0);
    saveSettings({ frigateReadOnly: false });
    expect(await watchInaturalistReactions(NOW)).toBe(0);
  });

  it('asks nothing when nothing was sent', async () => {
    db().delete(inaturalistObservationTable).run();
    const fetching = answer([]);
    await watchInaturalistReactions(NOW);
    expect(fetching).not.toHaveBeenCalled();
  });

  it('cuts a long comment between two words', () => {
    const text = commentText('word '.repeat(60));
    expect(text.length).toBeLessThanOrEqual(81);
    expect(text).toMatch(/word…$/);
  });
});
