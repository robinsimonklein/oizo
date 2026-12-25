import { defineHandler } from 'nitro/h3';

/** The invitations and password reset links that still work (administrators). */
export default defineHandler(async event => {
  await requireAdmin(event);
  return listAccountLinks();
});
