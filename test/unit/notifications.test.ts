import { eq, ne } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cameraTable,
  detectionTable,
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
import { everyVisitDrafts, reviewDraft, visitDrafts } from '../../server/utils/notification-rules';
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

// A model is installed: the birds without a species are about to get one.
vi.mock('../../server/utils/classifier', () => ({ hasModel: () => true, classifyBird: vi.fn() }));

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

const subscribe = (
  userId: string,
  endpoint = `https://fcm.googleapis.com/fcm/send/${userId}`,
  origin: string | null = null,
) => {
  const sessionId = `session-${userId}-${endpoint.length}-${Math.random()}`;
  db()
    .insert(sessionTable)
    .values({ id: sessionId, userId, token: sessionId, expiresAt: ago(-24), createdAt: NOW, updatedAt: NOW })
    .run();
  db()
    .insert(pushSubscriptionTable)
    .values({ userId, sessionId, endpoint, p256dh: 'p', auth: 'a', origin, createdAt: NOW })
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
  // A second site, so the texts name the site (with a single one, they leave it out).
  db().insert(siteTable).values({ name: 'Nichoir', type: 'nestbox', createdAt: NOW }).run();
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

// Intl separates the time from AM/PM with a narrow no-break space: a plain one reads better in the tests.
const plain = ({ title, body }: { title: string; body: string }) => ({
  title,
  body: body.replaceAll('\u202f', ' '),
});

// The drafts as the recipients of a language read them, in UTC.
const told = (locale: Locale = 'fr') =>
  visitDrafts(NOW).map(({ type, key, image, render }) => ({ type, key, image, ...plain(render(locale, 'UTC')) }));

describe('déclencheurs', () => {
  it('annonce une espèce jamais vue, une seule fois', () => {
    visit('Eurasian magpie', 1);
    // The species as title, what happened in the body, with the visit's time.
    expect(told()).toMatchObject([
      {
        type: 'new_species',
        title: 'Pie bavarde',
        body: 'Nouvelle espèce sur Mangeoire ! Première visite à 13:00.',
      },
    ]);
    expect(told('en')).toMatchObject([
      { title: 'Eurasian magpie', body: 'New species at Mangeoire! First visit at 1:00 PM.' },
    ]);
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
    expect(told()).toMatchObject([
      { type: 'season_first', body: 'Première visite de l’hiver sur Mangeoire, après 59 jours d’absence.' },
    ]);
    expect(told('en')).toMatchObject([{ body: 'First visit of winter at Mangeoire, after 59 days away.' }]);
  });

  it('annonce le retour d’une espèce absente depuis deux semaines, quelle que soit la saison', () => {
    visit('Eurasian magpie', 24 * 20);
    visit('Eurasian magpie', 1);
    expect(told()).toMatchObject([
      {
        type: 'back',
        key: `back:${siteId}:${idOf('Eurasian magpie')}:2026-12-09`,
        title: 'Pie bavarde',
        body: 'De retour sur Mangeoire après 19 jours d’absence. Visite à 13:00.',
      },
    ]);
    expect(told('en')).toMatchObject([
      { title: 'Eurasian magpie', body: 'Back at Mangeoire after 19 days away. Visit at 1:00 PM.' },
    ]);
  });

  it('ne nomme pas le site quand il n’y en a qu’un', () => {
    db().delete(siteTable).where(ne(siteTable.id, siteId)).run();
    visit('Eurasian magpie', 24 * 20);
    visit('Eurasian magpie', 1);
    expect(told()).toMatchObject([{ type: 'back', body: 'De retour après 19 jours d’absence. Visite à 13:00.' }]);
    expect(told('en')).toMatchObject([{ body: 'Back after 19 days away. Visit at 1:00 PM.' }]);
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
    expect(told()).toMatchObject([
      {
        type: 'rare',
        title: 'Pie bavarde',
        body: 'Rare dans le secteur, visite sur Mangeoire à 13:00 : vérifiez la vidéo.',
      },
    ]);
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
    expect(told()).toMatchObject([
      {
        type: 'rare',
        title: 'Pie bavarde',
        body: 'Rare dans le secteur, visite sur Mangeoire à 13:00 : vérifiez la vidéo.',
      },
    ]);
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
    expect(draft.render('fr')).toEqual({
      title: '5 visites à vérifier',
      body: 'Le modèle hésite sur Rougegorge familier. Un coup d’œil suffit pour confirmer ou corriger.',
    });
    expect(draft.render('en').title).toBe('5 visits to review');
  });

  it('nomme dans le rappel les espèces les plus hésitantes et compte les autres', async () => {
    for (let index = 0; index < 3; index++) visit('European robin', 2 + index, 0.5);
    visit('Eurasian blue tit', 6, 0.5);
    visit('Eurasian blue tit', 7, 0.5);
    visit('Common chaffinch', 8, 0.5);
    visit('Eurasian magpie', 9, 0.5);
    const draft = (await reviewDraft(NOW))!;
    expect(draft.render('fr').body).toBe(
      'Le modèle hésite sur Rougegorge familier, Mésange bleue et 2 autres espèces. Un coup d’œil suffit pour confirmer ou corriger.',
    );
    expect(draft.render('en').body).toBe(
      'The model is unsure about European robin, Eurasian blue tit, and 2 other species. A quick look is enough to confirm or correct.',
    );
  });

  it('joint la photo de la meilleure détection de l’espèce', () => {
    const row = visit('Eurasian magpie', 1);
    const cameraId = db()
      .insert(cameraTable)
      .values({ siteId, frigateName: 'mangeoire', createdAt: NOW })
      .returning()
      .get().id;
    const detection = (id: string, speciesScore: number, hasSnapshot = true) => ({
      id,
      cameraId,
      visitId: row.id,
      startedAt: ago(1),
      speciesId: idOf('Eurasian magpie'),
      speciesScore,
      hasSnapshot,
      hasClip: true,
    });
    db()
      .insert(detectionTable)
      .values([detection('low', 0.7), detection('best', 0.95), detection('no-snapshot', 0.99, false)])
      .run();
    expect(told()).toMatchObject([{ type: 'new_species', image: '/api/detections/best/crop.jpg?w=640' }]);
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

  it('transmet la photo et rédige l’heure dans le fuseau du compte', async () => {
    user('alice');
    subscribe('alice');
    db()
      .insert(notificationPreferenceTable)
      .values({ userId: 'alice', types: ['new_species'], quietStart: 0, quietEnd: 0, timezone: 'Europe/Paris' })
      .run();
    const zones: (string | undefined)[] = [];
    enqueue(
      [
        {
          ...draft('a'),
          image: '/api/detections/x/crop.jpg?w=640',
          render: (_locale, timeZone) => {
            zones.push(timeZone);
            return { title: 'Pie bavarde', body: 'Corps' };
          },
        },
      ],
      NOW,
    );
    expect(zones).toEqual(['Europe/Paris']);
    await dispatchPending(NOW);
    expect(JSON.parse(sent[0]!.payload)).toMatchObject({ image: '/api/detections/x/crop.jpg?w=640' });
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
    // The grouped message lists the first titles and counts the others.
    expect(JSON.parse(sent[1]!.payload)).toMatchObject({
      title: '4 updates',
      body: 'Titre a, Titre b, Titre c, and 1 more',
    });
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

  it('lets an Apple device open the page of the notification itself', async () => {
    user('alice');
    subscribe('alice', 'https://web.push.apple.com/alice', 'https://oizo.test');
    subscribe('alice');
    enqueue([draft('a')], NOW);
    await dispatchPending(NOW);
    const [apple, other] = ['apple', 'fcm'].map(name =>
      JSON.parse(sent.find(({ endpoint }) => endpoint.includes(name))!.payload),
    );
    expect(apple).toMatchObject({
      web_push: 8030,
      notification: { title: 'Titre a', navigate: 'https://oizo.test/visits/1' },
      // For the service worker of an older iOS.
      title: 'Titre a',
      url: '/visits/1',
    });
    // Its service worker shows it, with the photo.
    expect(other).not.toHaveProperty('web_push');
  });

  it('keeps the message plain for an Apple device whose address is not known yet', async () => {
    user('alice');
    subscribe('alice', 'https://web.push.apple.com/alice');
    enqueue([draft('a')], NOW);
    await dispatchPending(NOW);
    expect(JSON.parse(sent[0]!.payload)).not.toHaveProperty('web_push');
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

describe('every visit', () => {
  const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60 * 1000);
  const told = () => sent.map(({ payload }) => JSON.parse(payload) as { title: string; body: string; url: string });
  const curious = (types = ['visit']) => {
    user('alice');
    db().update(userTable).set({ locale: 'fr' }).where(eq(userTable.id, 'alice')).run();
    subscribe('alice');
    db()
      .insert(notificationPreferenceTable)
      .values({ userId: 'alice', types, quietStart: 0, quietEnd: 0, timezone: 'UTC' })
      .run();
  };
  const run = async (now: Date) => {
    enqueue([...visitDrafts(now), ...everyVisitDrafts(now)], now);
    return dispatchPending(now);
  };

  it('is off by default', async () => {
    user('alice');
    subscribe('alice');
    visit('European robin', 0.3);
    expect(enqueue(everyVisitDrafts(NOW), NOW)).toBe(0);
  });

  it('announces a visit, then groups those of the next ten minutes', async () => {
    curious();
    const first = visit('European robin', 0.3);
    await run(NOW);
    expect(told()).toEqual([
      expect.objectContaining({
        title: 'Rougegorge familier',
        body: 'Visite sur Mangeoire à 13:42.',
        url: `/visits/${first.id}`,
      }),
    ]);

    visit('Eurasian blue tit', 0.25);
    expect(await run(at(1))).toBe(0);
    visit('Eurasian blue tit', 0.2);
    visit('European robin', 0.2, 0.4);
    expect(await run(at(9))).toBe(0);
    expect(await run(at(10))).toBe(3);
    // The doubtful robin counts as a visit, but is not named.
    expect(told()[1]).toMatchObject({
      title: '3 visites',
      body: 'Mésange bleue. La première à 13:45.',
      url: '/visits',
    });
    expect(await run(at(21))).toBe(0);
  });

  it('does not announce twice a visit that is special', async () => {
    curious(['visit', 'new_species']);
    visit('European robin', 0.3);
    await run(NOW);
    expect(told()).toMatchObject([{ title: 'Rougegorge familier', body: expect.stringContaining('Nouvelle espèce') }]);
    expect(await run(at(11))).toBe(0);
  });

  it('forgets the visits merged or removed while they waited', async () => {
    curious();
    const gone = visit('European robin', 0.3);
    enqueue(everyVisitDrafts(NOW), NOW);
    db().delete(visitTable).where(eq(visitTable.id, gone.id)).run();
    await dispatchPending(NOW);
    expect(sent).toEqual([]);
    expect(db().select().from(notificationTable).get()?.sentAt).toEqual(NOW);
  });

  const named = (id: number, name: string, score = 0.9) =>
    db()
      .insert(visitSpeciesTable)
      .values({ visitId: id, speciesId: idOf(name), birds: 1, detections: 1, score, reviewed: false })
      .run();
  const unnamed = (hoursAgo: number, rest: Partial<typeof visitTable.$inferInsert> = {}) =>
    db()
      .insert(visitTable)
      .values({ siteId, startedAt: ago(hoursAgo), endedAt: new Date(ago(hoursAgo).getTime() + 10_000), ...rest })
      .returning()
      .get();

  it('drops a visit that waits in the queue once it turns out to be special', async () => {
    curious(['visit', 'new_species']);
    // Seen before: a mere visit, that holds the next ones for ten minutes.
    visit('European robin', 24);
    visit('European robin', 0.3);
    await run(NOW);
    const waiting = unnamed(0.2);
    expect(await run(at(1))).toBe(0);
    named(waiting.id, 'Eurasian magpie');
    await run(at(2));
    await run(at(15));
    expect(told().map(({ title }) => title)).toEqual(['Rougegorge familier', 'Pie bavarde']);
  });

  it('waits for the birds to be identified, five minutes at most', async () => {
    curious(['visit', 'new_species']);
    const cameraId = db()
      .insert(cameraTable)
      .values({ siteId, frigateName: 'mangeoire', createdAt: NOW })
      .returning()
      .get().id;
    const waiting = unnamed(0.05);
    const bird = { cameraId, visitId: waiting.id, startedAt: waiting.startedAt, endedAt: waiting.endedAt };
    db()
      .insert(detectionTable)
      .values({ ...bird, id: 'slow', hasSnapshot: true, hasClip: true })
      .run();
    expect(await run(NOW)).toBe(0);
    db()
      .update(detectionTable)
      .set({ identifiedAt: at(1) })
      .where(eq(detectionTable.id, 'slow'))
      .run();
    named(waiting.id, 'Eurasian magpie');
    await run(at(1));
    await run(at(12));
    expect(told()).toMatchObject([{ title: 'Pie bavarde', body: expect.stringContaining('Nouvelle espèce') }]);

    // Never identified (no model, Frigate unreachable): announced all the same.
    const stuck = unnamed(0.05);
    db()
      .insert(detectionTable)
      .values({ ...bird, id: 'stuck', visitId: stuck.id, hasSnapshot: true, hasClip: true })
      .run();
    expect(await run(at(3))).toBe(0);
    expect(await run(at(7))).toBe(1);
  });

  it('announces a species of a visit once, even when an older visit comes in afterwards', async () => {
    curious(['new_species', 'back', 'season_first', 'rare']);
    visit('Eurasian magpie', 0.3);
    await run(NOW);
    // Frigate's history caught up: the magpie had come twenty days before.
    visit('Eurasian magpie', 24 * 20);
    await run(at(1));
    expect(told()).toMatchObject([{ body: expect.stringContaining('Nouvelle espèce') }]);
  });

  it('does not announce the second half of a visit split by hand', async () => {
    curious();
    visit('European robin', 0.3);
    await run(NOW);
    unnamed(0.29, { lockedAt: at(1) });
    await run(at(12));
    expect(told()).toHaveLength(1);
  });

  it('follows the automatic gap of the site to tell that a visit is over', async () => {
    curious();
    db().update(siteTable).set({ visitGapSeconds: 300 }).where(eq(siteTable.id, siteId)).run();
    saveSettings({ visitGapMode: 'auto', visitGapSeconds: 60 });
    try {
      // Ended 170 seconds ago.
      visit('European robin', 0.05);
      expect(await run(NOW)).toBe(0);
      expect(await run(at(3))).toBe(1);
    } finally {
      resetSettingsCache();
      db().delete(settingTable).run();
    }
  });

  it('announces the new species of one visit together', async () => {
    curious(['visit', 'new_species']);
    db()
      .insert(siteSpeciesTable)
      .values([
        { siteId, speciesId: idOf('European robin'), occurrences: 900 },
        { siteId, speciesId: idOf('Eurasian blue tit'), occurrences: 900 },
        { siteId, speciesId: idOf('Eurasian magpie'), occurrences: 3 },
      ])
      .run();
    const party = visit('European robin', 0.3);
    named(party.id, 'Eurasian blue tit');
    named(party.id, 'Eurasian magpie');
    expect(await run(NOW)).toBe(3);
    await run(at(12));
    expect(told()).toEqual([
      expect.objectContaining({
        title: '3 nouvelles espèces',
        body: 'Rougegorge familier, Mésange bleue et Pie bavarde sur Mangeoire à 13:42. Rare dans le secteur, à vérifier : Pie bavarde.',
        url: `/visits/${party.id}`,
      }),
    ]);
  });

  it('keeps the new species of two visits apart', async () => {
    curious(['new_species']);
    visit('European robin', 0.3);
    visit('Eurasian blue tit', 0.2);
    await run(NOW);
    expect(told().map(({ title }) => title)).toEqual(['Rougegorge familier', 'Mésange bleue']);
  });

  it('waits for every bird of a visit before announcing its new species', async () => {
    curious(['new_species']);
    const party = visit('European robin', 0.05);
    const cameraId = db()
      .insert(cameraTable)
      .values({ siteId, frigateName: 'mangeoire', createdAt: NOW })
      .returning()
      .get().id;
    db()
      .insert(detectionTable)
      .values({
        id: 'slow',
        cameraId,
        visitId: party.id,
        startedAt: party.startedAt,
        endedAt: party.endedAt,
        hasSnapshot: true,
        hasClip: true,
      })
      .run();
    expect(await run(NOW)).toBe(0);
    db()
      .update(detectionTable)
      .set({ identifiedAt: at(1) })
      .where(eq(detectionTable.id, 'slow'))
      .run();
    named(party.id, 'Eurasian blue tit');
    await run(at(1));
    expect(told()).toMatchObject([{ title: '2 nouvelles espèces' }]);
  });

  describe('a species announced by mistake', () => {
    const magpies = () => told().filter(({ title }) => title === 'Pie bavarde');
    const correct = (id: number) =>
      db()
        .update(visitSpeciesTable)
        .set({ speciesId: idOf('European robin'), reviewed: true })
        .where(eq(visitSpeciesTable.visitId, id))
        .run();

    it('is announced again when it really comes, once', async () => {
      curious(['new_species']);
      const mistaken = visit('Eurasian magpie', 0.3);
      await run(NOW);
      correct(mistaken.id);
      await run(at(1));
      expect(magpies()).toHaveLength(1);
      const real = visit('Eurasian magpie', -1);
      await run(at(65));
      await run(at(66));
      expect(magpies()).toHaveLength(2);
      expect(magpies()[1]).toMatchObject({ url: `/visits/${real.id}` });
      visit('Eurasian magpie', -2);
      await run(at(125));
      expect(magpies()).toHaveLength(2);
    });

    it('is announced again when the mistaken visit was not a bird', async () => {
      curious(['new_species']);
      const mistaken = visit('Eurasian magpie', 0.3);
      await run(NOW);
      db().delete(visitTable).where(eq(visitTable.id, mistaken.id)).run();
      visit('Eurasian magpie', -1);
      await run(at(65));
      expect(magpies()).toHaveLength(2);
    });

    it('is not, when the visit only changed identifier or was purged', async () => {
      curious(['new_species']);
      const first = visit('Eurasian magpie', 0.3);
      await run(NOW);
      db().delete(visitTable).where(eq(visitTable.id, first.id)).run();
      visit('Eurasian magpie', 0.3);
      await run(at(1));
      expect(magpies()).toHaveLength(1);

      db().delete(visitTable).run();
      saveSettings({ retentionDays: 7 });
      try {
        visit('Eurasian magpie', -24 * 8);
        await run(at(60 * 24 * 8 + 5));
        expect(magpies()).toHaveLength(1);
      } finally {
        db().delete(settingTable).run();
        resetSettingsCache();
      }
    });
  });
});
