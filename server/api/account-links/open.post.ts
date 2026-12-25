import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { ACCOUNT_LINK_KINDS } from '../../../shared/utils/account-link';

const bodySchema = z.object({ kind: z.enum(ACCOUNT_LINK_KINDS), token: z.string().max(100) });

/** What a link opens, without using it. A POST: the token stays out of the address, and so of the logs. */
export default defineHandler(async event => {
  limitAttempts(event);
  const { kind, token } = await readValidatedBody(event, bodySchema);
  const link = openAccountLink(kind, token);
  if (!link) throw httpError(event, 404, 'errors.accountLinkInvalid');
  return link;
});
