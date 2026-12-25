import type { H3Event } from 'nitro/h3';
import { ADMIN_ROLE, canEdit } from '../../shared/utils/account';
import { isWrite } from './request-guard';

/**
 * Reserves an API route for signed-in accounts. A route that writes is refused to observers, unless it says with `own`
 * that it only changes what belongs to the account itself (its
 * notifications, its shared links).
 */
export const requireSession = async (event: H3Event, { own = false } = {}) => {
  // Read from the database each time: a new role applies from the next request.
  const session = await useAuth().api.getSession({ headers: event.req.headers });
  if (!session) throw httpError(event, 401, 'errors.signInRequired');
  if (!own && isWrite(event.req.method) && !canEdit(session.user.role))
    throw httpError(event, 403, 'errors.observerReadOnly');
  return session;
};

/** Reserves an API route for administrators. */
export const requireAdmin = async (event: H3Event) => {
  const session = await requireSession(event);
  if (session.user.role !== ADMIN_ROLE) throw httpError(event, 403, 'errors.adminOnly');
  return session;
};
