import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { favoriteChanged } from '../../../utils/events';
import { setFavorite } from '../../../utils/favorites';

const bodySchema = z.object({ favorite: z.boolean() });

/** Marks a visit as a favorite of the account, or no longer: no other account sees it. */
export default defineHandler(async event => {
  const { user } = await requireSession(event, { own: true });

  const body = await readValidatedBody(event, bodySchema);

  const id = await routeId(event);
  if (!setFavorite(user.id, id, body.favorite)) {
    throw httpError(event, 404, 'errors.visitNotFound');
  }
  favoriteChanged(user.id, id);
  return { ok: true };
});
