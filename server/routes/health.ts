import { consola } from 'consola';
import { defineHandler } from 'nitro/h3';
import { userTable } from '../database/schema';
import { useDrizzle } from '../utils/drizzle';

/**
 * For Docker, a reverse proxy or a monitoring tool: the application answers and its database can be read. Open without
 * an account, so it says nothing more. Frigate, the broker and the cameras do not count: restarting Oizo would not
 * bring them back (their state is in Settings, System).
 */
export default defineHandler(event => {
  event.res.headers.set('cache-control', 'no-store');
  try {
    // A real table: `SELECT 1` would not read the file.
    useDrizzle().select({ id: userTable.id }).from(userTable).limit(1).all();
    return { status: 'ok' };
  } catch (error) {
    consola.withTag('health').error('The database cannot be read', error);
    event.res.status = 503;
    return { status: 'error' };
  }
});
