import { eq } from 'drizzle-orm';
import { ADMIN_ROLE, type Role } from '../../shared/utils/account';
import { accountLinkTable, userTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { accountChanged } from './events';

/**
 * Gives an account another role, and tells its open tabs. The last administrator keeps theirs: the check and the
 * change are one synchronous transaction, so that two administrators cannot demote each other at once.
 */
export const changeRole = (userId: string, role: Role): 'done' | 'notFound' | 'lastAdmin' => {
  const result = useDrizzle().transaction(tx => {
    const user = tx.select({ role: userTable.role }).from(userTable).where(eq(userTable.id, userId)).get();
    if (!user) return 'notFound';
    if (user.role === ADMIN_ROLE && role !== ADMIN_ROLE) {
      const admins = tx
        .select({ id: userTable.id })
        .from(userTable)
        .where(eq(userTable.role, ADMIN_ROLE))
        .limit(2)
        .all();
      if (admins.length < 2) return 'lastAdmin';
    }
    tx.update(userTable).set({ role, updatedAt: new Date() }).where(eq(userTable.id, userId)).run();
    // The links it handed out as an administrator stop working.
    if (role !== ADMIN_ROLE) tx.delete(accountLinkTable).where(eq(accountLinkTable.createdBy, userId)).run();
    return 'done';
  });
  if (result === 'done') accountChanged(userId);
  return result;
};
