import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { accountSchemas } from '../../../shared/utils/account';

const errorCode = (error: unknown) => (error as { body?: { code?: string } }).body?.code;

/** Creates the account of an invitation, for whoever holds the link. Its role comes from the invitation alone. */
export default defineHandler(async event => {
  limitAttempts(event);
  const { credentialsSchema } = accountSchemas(translatorFor(event));
  const { token, ...credentials } = await readValidatedBody(
    event,
    credentialsSchema.extend({ token: z.string().max(100) }),
  );

  try {
    if (await acceptInvitation(token, credentials)) return { ok: true };
  } catch (error) {
    if (errorCode(error) !== 'USERNAME_IS_ALREADY_TAKEN') throw error;
    throw httpError(event, 409, 'auth.errors.USERNAME_IS_ALREADY_TAKEN');
  }
  throw httpError(event, 404, 'errors.accountLinkInvalid');
});
