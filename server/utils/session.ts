import type { H3Event } from 'nitro/h3';
import { ADMIN_ROLE } from '../../shared/utils/account';

/** Reserves an API route for signed-in accounts. */
export const requireSession = async (event: H3Event) => {
  const session = await useAuth().api.getSession({ headers: event.req.headers });
  if (!session) throw httpError(event, 401, 'errors.signInRequired');
  return session;
};

/** Reserves an API route for administrators. */
export const requireAdmin = async (event: H3Event) => {
  const session = await requireSession(event);
  if (session.user.role !== ADMIN_ROLE) throw httpError(event, 403, 'errors.adminOnly');
  return session;
};
