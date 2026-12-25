import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { accountSchemas } from '../../../shared/utils/account';

/** Gives an account the password chosen from its reset link, and signs it out everywhere. */
export default defineHandler(async event => {
  limitAttempts(event);
  const { passwordSchema: password } = accountSchemas(translatorFor(event));
  const body = await readValidatedBody(event, z.object({ token: z.string().max(100), password }));

  const username = await resetPasswordWithLink(body.token, body.password);
  if (!username) throw httpError(event, 404, 'errors.accountLinkInvalid');
  return { username };
});
