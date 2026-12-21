// Codes of better-auth errors, with the translation of each (`auth.errors.<code>`).
const CODES = [
  'INVALID_USERNAME_OR_PASSWORD',
  'INVALID_PASSWORD',
  'USERNAME_IS_ALREADY_TAKEN',
  'BANNED_USER',
  'AUTHENTICATION_FAILED',
  'PASSKEY_NOT_FOUND',
  'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED',
];

// What the passkey client answers when the person closed the browser's window, or let it time out.
const DISMISSED = ['AUTH_CANCELLED', 'ERROR_CEREMONY_ABORTED', 'UNKNOWN_ERROR'];

export const authErrorMessage = (t: Translate, error: { code?: string; status?: number }) => {
  if (error.status === 429) return t('auth.errors.tooManyAttempts');
  return t(error.code && CODES.includes(error.code) ? `auth.errors.${error.code}` : 'auth.errors.failed');
};

/** True when a passkey request ended because the person gave it up: nothing to report. */
export const isPasskeyDismissed = (error: { code?: string; status?: number }) =>
  !!error.code && DISMISSED.includes(error.code);
