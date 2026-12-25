import { defineHandler, readValidatedBody } from 'nitro/h3';
import { accountLinkFormSchema, accountLinkPath, type NewAccountLink } from '../../../shared/utils/account-link';
import { publicOrigin } from '../../utils/integrations';

/** Creates an invitation or a password reset link (administrators). Its address is only given here. */
export default defineHandler(async (event): Promise<NewAccountLink> => {
  const { user } = await requireAdmin(event);
  const created = createAccountLink(await readValidatedBody(event, accountLinkFormSchema), user.id);
  if (!created) throw httpError(event, 404, 'errors.accountNotFound');
  const { link, token } = created;
  return { ...link, url: `${publicOrigin(event)}${accountLinkPath(link.kind, token)}` };
});
