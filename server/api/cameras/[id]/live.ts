import { consola } from 'consola';
import { defineWebSocketHandler } from 'nitro/h3';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { liveStreamUrl } from '../../../utils/live';
import {
  isLiveRequest,
  LIVE_SESSION_CHECK_MS,
  MAX_LIVE_BUFFERED,
  MAX_LIVE_PENDING,
  releaseLive,
  reserveLive,
} from '../../../utils/live-peers';
import { isForeignOrigin } from '../../../utils/request-guard';

const logger = consola.withTag('live');

type LiveContext = {
  url: string;
  userId: string;
  sessionId: string;
  reserved?: boolean;
  released?: boolean;
  upstream?: WebSocket;
  pending?: string[];
  timer?: ReturnType<typeof setInterval>;
};

const release = (context: LiveContext) => {
  if (context.released) return;
  context.released = true;
  clearInterval(context.timer);
  context.upstream?.close();
  if (context.reserved) releaseLive(context.userId);
};

/**
 * A camera's live view: relays go2rtc's MSE websocket (served by Frigate). The browser receives the camera's H.264
 * stream as is, in fMP4, without ever reaching Frigate. The connection lives only as long as the session that opened
 * it, and is closed when the browser stops reading.
 */
export default defineWebSocketHandler({
  async upgrade(request) {
    // Browsers always send `Origin` on a websocket: a page of another origin cannot reuse the session cookie.
    const origin = request.headers.get('origin');
    if (origin && isForeignOrigin(origin, request.headers, String(useRuntimeConfig().authUrl ?? '')))
      return new Response('Cross-origin request refused.', { status: 403 });

    const session = await useAuth().api.getSession({ headers: request.headers });
    if (!session) return new Response('Sign-in required.', { status: 401 });

    const id = idSchema.safeParse(new URL(request.url).pathname.split('/').at(-2));
    const camera = id.success && (await useDrizzle().query.cameraTable.findFirst({ where: { id: id.data } }));
    const url = camera && liveStreamUrl(getSettings().frigateUrl, camera.frigateName);
    if (!url) return new Response('Camera or Frigate not found.', { status: 404 });

    const context: LiveContext = { url, userId: session.user.id, sessionId: session.session.id };
    return { context };
  },

  open(peer) {
    const context = peer.context as unknown as LiveContext;
    // Each live view holds its own go2rtc connection: their number is bounded.
    if (!reserveLive(context.userId)) {
      context.released = true;
      peer.close(4429, 'Too many live views');
      return;
    }
    context.reserved = true;
    const upstream = new WebSocket(context.url);
    upstream.binaryType = 'arraybuffer';
    // What the browser sends before go2rtc answers (the list of its codecs) waits for the connection to open.
    const pending: string[] = [];
    upstream.onopen = () => pending.splice(0).forEach(data => upstream.send(data));
    upstream.onmessage = event => {
      // A browser that stops reading would make the server hold the stream in memory.
      if (peer.bufferedAmount > MAX_LIVE_BUFFERED) {
        logger.warn('live view not read, closed');
        release(context);
        peer.terminate();
        return;
      }
      peer.send(event.data);
    };
    upstream.onerror = () => logger.warn('go2rtc unreachable');
    upstream.onclose = () => peer.close();
    context.upstream = upstream;
    context.pending = pending;

    // A revoked or expired session, or a removed account, ends the live view too.
    context.timer = setInterval(async () => {
      const session = await useAuth()
        .api.getSession({ headers: peer.request.headers })
        .catch(() => null);
      if (session?.session.id === context.sessionId) return;
      release(context);
      peer.close(4401, 'Session ended');
    }, LIVE_SESSION_CHECK_MS);
  },

  message(peer, message) {
    const context = peer.context as unknown as LiveContext;
    const data = message.text();
    // Only the codec request goes to go2rtc.
    if (!isLiveRequest(data)) return;
    if (context.upstream?.readyState === WebSocket.OPEN) context.upstream.send(data);
    else if ((context.pending?.length ?? 0) < MAX_LIVE_PENDING) context.pending?.push(data);
  },

  close(peer) {
    release(peer.context as unknown as LiveContext);
  },

  error(peer) {
    release(peer.context as unknown as LiveContext);
  },
});
