import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  inaturalistBlocker,
  inaturalistUrl,
  observationBody,
  observationNote,
  pickTaxon,
  toldStands,
} from '../../shared/utils/inaturalist';
import { asc } from 'drizzle-orm';
import { inaturalistObservationTable, speciesTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { translator } from '../../server/utils/i18n';
import { sentObservations } from '../../server/utils/inaturalist-observation';
import {
  addInaturalistSound,
  addToInaturalistProject,
  connectInaturalist,
  createInaturalistObservation,
  deleteInaturalistObservation,
  disconnectInaturalist,
  inaturalistAuthorizeUrl,
  inaturalistProjects,
  inaturalistStatus,
  inaturalistTaxon,
  saveInaturalistSettings,
} from '../../server/utils/integrations/inaturalist';
import { seedSpecies } from '../../server/utils/species';
import { readIntegration } from '../../server/utils/integrations/store';
import { emptyDatabase } from '../helpers';

const REDIRECT = 'https://oizo.test/api/integrations/inaturalist/callback';

type Call = { url: URL; init?: RequestInit };
const calls: Call[] = [];
/** Answers each request with `answer(url, init)`, and keeps the requests. */
const answerFetch = (answer: (_url: URL, _init?: RequestInit) => Response) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push({ url, init });
      return answer(url, init);
    }),
  );

/** iNaturalist as it answers when all goes well. */
const inaturalist = (url: URL, init?: RequestInit) => {
  if (url.pathname === '/oauth/token') return Response.json({ access_token: 'access', token_type: 'Bearer' });
  if (url.pathname === '/users/api_token') return Response.json({ api_token: 'jwt' });
  if (url.pathname === '/v1/users/me') return Response.json({ results: [{ login: 'gardener' }] });
  if (url.pathname === '/v1/observations' && init?.method === 'POST') return Response.json({ id: 42 });
  if (url.pathname === '/v1/observation_photos') return Response.json({ id: 7 });
  if (url.pathname === '/v1/observation_sounds') return Response.json({ id: 8 });
  if (url.pathname === '/v1/observations/42' && init?.method === 'DELETE') return Response.json({});
  return Response.json({ error: 'not found' }, { status: 404 });
};

const connect = async () => {
  saveInaturalistSettings({ clientId: 'app', clientSecret: 'secret' });
  const state = new URL(inaturalistAuthorizeUrl(REDIRECT)).searchParams.get('state')!;
  answerFetch(inaturalist);
  await connectInaturalist({ code: 'code', state });
  calls.length = 0;
};

const paths = () => calls.map(call => `${call.init?.method ?? 'GET'} ${call.url.pathname}`);
const photo = new Uint8Array([1, 2, 3]);
const observation = { observation: { taxon_id: 1 } };

beforeEach(() => {
  emptyDatabase();
  calls.length = 0;
});
afterEach(() => vi.unstubAllGlobals());

describe('iNaturalist observation', () => {
  it('only lets a species confirmed by a person, in a finished visit, with an image, be sent', () => {
    const species = { toReview: false, reviewed: true, coverId: 'a' };
    expect(inaturalistBlocker({ endedAt: null }, species)).toBe('inProgress');
    expect(inaturalistBlocker({ endedAt: '2026-12-01T10:00:00Z' }, { ...species, toReview: true })).toBe('toReview');
    // Sure for the model is not enough: a person vouches for the observation.
    expect(inaturalistBlocker({ endedAt: '2026-12-01T10:00:00Z' }, { ...species, reviewed: false })).toBe(
      'unconfirmed',
    );
    expect(inaturalistBlocker({ endedAt: '2026-12-01T10:00:00Z' }, { ...species, coverId: null })).toBe('noImage');
    expect(inaturalistBlocker({ endedAt: '2026-12-01T10:00:00Z' }, species)).toBeNull();
  });

  it('lets a species nobody confirmed be sent under a wider rank, once the visit is over and with an image', () => {
    const over = { endedAt: '2026-12-01T10:00:00Z' };
    const species = { toReview: true, reviewed: false, coverId: 'a' };
    expect(inaturalistBlocker(over, species, 'genus')).toBeNull();
    expect(inaturalistBlocker(over, species, 'species')).toBe('toReview');
    expect(inaturalistBlocker({ endedAt: null }, species, 'genus')).toBe('inProgress');
    expect(inaturalistBlocker(over, { ...species, coverId: null }, 'family')).toBe('noImage');
  });

  it('puts the own note first, then says only what is known of the bird and of its sound', () => {
    const plain = observationNote(translator());
    expect(plain).toContain('then checked by the observer');
    expect(plain).not.toContain('sound');
    expect(observationNote(translator(), { note: '  Marsh or willow?  ' })).toBe(`Marsh or willow?\n\n${plain}`);
    expect(observationNote(translator(), { sound: 'heard' })).toContain('heard the same species');

    const genus = observationNote(translator(), { rank: 'genus', sound: 'heard' });
    expect(genus).toContain('only sure of the genus');
    expect(genus).not.toMatch(/checked by the observer|same species/);
    expect(observationNote(translator(), { sound: 'unheard' })).toContain('may be of another bird');

    const french = observationNote(translator('fr'), { rank: 'family', sound: 'unheard' });
    expect(french).toMatch(/^Photographié par une caméra fixe .* Seule la famille est certaine .*d’un autre oiseau\.$/);
  });

  it('still holds a genus told for another species of it, not for another genus', () => {
    const told = { speciesId: 1, taxonRank: 'genus' as const, taxonName: 'Poecile' };
    expect(toldStands(told, { id: 2, scientificName: 'Poecile palustris' })).toBe(true);
    expect(toldStands(told, { id: 3, scientificName: 'Parus major' })).toBe(false);
    expect(
      toldStands({ ...told, taxonRank: 'species', taxonName: null }, { id: 2, scientificName: 'Poecile palustris' }),
    ).toBe(false);
  });

  it('says the time with its offset, the privacy of the position and how the photo was taken', () => {
    const body = observationBody({
      taxonId: 13094,
      scientificName: 'Erithacus rubecula',
      observedAt: new Date('2026-12-01T09:30:00Z'),
      latitude: 48.1,
      longitude: -1.6,
      geoprivacy: 'obscured',
      description: observationNote(translator()),
    });
    expect(body.observation).toEqual({
      taxon_id: 13094,
      species_guess: 'Erithacus rubecula',
      observed_on_string: '2026-12-01T09:30:00.000Z',
      latitude: 48.1,
      longitude: -1.6,
      geoprivacy: 'obscured',
      description: observationNote(translator()),
    });
    expect(inaturalistUrl(42)).toBe('https://www.inaturalist.org/observations/42');
  });

  it('takes the active species of the exact name, a bird first, and nothing for another name', () => {
    const results = [
      { id: 1, name: 'Erithacus', rank: 'genus' },
      { id: 2, name: 'Erithacus rubecula', rank: 'species', is_active: false },
      { id: 3, name: 'Erithacus rubecula', rank: 'species', iconic_taxon_name: 'Plantae' },
      { id: 4, name: 'erithacus rubecula', rank: 'species', iconic_taxon_name: 'Aves' },
    ];
    expect(pickTaxon('Erithacus rubecula', results)).toBe(4);
    expect(pickTaxon('Parus major', results)).toBeUndefined();
  });
});

describe('iNaturalist connection', () => {
  it('sends the administrator to iNaturalist with a state, then keeps the token and whose account it is', async () => {
    saveInaturalistSettings({ clientId: 'app', clientSecret: 'secret' });
    const url = new URL(inaturalistAuthorizeUrl(REDIRECT));
    expect(url.origin + url.pathname).toBe('https://www.inaturalist.org/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('app');
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('write');

    answerFetch(inaturalist);
    await connectInaturalist({ code: 'code', state: url.searchParams.get('state')! });
    expect(paths()).toEqual(['POST /oauth/token', 'GET /users/api_token', 'GET /v1/users/me']);
    const sent = calls[0]!.init!.body as URLSearchParams;
    expect(sent.get('grant_type')).toBe('authorization_code');
    expect(sent.get('redirect_uri')).toBe(REDIRECT);
    // The API takes the short-lived token as it is, without `Bearer`.
    expect(new Headers(calls[2]!.init!.headers).get('authorization')).toBe('jwt');

    const status = inaturalistStatus(translator(), REDIRECT);
    expect(status).toMatchObject({ connected: true, login: 'gardener', geoprivacy: 'obscured', clientSecretSet: true });
    expect(JSON.stringify(status)).not.toMatch(/secret"|access|jwt/);
  });

  it('refuses an authorization that did not start here, and one that was denied', async () => {
    saveInaturalistSettings({ clientId: 'app', clientSecret: 'secret' });
    inaturalistAuthorizeUrl(REDIRECT);
    answerFetch(inaturalist);
    await expect(connectInaturalist({ code: 'code', state: 'other' })).rejects.toMatchObject({
      key: 'errors.inaturalistState',
    });
    const state = new URL(inaturalistAuthorizeUrl(REDIRECT)).searchParams.get('state')!;
    await expect(connectInaturalist({ error: 'access_denied', state })).rejects.toMatchObject({
      key: 'errors.inaturalistDenied',
    });
    expect(calls).toHaveLength(0);
    expect(inaturalistStatus(translator(), REDIRECT).connected).toBe(false);
  });

  it('asks for credentials before sending anyone to iNaturalist', () => {
    expect(() => inaturalistAuthorizeUrl(REDIRECT)).toThrowError(
      expect.objectContaining({ key: 'errors.inaturalistCredentials' }),
    );
  });

  it('drops the tokens with another application, and keeps the privacy of positions', async () => {
    await connect();
    saveInaturalistSettings({ geoprivacy: 'private' });
    expect(inaturalistStatus(translator(), REDIRECT)).toMatchObject({ connected: true, geoprivacy: 'private' });
    saveInaturalistSettings({ clientId: 'other' });
    expect(inaturalistStatus(translator(), REDIRECT)).toMatchObject({
      connected: false,
      login: null,
      geoprivacy: 'private',
    });
  });

  it('keeps the API token between calls, and asks for a new one when iNaturalist refuses it', async () => {
    await connect();
    let refused = true;
    answerFetch((url, init) => {
      if (url.pathname === '/v1/taxa' && refused && !(refused = false)) return Response.json({}, { status: 401 });
      if (url.pathname === '/v1/taxa')
        return Response.json({ results: [{ id: 13094, name: 'Erithacus rubecula', rank: 'species' }] });
      return inaturalist(url, init);
    });
    expect(await inaturalistTaxon('Erithacus rubecula')).toBe(13094);
    expect(paths()).toEqual(['GET /v1/taxa', 'GET /users/api_token', 'GET /v1/taxa']);
    calls.length = 0;
    expect(await inaturalistTaxon('Erithacus rubecula')).toBe(13094);
    expect(paths()).toEqual(['GET /v1/taxa']);
  });

  it('ends the connection when iNaturalist no longer knows the access token', async () => {
    await connect();
    answerFetch(() => Response.json({}, { status: 401 }));
    await expect(inaturalistTaxon('Erithacus rubecula')).rejects.toMatchObject({
      key: 'errors.inaturalistReconnect',
    });
    const status = inaturalistStatus(translator(), REDIRECT);
    expect(status.connected).toBe(false);
    expect(status.lastError).toContain('iNaturalist');
    expect(readIntegration('inaturalist').config.accessToken).toBeUndefined();
  });
});

describe('iNaturalist sending', () => {
  it('creates the observation, then adds its photo', async () => {
    await connect();
    answerFetch(inaturalist);
    expect(await createInaturalistObservation(observation, [photo])).toBe(42);
    expect(paths()).toEqual(['POST /v1/observations', 'POST /v1/observation_photos']);
    expect(JSON.parse(calls[0]!.init!.body as string)).toEqual(observation);
    const form = calls[1]!.init!.body as FormData;
    expect(form.get('observation_photo[observation_id]')).toBe('42');
    expect((form.get('file') as File).type).toBe('image/jpeg');
  });

  it('takes the observation back when its photo is refused', async () => {
    await connect();
    answerFetch((url, init) =>
      url.pathname === '/v1/observation_photos'
        ? Response.json({ error: 'too large' }, { status: 422 })
        : inaturalist(url, init),
    );
    await expect(createInaturalistObservation(observation, [photo])).rejects.toMatchObject({
      key: 'errors.inaturalistApi',
      params: { status: 422 },
    });
    expect(paths()).toEqual(['POST /v1/observations', 'POST /v1/observation_photos', 'DELETE /v1/observations/42']);
  });

  it('adds a sound to an observation, as an M4A file', async () => {
    await connect();
    answerFetch(inaturalist);
    await addInaturalistSound(42, new Uint8Array([1, 2, 3]));
    expect(paths()).toEqual(['POST /v1/observation_sounds']);
    const form = calls[0]!.init!.body as FormData;
    expect(form.get('observation_sound[observation_id]')).toBe('42');
    expect((form.get('file') as File).type).toBe('audio/mp4');
  });

  it('lists the projects the account joined, page after page, without the collections', async () => {
    await connect();
    const pages = [
      {
        total_results: 3,
        results: [
          { id: 2, title: 'Garden birds', icon: 'x' },
          { id: 1, title: 'Bird Feeders' },
        ],
      },
      { total_results: 3, results: [{ id: 3, title: 'City birds' }] },
    ];
    answerFetch(url => Response.json(pages[Number(url.searchParams.get('page')) - 1]));
    expect(await inaturalistProjects()).toEqual([
      { id: 1, title: 'Bird Feeders' },
      { id: 3, title: 'City birds' },
      { id: 2, title: 'Garden birds' },
    ]);
    expect(paths()).toEqual(Array(2).fill('GET /v1/users/gardener/projects'));
    expect(calls[0]!.url.searchParams.get('project_type')).toBe('traditional');
  });

  it('adds an observation to a project, whose refusal says nothing against the connection', async () => {
    await connect();
    answerFetch(() => Response.json({ id: 9 }));
    await addToInaturalistProject(42, 13915);
    expect(paths()).toEqual(['POST /v1/project_observations']);
    expect(JSON.parse(calls[0]!.init!.body as string)).toEqual({ project_id: 13915, observation_id: 42 });

    answerFetch(() => Response.json({ error: 'refused' }, { status: 422 }));
    await expect(addToInaturalistProject(42, 13915)).rejects.toMatchObject({ params: { status: 422 } });
    expect(inaturalistStatus(translator(), REDIRECT).lastError).toBeNull();
  });

  it('keeps the default projects', () => {
    expect(inaturalistStatus(translator(), REDIRECT).projects).toEqual([]);
    const projects = [{ id: 13915, title: 'Bird Feeders' }];
    saveInaturalistSettings({ projects });
    saveInaturalistSettings({ geoprivacy: 'open' });
    expect(inaturalistStatus(translator(), REDIRECT).projects).toEqual(projects);
  });

  it('counts an observation already gone from iNaturalist as removed', async () => {
    await connect();
    answerFetch(() => Response.json({ error: 'not found' }, { status: 404 }));
    await expect(deleteInaturalistObservation(42)).resolves.toBeUndefined();
  });

  it('sends nothing once disconnected', async () => {
    await connect();
    disconnectInaturalist();
    answerFetch(inaturalist);
    await expect(createInaturalistObservation(observation, [photo])).rejects.toMatchObject({
      key: 'errors.inaturalistNotConnected',
    });
    expect(calls).toHaveLength(0);
  });
});

describe('what the settings show of the observations', () => {
  it('counts them all and names the latest, the newest first', () => {
    expect(sentObservations('en')).toEqual({ total: 0, latest: [] });

    seedSpecies();
    const species = useDrizzle().select().from(speciesTable).orderBy(asc(speciesTable.id)).limit(4).all();
    species.forEach(({ id }, index) =>
      useDrizzle()
        .insert(inaturalistObservationTable)
        .values({ observationId: 100 + index, speciesId: id, sentAt: new Date(index * 1000) })
        .run(),
    );
    const { total, latest } = sentObservations('fr');
    expect(total).toBe(4);
    expect(latest.map(item => item.name)).toEqual([3, 2, 1].map(index => species[index]!.frenchName));
    // Its visit is gone: no photo, the observation stays.
    expect(latest[0]).toMatchObject({ detectionId: null, url: inaturalistUrl(103) });
  });
});
