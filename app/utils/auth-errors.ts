// Codes of better-auth errors, with the translation of each (`auth.errors.<code>`).
const CODES = ['INVALID_USERNAME_OR_PASSWORD', 'INVALID_PASSWORD', 'USERNAME_IS_ALREADY_TAKEN', 'BANNED_USER'];

export const authErrorMessage = (t: Translate, error: { code?: string; status?: number }) => {
  if (error.status === 429) return t('auth.errors.tooManyAttempts');
  return t(error.code && CODES.includes(error.code) ? `auth.errors.${error.code}` : 'auth.errors.failed');
};
