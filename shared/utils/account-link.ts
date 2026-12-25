import { z } from 'zod';
import { type Role, roleSchema } from './account';

/** The links an administrator hands to someone: to create an account, or to choose a new password. */
export const ACCOUNT_LINK_KINDS = ['invitation', 'password_reset'] as const;
export type AccountLinkKind = (typeof ACCOUNT_LINK_KINDS)[number];

/** How long each one works, in hours: a password reset opens an account that already exists, so it is shorter. */
const LIFETIME_HOURS: Record<AccountLinkKind, number> = { invitation: 7 * 24, password_reset: 24 };

export const accountLinkExpiry = (kind: AccountLinkKind, now = new Date()) =>
  new Date(now.getTime() + LIFETIME_HOURS[kind] * 3_600_000);

const PAGES: Record<AccountLinkKind, string> = { invitation: '/invite', password_reset: '/reset-password' };

/**
 * The address of a link. The token is in the fragment, which browsers send neither to the server nor in `Referer`: it
 * stays out of the logs of the proxies on the way.
 */
export const accountLinkPath = (kind: AccountLinkKind, token: string) => `${PAGES[kind]}#${token}`;

/** The role proposed first: the fewest rights, since more can be given at any time. */
export const INVITED_ROLE: Role = 'observer';

export const LINK_LABEL_MAX_LENGTH = 40;

/** What an administrator asks for. */
export const accountLinkFormSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('invitation'),
    role: roleSchema,
    label: z.string().trim().max(LINK_LABEL_MAX_LENGTH).optional(),
  }),
  z.object({ kind: z.literal('password_reset'), userId: z.string().min(1) }),
]);
export type AccountLinkForm = z.input<typeof accountLinkFormSchema>;

/** A link that was not used yet, as administrators see it. */
export type AccountLink = {
  id: number;
  kind: AccountLinkKind;
  role: Role | null;
  label: string | null;
  userId: string | null;
  /** ISO date. */
  expiresAt: string;
};

/** A new link, with its address: given once, only its hash is kept. */
export type NewAccountLink = AccountLink & { url: string };

/** What the page of a link says to whoever opens it. */
export type OpenedAccountLink = { kind: AccountLinkKind; username: string | null; role: Role | null };

/** What `AccountLinkModal` is opened for. */
export type AccountLinkTarget =
  { kind: 'invitation' } | { kind: 'password_reset'; account: { id: string; name: string } };
