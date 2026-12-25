import { z } from 'zod';
import type { Translate } from './locale';

export const ADMIN_ROLE = 'admin';

/**
 * What an account may do, from the most to the least, as stored in `user.role`; each is named `roles.<role>.label` in
 * the interface.
 * - `admin` (Administrator): everything.
 * - `user` (Ornithologist): sees everything of the garden and corrects it: species, visits, portraits…
 * - `observer` (Observer): sees it and shares visits, and only changes what is its own (notifications, password, passkeys…).
 */
export const ROLES = [ADMIN_ROLE, 'user', 'observer'] as const;
export type Role = (typeof ROLES)[number];
/** The role of an account created without one. */
export const DEFAULT_ROLE: Role = 'user';

export const roleSchema = z.enum(ROLES);

/** The role stored on an account; one that is not known gives the fewest rights. */
export const roleOf = (stored: string | null | undefined): Role =>
  stored ? (roleSchema.safeParse(stored).data ?? 'observer') : DEFAULT_ROLE;

/** Whether an account may change what every account sees (visits, species, portraits…). */
export const canEdit = (stored: string | null | undefined) => roleOf(stored) !== 'observer';

export const PASSWORD_MIN_LENGTH = 8;

/** The validation of accounts' fields, with messages in the language of `t`. */
export const accountSchemas = (t: Translate) => {
  // Same rules as better-auth's `username` plugin.
  const usernameSchema = z
    .string()
    .min(3, t('validation.minLength', { count: 3 }))
    .max(30, t('validation.maxLength', { count: 30 }))
    .regex(/^[a-zA-Z0-9_.]+$/, t('validation.username'));

  const passwordSchema = z
    .string()
    .min(PASSWORD_MIN_LENGTH, t('validation.minLength', { count: PASSWORD_MIN_LENGTH }))
    .max(128, t('validation.maxLength', { count: 128 }));

  const credentialsSchema = z.object({ username: usernameSchema, password: passwordSchema });

  // Forms that choose a password, twice. The confirmation is only checked in the browser.
  const confirmation = { passwordConfirm: z.string(t('validation.confirmPassword')) };
  const confirmed = (form: { password: string; passwordConfirm: string }) => form.password === form.passwordConfirm;
  const mismatch = { message: t('validation.passwordMismatch'), path: ['passwordConfirm'] };
  const newAccountSchema = credentialsSchema.extend(confirmation).refine(confirmed, mismatch);
  const newPasswordSchema = z.object({ password: passwordSchema, ...confirmation }).refine(confirmed, mismatch);

  return { usernameSchema, passwordSchema, credentialsSchema, newAccountSchema, newPasswordSchema };
};

// better-auth requires a unique email per account: oizo does not ask for one, so we make up one that serves no purpose.
// (`crypto.randomUUID` does not exist in the browser over http outside localhost.)
export const placeholderEmail = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}@oizo.invalid`;
