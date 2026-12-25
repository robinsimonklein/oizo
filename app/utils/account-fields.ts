import type { AuthFormField } from '@nuxt/ui';

// Large, as is the button, for a thumb on a phone.
const SIZE = 'xl' as const;

const usernameField = (t: Translate) => ({
  name: 'username',
  type: 'text' as const,
  label: t('auth.username'),
  size: SIZE,
  autocomplete: 'username' as const,
  autocapitalize: 'none',
  autocorrect: 'off',
  spellcheck: false,
});

const newPasswordFields = (t: Translate): AuthFormField[] => [
  {
    name: 'password',
    type: 'password',
    label: t('auth.password'),
    size: SIZE,
    autocomplete: 'new-password',
    required: true,
  },
  {
    name: 'passwordConfirm',
    type: 'password',
    label: t('auth.confirmPassword'),
    size: SIZE,
    autocomplete: 'new-password',
    required: true,
  },
];

/** The fields of the forms that create an account (first launch, invitation). */
export const newAccountFields = (t: Translate): AuthFormField[] => [
  { ...usernameField(t), required: true },
  ...newPasswordFields(t),
];

/** The new password of an existing account, whose username is there for the browser's password manager to file it. */
export const resetPasswordFields = (t: Translate, username: string): AuthFormField[] => [
  { ...usernameField(t), defaultValue: username, readonly: true },
  ...newPasswordFields(t),
];
