import { createHash, randomBytes } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { and, eq, gt, lte } from 'drizzle-orm';
import { placeholderEmail, roleOf } from '../../shared/utils/account';
import {
  type AccountLink,
  accountLinkExpiry,
  type AccountLinkForm,
  accountLinkFormSchema,
  type AccountLinkKind,
  INVITED_ROLE,
  type OpenedAccountLink,
} from '../../shared/utils/account-link';
import { accountLinkTable, accountTable, sessionTable, userTable } from '../database/schema';
import { useAuth } from './auth';
import { useDrizzle } from './drizzle';

type AccountLinkRow = typeof accountLinkTable.$inferSelect;

// The token is random enough for a plain hash: there is nothing to guess it from.
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const toAccountLink = ({ id, kind, role, label, userId, expiresAt }: AccountLinkRow): AccountLink => ({
  id,
  kind,
  role,
  label,
  userId,
  expiresAt: expiresAt.toISOString(),
});

/**
 * Creates a link, and gives its token, which is not kept. An account has one password reset link at a time: a new one
 * replaces it. Returns `undefined` when the account does not exist.
 */
export const createAccountLink = (form: AccountLinkForm, createdBy: string, now = new Date()) => {
  const wanted = accountLinkFormSchema.parse(form);
  // In hexadecimal: messaging apps can leave a final `-` or `_` out of the link they make.
  const token = randomBytes(24).toString('hex');
  const common = {
    tokenHash: hashToken(token),
    createdBy,
    createdAt: now,
    expiresAt: accountLinkExpiry(wanted.kind, now),
  };

  return useDrizzle().transaction(tx => {
    if (wanted.kind === 'invitation') {
      const { kind, role, label } = wanted;
      const row = tx
        .insert(accountLinkTable)
        .values({ ...common, kind, role, label: label || null })
        .returning()
        .get();
      return { link: toAccountLink(row), token };
    }
    const { kind, userId } = wanted;
    if (!tx.select({ id: userTable.id }).from(userTable).where(eq(userTable.id, userId)).get()) return;
    tx.delete(accountLinkTable).where(eq(accountLinkTable.userId, userId)).run();
    const row = tx
      .insert(accountLinkTable)
      .values({ ...common, kind, userId })
      .returning()
      .get();
    return { link: toAccountLink(row), token };
  });
};

/** The links that still work, the latest first. The expired ones are forgotten on the way. */
export const listAccountLinks = async (now = new Date()): Promise<AccountLink[]> => {
  const db = useDrizzle();
  db.delete(accountLinkTable).where(lte(accountLinkTable.expiresAt, now)).run();
  return (await db.query.accountLinkTable.findMany({ orderBy: { id: 'desc' } })).map(toAccountLink);
};

/** Cancels a link: it stops working at once. False when there is none (used meanwhile). */
export const deleteAccountLink = (id: number) =>
  !!useDrizzle().delete(accountLinkTable).where(eq(accountLinkTable.id, id)).returning().get();

const working = (kind: AccountLinkKind, token: string, now: Date) =>
  and(
    eq(accountLinkTable.kind, kind),
    eq(accountLinkTable.tokenHash, hashToken(token)),
    gt(accountLinkTable.expiresAt, now),
  );

/** What a link opens, or `undefined` when it does not work (any more). Looking does not use it. */
export const openAccountLink = (
  kind: AccountLinkKind,
  token: string,
  now = new Date(),
): OpenedAccountLink | undefined => {
  const row = useDrizzle()
    .select({ username: userTable.name, role: accountLinkTable.role })
    .from(accountLinkTable)
    .leftJoin(userTable, eq(userTable.id, accountLinkTable.userId))
    .where(working(kind, token, now))
    .get();
  return row && { kind, ...row };
};

/**
 * Creates the account of an invitation, with the role it was given. False when the link does not work. Taking the row
 * out is what uses the link, so that two requests at once cannot both have it; it is put back when the account cannot
 * be created (username already taken).
 */
export const acceptInvitation = async (
  token: string,
  { username, password }: { username: string; password: string },
  now = new Date(),
) => {
  const db = useDrizzle();
  const link = db
    .delete(accountLinkTable)
    .where(working('invitation', token, now))
    .returning()
    .get();
  if (!link) return false;
  try {
    // Without request headers, the `admin` plugin's server call does not require a session.
    await useAuth().api.createUser({
      body: {
        email: placeholderEmail(),
        name: username,
        password,
        role: roleOf(link.role ?? INVITED_ROLE),
        data: { username },
      },
    });
  } catch (error) {
    db.insert(accountLinkTable).values(link).run();
    throw error;
  }
  return true;
};

/**
 * Sets the password chosen from a reset link, and closes the account's sessions: the old password may have leaked.
 * Returns the account's username, or `undefined` when the link does not work.
 */
export const resetPasswordWithLink = async (token: string, password: string, now = new Date()) => {
  // Hashing is slow on purpose: not for a link that does not work.
  if (!openAccountLink('password_reset', token, now)) return;
  const hash = await hashPassword(password);

  return useDrizzle().transaction(tx => {
    const link = tx
      .delete(accountLinkTable)
      .where(working('password_reset', token, now))
      .returning()
      .get();
    if (!link?.userId) return;
    tx.update(accountTable)
      .set({ password: hash, updatedAt: now })
      .where(and(eq(accountTable.userId, link.userId), eq(accountTable.providerId, 'credential')))
      .run();
    tx.delete(sessionTable).where(eq(sessionTable.userId, link.userId)).run();
    return tx.select({ username: userTable.username }).from(userTable).where(eq(userTable.id, link.userId)).get()
      ?.username;
  });
};
