import { consola } from 'consola';
import { defineWebSocketHandler } from 'nitro/h3';
import { liveStreamUrl } from '../../../utils/live';

const logger = consola.withTag('live');

/**
 * A camera's live view: relays go2rtc's MSE websocket (served by Frigate). The browser receives the camera's H.264
 * stream as is, in fMP4, without ever reaching Frigate.
 */
export default defineWebSocketHandler({
  async upgrade(request) {
    const session = await useAuth().api.getSession({ headers: request.headers });
    if (!session) return new Response('Sign-in required.', { status: 401 });

    const id = Number(new URL(request.url).pathname.split('/').at(-2)) || 0;
    const camera = await useDrizzle().query.cameraTable.findFirst({ where: { id } });
    const url = camera && liveStreamUrl(getSettings().frigateUrl, camera.frigateName);
    if (!url) return new Response('Camera or Frigate not found.', { status: 404 });

    return { context: { url } };
  },

  open(peer) {
    const upstream = new WebSocket(String(peer.context.url));
    upstream.binaryType = 'arraybuffer';
    // What the browser sends before go2rtc answers (the list of its codecs) waits for the connection to open.
    const pending: (string | ArrayBuffer)[] = [];
    upstream.onopen = () => pending.splice(0).forEach(data => upstream.send(data));
    upstream.onmessage = event => peer.send(event.data);
    upstream.onerror = () => logger.warn('go2rtc unreachable');
    upstream.onclose = () => peer.close();
    peer.context.upstream = upstream;
    peer.context.pending = pending;
  },

  message(peer, message) {
    const upstream = peer.context.upstream as WebSocket | undefined;
    const data = message.text();
    if (upstream?.readyState === WebSocket.OPEN) upstream.send(data);
    else (peer.context.pending as string[] | undefined)?.push(data);
  },

  close(peer) {
    (peer.context.upstream as WebSocket | undefined)?.close();
  },
});
