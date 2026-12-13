import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  notificationPreferenceTable,
  notificationTable,
  pushSubscriptionTable,
  sessionTable,
  settingTable,
  siteSpeciesTable,
  siteTable,
  speciesTable,
  userTable,
  visitTable,
  visitSpeciesTable,
} from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { dispatchPending, enqueue } from '../../server/utils/notifications';
import { getVapid, PUSH_TIMEOUT_MS, resetVapidCache } from '../../server/utils/push';
import { isEncrypted } from '../../server/utils/secrets';
import { resetSettingsCache, saveSettings } from '../../server/utils/settings';
import { reviewDraft, visitDrafts } from '../../server/utils/notification-rules';
import { seedSpecies } from '../../server/utils/species';
import { isPushEndpoint, isQuiet, seasonOf, seasonStart, subscriptionSchema } from '../../shared/utils/notification';
import { emptyDatabase } from '../helpers';
import type { Locale } from '../../shared/utils/locale';

const sent: { endpoint: string; payload: string; options: { timeout?: number } }[] = [];
let generated = 0;
vi.mock('web-push', () => ({
  generateVAPIDKeys: () => ({ publicKey: `public-${++generated}`, privateKey: `private-${generated}` }),
  sendNotification: async (subscription: { endpoint: string }, payload: string, options: { timeout?: number }) => {
    if (subscription.endpoint.includes('gone')) throw Object.assign(new Error('Gone'), { statusCode: 410 });
    sent.push({ endpoint: subscription.endpoint, payload, options });
  },
}));

const db = () => useDrizzle();
const idOf = (englishName: string) =>
  db().select().from(speciesTable).where(eq(speciesTable.englishName, englishName)).get()!.id;

const NOW = new Date('2026-12-09T14:00:00Z');
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3600 * 1000);

let siteId: number;

// A visit of `name`, `from` hours before now, that lasted `seconds`.
const visit = (name: string, from: number, score = 0.9, seconds = 10) => {
  const row = db()
    .insert(visitTable)
    .values({ siteId, startedAt: ago(from), endedAt: new Date(ago(from).getTime() + seconds * 1000) })
    .returning()
    .get();
  db()
    .insert(visitSpeciesTable)
    .values({ visitId: row.id, speciesId: idOf(name), birds: 1, detections: 1, score, reviewed: false })
    .run();
  return row;
};

const user = (id: string, role: string | null = null) =>
  db()
    .insert(userTable)
    .values({ id, name: id, email: `${id}@oizo.test`, emailVerified: false, role, createdAt: NOW, updatedAt: NOW })
    .run();

const subscribe = (userId: string, endpoint = `https://fcm.googleapis.com/fcm/send/${userId}`) => {
  const sessionId = `session-${userId}-${endpoint.length}-${Math.random()}`;
  db()
    .insert(sessionTable)
    .values({ id: sessionId, userId, token: sessionId, expiresAt: ago(-24), createdAt: NOW, updatedAt: NOW })
    .run();
  db()
    .insert(pushSubscriptionTable)
    .values({ userId, sessionId, endpoint, p256dh: 'p', auth: 'a', createdAt: NOW })
    .run();
  return sessionId;
};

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
    visit('European robin', 0.01, 0.9, 32.4);
    expect(visitDrafts(NOW)).toEqual([]);
  });

  it('ignore une espèce hésitante, sauf si quelqu’un l’a confirmée', () => {
    const doubtful = visit('European robin', 1, 0.5);
    expect(visitDrafts(NOW)).toEqual([]);
    db().update(visitSpeciesTable).set({ reviewed: true }).where(eq(visitSpeciesTable.visitId, doubtful.id)).run();
    expect(visitDrafts(NOW)).toMatchObject([{ type: 'new_species' }]);
  });

  it('annonce le retour d’une espèce absente depuis un mois au début de la saison', () => {
    visit('Eurasian magpie', 24 * 60);
    visit('Eurasian magpie', 1);
    expect(told()).toMatchObject([{ type: 'season_first', body: 'Première visite de l’hiver sur Mangeoire.' }]);
    expect(told('en')).toMatchObject([{ type: 'season_first', body: 'First visit of winter at Mangeoire.' }]);
  });

  it('annonce le retour d’une espèce absente depuis deux semaines, quelle que soit la saison', () => {
    visit('Eurasian magpie', 24 * 20);
    visit('Eurasian magpie', 1);
    expect(told()).toMatchObject([
      {
        type: 'back',
        key: `back:${siteId}:${idOf('Eurasian magpie')}:2026-12-09`,
        title: 'Pie bavarde est de retour',
        body: 'Première visite sur Mangeoire depuis 19 jours.',
      },
    ]);
    expect(told('en')).toMatchObject([
      { title: 'Eurasian magpie is back', body: 'First visit at Mangeoire in 19 days.' },
    ]);
  });

  it('ne parle pas de retour avant deux semaines d’absence', () => {
    visit('Eurasian magpie', 24 * 13);
    visit('Eurasian magpie', 1);
    expect(visitDrafts(NOW)).toEqual([]);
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

  it('juge la rareté à la saison de la visite quand GBIF a donné les mois', () => {
    // Some 1,000 bird observations a month; the magpie common all year but in December, the robin always.
    db()
      .update(siteTable)
      .set({ monthTotals: Array(12).fill(1000) })
      .where(eq(siteTable.id, siteId))
      .run();
    const summer = [50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 0, 0];
    db()
      .insert(siteSpeciesTable)
      .values([
        { siteId, speciesId: idOf('Eurasian magpie'), occurrences: 500, months: summer },
        { siteId, speciesId: idOf('European robin'), occurrences: 3, months: Array(12).fill(20) },
      ])
      .run();
    visit('Eurasian magpie', 24 * 10);
    visit('Eurasian magpie', 1);
    visit('European robin', 24 * 10);
    visit('European robin', 1);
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
    expect(titles).toEqual({
      'https://fcm.googleapis.com/fcm/send/alice': 'Hello',
      'https://fcm.googleapis.com/fcm/send/bob': 'Bonjour',
    });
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

  it('forgets a device when the session that registered it ends', async () => {
    user('alice');
    const sessionId = subscribe('alice');
    db().delete(sessionTable).where(eq(sessionTable.id, sessionId)).run();
    expect(db().select().from(pushSubscriptionTable).all()).toHaveLength(0);
    expect(enqueue([draft('a')], NOW)).toBe(0);
  });

  it('sends nothing to a banned account', () => {
    user('alice');
    subscribe('alice');
    db().update(userTable).set({ banned: true }).where(eq(userTable.id, 'alice')).run();
    expect(enqueue([draft('a')], NOW)).toBe(0);
  });

  it('only contacts browser push services, with a time limit', async () => {
    user('alice');
    subscribe('alice');
    // Stored by an older version, which accepted any https address.
    subscribe('alice', 'https://127.0.0.1:8443/internal');
    enqueue([draft('a')], NOW);
    expect(await dispatchPending(NOW)).toBe(1);
    expect(sent.map(({ endpoint }) => endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/alice']);
    expect(sent[0]!.options.timeout).toBe(PUSH_TIMEOUT_MS);
    expect(db().select().from(pushSubscriptionTable).all()).toHaveLength(1);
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

describe('push endpoints', () => {
  it('accepts the browsers push services only', () => {
    for (const endpoint of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
      'https://web.push.apple.com/abc',
    ])
      expect(isPushEndpoint(endpoint)).toBe(true);
    for (const endpoint of [
      'https://127.0.0.1:8443/internal/admin',
      'https://169.254.169.254/latest/',
      'https://fcm.googleapis.com:8443/fcm/send/abc',
      'https://user:pass@fcm.googleapis.com/fcm/send/abc',
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://fcm.googleapis.com.evil.test/abc',
    ])
      expect(isPushEndpoint(endpoint)).toBe(false);
    expect(
      subscriptionSchema.safeParse({ endpoint: 'https://192.168.1.1:5000/api', keys: { p256dh: 'p', auth: 'a' } })
        .success,
    ).toBe(false);
  });
});

describe('VAPID keys', () => {
  beforeEach(() => {
    db().delete(settingTable).where(eq(settingTable.key, 'vapidKeys')).run();
    resetVapidCache();
  });

  const stored = () =>
    db().select().from(settingTable).where(eq(settingTable.key, 'vapidKeys')).get()?.value as {
      publicKey: string;
      privateKey: string;
    };

  it('stores the private key sealed', () => {
    const keys = getVapid();
    expect(stored().publicKey).toBe(keys.publicKey);
    expect(isEncrypted(stored().privateKey)).toBe(true);
    expect(stored().privateKey).not.toContain(keys.privateKey);
    resetVapidCache();
    expect(getVapid()).toEqual(keys);
  });

  it('replaces a pair stored in plain and forgets the devices subscribed with it', () => {
    user('alice');
    subscribe('alice');
    db()
      .insert(settingTable)
      .values({ key: 'vapidKeys', value: { publicKey: 'old', privateKey: 'old-private' }, updatedAt: NOW })
      .run();
    const keys = getVapid();
    expect(keys.publicKey).not.toBe('old');
    expect(isEncrypted(stored().privateKey)).toBe(true);
    expect(db().select().from(pushSubscriptionTable).all()).toHaveLength(0);
  });
});
