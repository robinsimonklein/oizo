import { defineHandler, readValidatedBody } from 'nitro/h3';
import { siteShareSchema } from '../../../shared/utils/share';
import { linkSite, prepareSharePreview } from '../../utils/share';

/** Creates a read-only public link to a whole site. A visit's: `POST /api/visits/:id/share`. */
export default defineHandler(async event => {
  const { user } = await requireAdmin(event);

  const share = linkSite(await readValidatedBody(event, siteShareSchema), user.id);
  if (!share) throw httpError(event, 404, 'errors.siteNotFound');
  // Not awaited: the link is ready at once, its preview's image a few seconds later.
  void prepareSharePreview(share).catch(() => {});
  return { token: share.token };
});
