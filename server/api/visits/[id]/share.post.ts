import { defineHandler } from 'nitro/h3';
import { linkVisit, prepareSharePreview } from '../../../utils/share';

/** The read-only public link of a visit, made the first time it is shared (any account). */
export default defineHandler(async event => {
  const { user } = await requireSession(event, { own: true });

  const share = linkVisit(await routeId(event), user.id);
  if (!share) throw httpError(event, 404, 'errors.visitNotFound');
  // Not awaited: the link is ready at once, its preview's image a few seconds later.
  void prepareSharePreview(share).catch(() => {});
  return { token: share.token };
});
