import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { H3Event } from 'nitro/h3';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionTable, userTable } from '../../server/database/schema';
import { useAuth } from '../../server/utils/auth';
import { useDrizzle } from '../../server/utils/drizzle';
import { onAppEvent } from '../../server/utils/events';
import { httpError } from '../../server/utils/i18n';
import * as params from '../../server/utils/params';
import { changeRole } from '../../server/utils/roles';
import { requireAdmin, requireSession } from '../../server/utils/session';
import { canEdit, placeholderEmail, type Role, roleOf } from '../../shared/utils/account';
import type { AppEvent } from '../../shared/utils/events';
import { receivesType } from '../../shared/utils/notification';
import { emptyDatabase } from '../helpers';

// What Nitro imports by itself in the routes.
for (const [name, value] of Object.entries({
  ...params,
  useAuth,
  useDrizzle,
  httpError,
  requireAdmin,
  requireSession,
}))
  vi.stubGlobal(name, value);

const PASSWORD = 'oizo-test-password';
const createAccount = async (username: string, role: Role) => {
  const { user } = await useAuth().api.createUser({
    body: { email: placeholderEmail(), name: username, password: PASSWORD, role, data: { username } },
  });
  return user.id;
};
/** The cookie of a new session. */
const signIn = async (username: string) => {
  const response = await useAuth().api.signInUsername({ body: { username, password: PASSWORD }, asResponse: true });
  return response.headers
    .getSetCookie()
    .map(cookie => cookie.split(';')[0])
    .join('; ');
};
const roleIn = (id: string) => useDrizzle().select().from(userTable).where(eq(userTable.id, id)).get()?.role;

beforeEach(() => {
  emptyDatabase();
  useDrizzle().delete(sessionTable).run();
});

describe('roles', () => {
  it('gives the rights of a role, and the fewest to one that is not known', () => {
    expect(['admin', 'user', 'observer', null, 'admin,observer'].map(roleOf)).toEqual([
      'admin',
      'user',
      'observer',
      'user',
      'observer',
    ]);
    expect(['admin', 'user', 'observer'].map(canEdit)).toEqual([true, true, false]);
  });

  it('reminds of the visits to review only those who may review them', () => {
    expect(['admin', 'user', 'observer'].map(role => receivesType('to_review', role))).toEqual([true, true, false]);
    expect(['admin', 'user', 'observer'].map(role => receivesType('health', role))).toEqual([true, false, false]);
    expect(receivesType('new_species', 'observer')).toBe(true);
  });

  it('changes, and tells the account alone', async () => {
    await createAccount('admin', 'admin');
    const id = await createAccount('robin', 'user');
    const own: AppEvent[] = [];
    const others: AppEvent[] = [];
    const stops = [onAppEvent(event => own.push(event), id), onAppEvent(event => others.push(event), 'other')];

    expect(changeRole(id, 'observer')).toBe('done');
    stops.forEach(stop => stop());

    expect(roleIn(id)).toBe('observer');
    expect(own).toEqual([{ type: 'account' }]);
    expect(others).toEqual([]);
    expect(changeRole('nobody', 'user')).toBe('notFound');
  });

  it('always keeps an administrator', async () => {
    const first = await createAccount('first', 'admin');
    const second = await createAccount('second', 'admin');

    expect(changeRole(first, 'user')).toBe('done');
    expect(changeRole(second, 'observer')).toBe('lastAdmin');
    expect(changeRole(second, 'admin')).toBe('done');
    expect(roleIn(second)).toBe('admin');
  });

  it('applies to the sessions already open', async () => {
    const id = await createAccount('robin', 'user');
    const cookie = await signIn('robin');
    const write = () =>
      requireSession(new H3Event(new Request('http://oizo.test/api/x', { method: 'POST', headers: { cookie } })));

    await expect(write()).resolves.toBeTruthy();
    changeRole(id, 'observer');
    await expect(write()).rejects.toMatchObject({ status: 403 });
  });

  it('cannot be changed through better-auth, which would not keep an administrator', async () => {
    const id = await createAccount('admin', 'admin');
    const cookie = await signIn('admin');
    for (const [path, body] of [
      ['set-role', { userId: id, role: 'user' }],
      ['update-user', { userId: id, data: { role: 'user' } }],
    ] as const) {
      const response = await useAuth().handler(
        new Request(`http://oizo.test/api/auth/admin/${path}`, {
          method: 'POST',
          headers: { cookie, origin: 'http://oizo.test', 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
      expect(response.status, path).toBe(404);
    }
    expect(roleIn(id)).toBe('admin');
  });
});

describe('routes that write', () => {
  const folder = join(process.cwd(), 'server/api');
  const routes = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.ts'));
  const writes = routes.flatMap(file => {
    const method = file.match(/\.(post|put|patch|delete)\.ts$/)?.[1]?.toUpperCase();
    return method ? [{ file, method }] : [];
  });

  /** What an observer changes: only what is its own. A new route is refused to it unless it is added here. */
  const OWN = [
    'notifications/preferences.put.ts',
    'notifications/subscription.delete.ts',
    'notifications/subscription.post.ts',
    'notifications/test.post.ts',
    'onboarding.post.ts',
    'shares/[id].delete.ts',
    'visits/[id]/favorite.put.ts',
    'visits/[id]/share.post.ts',
  ];
  /**
   * Open without an account: the first launch, refused as soon as an account exists, and what the holder of an
   * invitation or of a password reset link does.
   */
  const PUBLIC = [
    'setup.post.ts',
    'account-links/accept.post.ts',
    'account-links/open.post.ts',
    'account-links/reset.post.ts',
  ];

  const status = async (file: string, method: string, cookie = '') => {
    const { default: handler } = await import(join(folder, file));
    const event = new H3Event(new Request('http://oizo.test/api/x', { method, headers: { cookie } }));
    try {
      await handler(event);
      return 200;
    } catch (failure) {
      return (failure as { status?: number }).status ?? String(failure);
    }
  };

  it('says its method in its name, but for the two that handle it themselves', () => {
    const others = routes.filter(file => !/\.(get|post|put|patch|delete)\.ts$/.test(file));
    // better-auth's own routes, and the live view, which only relays the camera.
    expect(others.sort()).toEqual(['auth/[...all].ts', 'cameras/[id]/live.ts']);
  });

  it('are refused to an observer, except for what is its own', async () => {
    await createAccount('observer', 'observer');
    const cookie = await signIn('observer');

    const open: string[] = [];
    for (const { file, method } of writes) {
      if (PUBLIC.includes(file)) continue;
      expect(await status(file, method), `${file} signed out`).toBe(401);
      if ((await status(file, method, cookie)) !== 403) open.push(file);
    }
    expect(open.sort()).toEqual(OWN);
  }, 30_000);
});
