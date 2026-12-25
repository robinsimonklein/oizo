import { adminAc, userAc } from 'better-auth/plugins/admin/access';

/**
 * What each role may do on better-auth's own administration routes, for its server and its client. The application's
 * rights are in `server/utils/session.ts`.
 */
export const roleAccess = { roles: { admin: adminAc, user: userAc, observer: userAc } };
