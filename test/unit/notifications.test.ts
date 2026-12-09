import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  notificationPreferenceTable,
  notificationTable,
  pushSubscriptionTable,
  siteSpeciesTable,
  siteTable,
  speciesTable,
  userTable,
  visitTable,
} from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { dispatchPending, enqueue } from '../../server/utils/notifications';
import { resetSettingsCache, saveSettings } from '../../server/utils/settings';
import { reviewDraft, visitDrafts } from '../../server/utils/notification-rules';
import { seedSpecies } from '../../server/utils/species';
import { isQuiet, seasonOf, seasonStart } from '../../shared/utils/notification';
import { emptyDatabase } from '../helpers';
import type { Locale } from '../../shared/utils/locale';

const sent: { endpoint: string; payload: string }[] = [];
vi.mock('web-push', () => ({
  generateVAPIDKeys: () => ({ publicKey: 'public', privateKey: 'private' }),
  sendNotification: async (subscription: { endpoint: string }, payload: string) => {
    if (subscription.endpoint.includes('gone')) throw Object.assign(new Error('Gone'), { statusCode: 410 });
    sent.push({ endpoint: subscription.endpoint, payload });
  },
}));

const db = () => useDrizzle();
const idOf = (englishName: string) =>
  db().select().from(speciesTable).where(eq(speciesTable.englishName, englishName)).get()!.id;

const NOW = new Date('2026-12-09T14:00:00Z');
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3600 * 1000);

let siteId: number;

// A visit of `name`, `from` hours before now, that lasted 10 s.
const visit = (name: string, from: number, score = 0.9) =>
  db()
    .insert(visitTable)
    .values({
      siteId,
      startedAt: ago(from),
      endedAt: new Date(ago(from).getTime() + 10_000),
      speciesId: idOf(name),
      speciesScore: score,
    })
    .returning()
    .get();

const user = (id: string, role: string | null = null) =>
  db()
    .insert(userTable)
    .values({ id, name: id, email: `${id}@oizo.test`, emailVerified: false, role, createdAt: NOW, updatedAt: NOW })
    .run();

const subscribe = (userId: string) =>
  db()
    .insert(pushSubscriptionTable)
    .values({ userId, endpoint: `https://push.test/${userId}`, p256dh: 'p', auth: 'a', createdAt: NOW })
    .run();

beforeEach(() => {
  emptyDatabase();
  seedSpecies();
  sent.length = 0;
  siteId = db()
    .insert(siteTable)
    .values({ name: 'Mangeoire', type: 'feeder', latitude: 48, createdAt: NOW })
    .returning()
    .get().id;
});

describe('saisons', () => {
  it('suit l’hémisphère du site', () => {
    expect(seasonOf(new Date('2026-04-10T00:00:00Z'), 48)).toBe('spring');
    expect(seasonOf(new Date('2026-04-10T00:00:00Z'), -33)).toBe('autumn');
    expect(seasonOf(new Date('2026-12-09T00:00:00Z'), 48)).toBe('winter');
    // Unknown hemisphere: no season is guessed.
    expect(seasonOf(new Date('2026-04-10T00:00:00Z'), null)).toBeNull();
  });

  it('commence l’hiver le 1er décembre, y compris en janvier', () => {
    expect(seasonStart(new Date('2026-12-09T00:00:00Z')).toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(seasonStart(new Date('2027-01-20T00:00:00Z')).toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(seasonStart(new Date('2026-07-01T00:00:00Z')).toISOString()).toBe('2026-06-01T00:00:00.000Z');
  });
});

describe('heures calmes', () => {
  const quiet = { quietStart: 22 * 60, quietEnd: 7 * 60, timezone: 'UTC' };

  it('passent minuit', () => {
    expect(isQuiet(new Date('2026-12-09T23:30:00Z'), quiet)).toBe(true);
    expect(isQuiet(new Date('2026-12-09T03:00:00Z'), quiet)).toBe(true);
    expect(isQuiet(new Date('2026-12-09T12:00:00Z'), quiet)).toBe(false);
  });

  it('suivent le fuseau du compte', () => {
    expect(isQuiet(new Date('2026-12-09T21:30:00Z'), { ...quiet, timezone: 'Europe/Paris' })).toBe(true);
  });

  it('sont désactivées quand début et fin sont égaux', () => {
    expect(isQuiet(new Date('2026-12-09T23:30:00Z'), { ...quiet, quietEnd: 22 * 60 })).toBe(false);
  });
});

// The drafts as the recipients of a language read them.
const told = (locale: Locale = 'fr') =>
  visitDrafts(NOW).map(({ type, key, render }) => ({ type, key, ...render(locale) }));

describe('déclencheurs', () => {
  it('annonce une espèce jamais vue, une seule fois', () => {
    visit('Eurasian magpie', 1);
    expect(told()).toMatchObject([{ type: 'new_species', title: 'Nouvelle espèce : Pie bavarde' }]);
    expect(told('en')).toMatchObject([{ type: 'new_species', title: 'New species: Eurasian magpie' }]);
    // A second visit of the same species no longer is.
    visit('Eurasian magpie', 0.5);
    expect(visitDrafts(NOW)).toMatchObject([{ type: 'new_species' }]);
  });

  it('attend que la visite soit posée', () => {
    db()
      .insert(visitTable)
      .values({
        siteId,
        startedAt: ago(0.01),
        endedAt: ago(0.001),
        speciesId: idOf('European robin'),
        speciesScore: 0.9,
      })
      .run();
    expect(visitDrafts(NOW)).toEqual([]);
  });

  it('ignore une espèce hésitante, sauf si quelqu’un l’a confirmée', () => {
    const doubtful = visit('European robin', 1, 0.5);
    expect(visitDrafts(NOW)).toEqual([]);
    db().update(visitTable).set({ reviewedAt: NOW }).where(eq(visitTable.id, doubtful.id)).run();
    expect(visitDrafts(NOW)).toMatchObject([{ type: 'new_species' }]);
  });

  it('annonce le retour d’une espèce absente depuis un mois au début de la saison', () => {
    visit('Eurasian magpie', 24 * 60);
    visit('Eurasian magpie', 1);
    expect(told()).toMatchObject([{ type: 'season_first', body: 'Première visite de l’hiver sur Mangeoire.' }]);
    expect(told('en')).toMatchObject([{ type: 'season_first', body: 'First visit of winter at Mangeoire.' }]);
  });

  it('ne dit rien d’une espèce présente tout du long', () => {
    visit('Eurasian magpie', 24 * 60);
    visit('Eurasian magpie', 24 * 5);
    visit('Eurasian magpie', 1);
    expect(visitDrafts(NOW)).toEqual([]);
  });

  it('signale une espèce rare ici qui revient après une semaine', () => {
    const rare = idOf('Eurasian magpie');
    db()
      .insert(siteSpeciesTable)
      .values({ siteId, speciesId: idOf('European robin'), occurrences: 900 })
      .run();
    db().insert(siteSpeciesTable).values({ siteId, speciesId: rare, occurrences: 3 }).run();
    visit('Eurasian magpie', 24 * 10);
    visit('Eurasian magpie', 1);
    expect(told()).toMatchObject([{ type: 'rare', title: 'Rare ici : Pie bavarde' }]);
  });

  it('ne juge pas la rareté sans liste locale, ni une espèce choisie à la main', () => {
    visit('Eurasian magpie', 24 * 10);
    visit('Eurasian magpie', 1);
    expect(visitDrafts(NOW)).toEqual([]);

    db()
      .insert(siteSpeciesTable)
      .values({ siteId, speciesId: idOf('Eurasian magpie'), occurrences: 3, choice: 'include' })
      .run();
    expect(visitDrafts(NOW)).toEqual([]);
  });

  it('rappelle les visites à vérifier au-delà du seuil, une fois par jour', async () => {
    for (let index = 0; index < 4; index++) visit('European robin', 2 + index, 0.5);
    expect(await reviewDraft(NOW)).toBeNull();
    visit('European robin', 7, 0.5);
    const draft = (await reviewDraft(NOW))!;
    expect(draft).toMatchObject({ type: 'to_review', key: 'to_review:2026-12-09' });
    expect(draft.render('fr').title).toBe('5 visites à vérifier');
    expect(draft.render('en').title).toBe('5 visits to review');
  });
});

describe('envoi', () => {
  const draft = (key: string, type: 'new_species' | 'health' = 'new_species') => ({
    type,
    key,
    render: () => ({ title: `Titre ${key}`, body: 'Corps' }),
    url: '/visits/1',
  });

  it('ne range rien pour un compte sans appareil, ni pour un type désactivé', () => {
    user('alice');
    user('bob');
    subscribe('bob');
    db()
      .insert(notificationPreferenceTable)
      .values({ userId: 'bob', types: ['rare'], quietStart: 0, quietEnd: 0, timezone: 'UTC' })
      .run();
    expect(enqueue([draft('a')], NOW)).toBe(0);
  });

  it('réserve la santé aux administrateurs et n’annonce un événement qu’une fois', () => {
    user('alice', 'admin');
    user('bob');
    subscribe('alice');
    subscribe('bob');
    expect(enqueue([draft('a'), draft('h', 'health')], NOW)).toBe(3);
    expect(enqueue([draft('a')], NOW)).toBe(0);
  });

  it('envoie, puis ne renvoie plus', async () => {
    user('alice');
    subscribe('alice');
    enqueue([draft('a')], new Date('2026-12-09T12:00:00Z'));
    expect(await dispatchPending(new Date('2026-12-09T12:00:00Z'))).toBe(1);
    expect(JSON.parse(sent[0]!.payload)).toMatchObject({ title: 'Titre a', url: '/visits/1' });
    expect(await dispatchPending(new Date('2026-12-09T12:01:00Z'))).toBe(0);
  });

  it('n’envoie rien quand Frigate est en lecture seule', async () => {
    user('alice');
    subscribe('alice');
    enqueue([draft('a')], NOW);
    saveSettings({ frigateReadOnly: true });
    try {
      expect(await dispatchPending(NOW)).toBe(0);
      expect(sent).toEqual([]);
    } finally {
      saveSettings({ frigateReadOnly: false });
      resetSettingsCache();
    }
    // Nothing was marked as sent: it goes out once the mode is turned off.
    expect(await dispatchPending(NOW)).toBe(1);
  });

  it('écrit à chacun dans sa langue', async () => {
    user('alice');
    user('bob');
    db().update(userTable).set({ locale: 'fr' }).where(eq(userTable.id, 'bob')).run();
    subscribe('alice');
    subscribe('bob');
    const render = (locale: Locale) => ({
      title: locale === 'fr' ? 'Bonjour' : 'Hello',
      body: locale === 'fr' ? 'Corps' : 'Body',
    });
    enqueue([{ type: 'new_species', key: 'a', url: '/visits/1', render }], NOW);
    await dispatchPending(NOW);

    const titles = Object.fromEntries(sent.map(({ endpoint, payload }) => [endpoint, JSON.parse(payload).title]));
    expect(titles).toEqual({ 'https://push.test/alice': 'Hello', 'https://push.test/bob': 'Bonjour' });
  });

  it('retient tout pendant les heures calmes, sauf la santé, puis regroupe au réveil', async () => {
    user('alice', 'admin');
    subscribe('alice');
    const night = new Date('2026-12-09T23:00:00Z');
    enqueue([draft('a'), draft('b'), draft('c'), draft('d'), draft('h', 'health')], night);
    // Server time zone: we set the account's so the test does not depend on the machine.
    db()
      .insert(notificationPreferenceTable)
      .values({
        userId: 'alice',
        types: ['new_species', 'health'],
        quietStart: 22 * 60,
        quietEnd: 7 * 60,
        timezone: 'UTC',
      })
      .run();
    expect(await dispatchPending(night)).toBe(1);
    expect(JSON.parse(sent[0]!.payload).title).toBe('Titre h');

    expect(await dispatchPending(new Date('2026-12-10T07:30:00Z'))).toBe(4);
    expect(sent).toHaveLength(2);
    expect(JSON.parse(sent[1]!.payload).title).toBe('4 notifications');
    expect(
      db()
        .select()
        .from(notificationTable)
        .all()
        .every(row => row.sentAt),
    ).toBe(true);
  });

  it('oublie un appareil disparu et garde la notification en attente', async () => {
    user('gone');
    subscribe('gone');
    enqueue([draft('a')], NOW);
    expect(await dispatchPending(NOW)).toBe(0);
    expect(db().select().from(pushSubscriptionTable).all()).toHaveLength(0);
    expect(db().select().from(notificationTable).all()[0]!.sentAt).toBeNull();
  });
});
