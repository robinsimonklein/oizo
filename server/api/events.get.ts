import { defineHandler, EventStream } from 'nitro/h3';
import { onAppEvent } from '../utils/events';

/** A comment is sent this often, so that no proxy closes a stream it believes idle (nginx: 60 s by default). */
const HEARTBEAT_MS = 25_000;

/**
 * The application's events, as server-sent events: one stream per browser tab. An event only says where something
 * changed (`shared/utils/events.ts`); the stream lives as long as the session that opened it.
 */
export default defineHandler(async event => {
  const { session, user } = await requireSession(event);
  const stream = new EventStream(event);
  const closed = () => {};

  const stop = onAppEvent(message => void stream.push(JSON.stringify(message)).catch(closed), user.id);
  const heartbeat = setInterval(async () => {
    // A revoked or expired session, or a removed account, ends the stream too.
    const current = await useAuth()
      .api.getSession({ headers: event.req.headers })
      .catch(() => null);
    if (current?.session.id !== session.id) return void stream.close().catch(closed);
    void stream.pushComment('ping').catch(closed);
  }, HEARTBEAT_MS);

  stream.onClosed(() => {
    stop();
    clearInterval(heartbeat);
  });
  return stream;
});
