import { eq } from 'drizzle-orm';
import { defineHandler } from 'nitro/h3';
import { userTable } from '../database/schema';

/** The account went through its first screen: it is not shown again. */
export default defineHandler(async event => {
  const { user } = await requireSession(event, { own: true });
  useDrizzle().update(userTable).set({ onboardedAt: new Date() }).where(eq(userTable.id, user.id)).run();
  return { ok: true };
});
