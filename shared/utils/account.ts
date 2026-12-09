import { z } from 'zod';
import type { Translate } from './locale';

export const ADMIN_ROLE = 'admin';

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

  // Account creation forms. The confirmation is only checked in the browser.
  const newAccountSchema = credentialsSchema
    .extend({ passwordConfirm: z.string(t('validation.confirmPassword')) })
    .refine(account => account.password === account.passwordConfirm, {
      message: t('validation.passwordMismatch'),
      path: ['passwordConfirm'],
    });

  return { usernameSchema, passwordSchema, credentialsSchema, newAccountSchema };
};

// better-auth requires a unique email per account: oizo does not ask for one, so we make up one that serves no purpose.
// (`crypto.randomUUID` does not exist in the browser over http outside localhost.)
export const placeholderEmail = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}@oizo.invalid`;
