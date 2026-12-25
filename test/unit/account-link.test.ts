import { verifyPassword } from 'better-auth/crypto';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { accountLinkTable, accountTable, sessionTable, userTable } from '../../server/database/schema';
import {
  acceptInvitation,
  createAccountLink,
  deleteAccountLink,
  listAccountLinks,
  openAccountLink,
  resetPasswordWithLink,
} from '../../server/utils/account-link';
import { createAttemptLimit } from '../../server/utils/attempts';
import { useAuth } from '../../server/utils/auth';
import { useDrizzle } from '../../server/utils/drizzle';
import { changeRole } from '../../server/utils/roles';
import { accountLinkPath } from '../../shared/utils/account-link';
import type { Role } from '../../shared/utils/account';
import { emptyDatabase } from '../helpers';

const db = () => useDrizzle();
const HOUR = 3_600_000;
const later = (hours: number) => new Date(Date.now() + hours * HOUR);

const addUser = async (username: string, role: Role = 'observer') => {
  const { user } = await useAuth().api.createUser({
    body: { email: `${username}@oizo.test`, name: username, password: 'old-password', role, data: { username } },
  });
  return user.id;
};
const userNamed = (username: string) => db().select().from(userTable).where(eq(userTable.username, username)).get();
const passwordOf = (userId: string) =>
  db().select().from(accountTable).where(eq(accountTable.userId, userId)).get()!.password!;

let admin: string;
beforeEach(async () => {
  emptyDatabase();
  admin = await addUser('robin', 'admin');
});

const invite = (role: Role = 'observer') => createAccountLink({ kind: 'invitation', role }, admin)!;
const louise = { username: 'Louise', password: 'chosen-password' };

describe('invitation', () => {
  it.each(['admin', 'user', 'observer'] as const)('crée un compte %s, une seule fois', async role => {
    const { token } = invite(role);
    expect(openAccountLink('invitation', token)).toEqual({ kind: 'invitation', username: null, role });

    expect(await acceptInvitation(token, louise)).toBe(true);
    const user = userNamed('louise')!;
    expect(user).toMatchObject({ name: 'Louise', role, onboardedAt: null });
    expect(await verifyPassword({ hash: passwordOf(user.id), password: louise.password })).toBe(true);

    expect(openAccountLink('invitation', token)).toBeUndefined();
    expect(await acceptInvitation(token, { ...louise, username: 'other' })).toBe(false);
    expect(userNamed('other')).toBeUndefined();
  });

  it('ne crée qu’un compte quand deux demandes arrivent ensemble', async () => {
    const { token } = invite();
    const accepted = await Promise.all([
      acceptInvitation(token, louise),
      acceptInvitation(token, { ...louise, username: 'other' }),
    ]);
    expect(accepted.filter(Boolean)).toHaveLength(1);
    expect(db().select().from(userTable).all()).toHaveLength(2);
  });

  it('reste utilisable quand l’identifiant est déjà pris, quelle que soit sa casse', async () => {
    const { token } = invite();
    await expect(acceptInvitation(token, { ...louise, username: 'ROBIN' })).rejects.toMatchObject({
      body: { code: 'USERNAME_IS_ALREADY_TAKEN' },
    });
    expect(await acceptInvitation(token, louise)).toBe(true);
  });

  it('expire au bout de 7 jours, et disparaît alors de la liste', async () => {
    const { token } = invite();
    expect(openAccountLink('invitation', token, later(7 * 24 - 1))).toBeDefined();
    expect(openAccountLink('invitation', token, later(7 * 24 + 1))).toBeUndefined();
    expect(await acceptInvitation(token, louise, later(7 * 24 + 1))).toBe(false);
    expect(await listAccountLinks()).toHaveLength(1);
    expect(await listAccountLinks(later(7 * 24 + 1))).toEqual([]);
  });

  it('s’annule', async () => {
    const { token, link } = invite();
    expect(deleteAccountLink(link.id)).toBe(true);
    expect(deleteAccountLink(link.id)).toBe(false);
    expect(await acceptInvitation(token, louise)).toBe(false);
  });

  it('ne survit pas à l’administrateur qui l’a créée', () => {
    const { token } = invite();
    db().delete(userTable).where(eq(userTable.id, admin)).run();
    expect(openAccountLink('invitation', token)).toBeUndefined();
  });

  it('ne marche plus quand celui qui l’a créée n’est plus administrateur', async () => {
    await addUser('other', 'admin');
    const { token } = invite('admin');
    expect(changeRole(admin, 'user')).toBe('done');
    expect(await acceptInvitation(token, louise)).toBe(false);
  });

  it('ne garde pas le jeton, ni dans la base ni dans la liste', async () => {
    const { token } = invite();
    expect(JSON.stringify(db().select().from(accountLinkTable).all())).not.toContain(token);
    expect(JSON.stringify(await listAccountLinks())).not.toContain(token);
  });

  it('met le jeton dans le fragment de l’adresse, que le serveur ne reçoit pas', () => {
    const url = new URL(accountLinkPath('invitation', 'abc'), 'https://oizo.test');
    expect([url.pathname, url.search, url.hash]).toEqual(['/invite', '', '#abc']);
  });
});

describe('réinitialisation par lien', () => {
  it('change le mot de passe et ferme les sessions du compte, une seule fois', async () => {
    const id = await addUser('louise');
    for (const userId of [id, admin]) {
      const now = new Date();
      db()
        .insert(sessionTable)
        .values({ id: userId, userId, token: userId, expiresAt: later(1), createdAt: now, updatedAt: now })
        .run();
    }
    const { token } = createAccountLink({ kind: 'password_reset', userId: id }, admin)!;
    expect(openAccountLink('password_reset', token)?.username).toBe('louise');

    expect(await resetPasswordWithLink(token, 'new-password')).toBe('louise');
    expect(await verifyPassword({ hash: passwordOf(id), password: 'new-password' })).toBe(true);
    expect(await verifyPassword({ hash: passwordOf(admin), password: 'old-password' })).toBe(true);
    expect(
      db()
        .select()
        .from(sessionTable)
        .all()
        .map(session => session.userId),
    ).toEqual([admin]);

    expect(await resetPasswordWithLink(token, 'another-one')).toBeUndefined();
    expect(await verifyPassword({ hash: passwordOf(id), password: 'new-password' })).toBe(true);
  });

  it('expire au bout de 24 heures, et un nouveau lien remplace le précédent', async () => {
    const userId = await addUser('louise');
    const first = createAccountLink({ kind: 'password_reset', userId }, admin)!;
    const second = createAccountLink({ kind: 'password_reset', userId }, admin)!;
    expect(openAccountLink('password_reset', first.token)).toBeUndefined();
    expect(openAccountLink('password_reset', second.token, later(23))).toBeDefined();
    expect(await resetPasswordWithLink(second.token, 'new-password', later(25))).toBeUndefined();
  });

  it('ne se confond pas avec une invitation', async () => {
    const userId = await addUser('louise');
    const reset = createAccountLink({ kind: 'password_reset', userId }, admin)!;
    const invitation = invite();
    expect(await acceptInvitation(reset.token, { ...louise, username: 'other' })).toBe(false);
    expect(await resetPasswordWithLink(invitation.token, 'new-password')).toBeUndefined();
    expect(await listAccountLinks()).toHaveLength(2);
  });

  it('refuse un compte absent', () => {
    expect(createAccountLink({ kind: 'password_reset', userId: 'nobody' }, admin)).toBeUndefined();
  });
});

describe('limite des tentatives', () => {
  it('compte par adresse, et repart après la fenêtre', () => {
    const allowed = createAttemptLimit(2, 1000);
    expect([allowed('a', 0), allowed('a', 1), allowed('a', 2), allowed('b', 2)]).toEqual([true, true, false, true]);
    expect(allowed('a', 1000)).toBe(true);
  });
});
