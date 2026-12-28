import { createServer, type Server } from 'node:http';
import sharp from 'sharp';
import { CAMERAS, FRIGATE_VERSION } from './env';

/** A sub-label Oizo wrote back to Frigate. */
export type SubLabelWrite = { id: string; subLabel: string; subLabelScore: number };

// A plain picture is enough: the stub model does not look at it.
const picture = (width: number, height: number, format: 'jpeg' | 'webp') =>
  sharp({ create: { width, height, channels: 3, background: { r: 96, g: 140, b: 72 } } })
    .toFormat(format)
    .toBuffer();

/**
 * Just enough of Frigate's HTTP API for Oizo (https://docs.frigate.video/integrations/api): its configuration and
 * version, the images of any event, an empty history and no recordings. Sub-labels written by Oizo are kept and
 * listed under `/__e2e/sub-labels`, for the tests to check what was (or was not) written back. `/__e2e/fps/<n>` sets
 * the frames per second of every camera: 0 makes them silent. `/__e2e/down/1` makes the whole API fail, until
 * `/__e2e/down/0`.
 */
export const startFakeFrigate = async (port: number) => {
  const writes: SubLabelWrite[] = [];
  let fps = 5;
  let down = false;
  const [jpeg, webp] = await Promise.all([picture(640, 480, 'jpeg'), picture(160, 120, 'webp')]);

  const server: Server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://frigate');
    const json = (body: unknown, status = 200) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    const image = (body: Buffer, type: string) => {
      response.writeHead(200, { 'content-type': type });
      response.end(body);
    };

    if (down && pathname.startsWith('/api/')) return json({ success: false }, 503);

    if (request.method === 'POST') {
      const outage = pathname.match(/^\/__e2e\/down\/([01])$/);
      if (outage) {
        down = outage[1] === '1';
        return json({ success: true });
      }
      const rate = pathname.match(/^\/__e2e\/fps\/(\d+)$/);
      if (rate) {
        fps = Number(rate[1]);
        return json({ success: true });
      }
      const subLabel = pathname.match(/^\/api\/events\/([^/]+)\/sub_label$/);
      if (!subLabel) return json({ success: false }, 404);
      let body = '';
      for await (const chunk of request) body += chunk;
      writes.push({ id: decodeURIComponent(subLabel[1]!), ...JSON.parse(body) });
      return json({ success: true });
    }

    if (pathname === '/api/config') {
      return json({ cameras: Object.fromEntries(CAMERAS.map(name => [name, { enabled: true }])) });
    }
    if (pathname === '/api/version') {
      response.writeHead(200, { 'content-type': 'text/plain' });
      return response.end(FRIGATE_VERSION);
    }
    if (pathname === '/api/stats') {
      return json({
        cpu_usages: { 'frigate.full_system': { cpu: '12.5', mem: '40.0' } },
        detectors: { cpu: { inference_speed: 42.1, pid: 1 } },
        cameras: Object.fromEntries(CAMERAS.map(name => [name, { camera_fps: fps, detection_fps: 0.4 }])),
        service: {
          uptime: 3600,
          version: FRIGATE_VERSION,
          storage: { '/media/frigate/recordings': { total: 1000, used: 250, free: 750, mount_type: 'ext4' } },
        },
      });
    }
    // History replayed on every connection: what the tests publish goes through MQTT only.
    if (pathname === '/api/events') return json([]);
    if (/^\/api\/[^/]+\/recordings$/.test(pathname)) return json([]);
    if (/^\/api\/events\/[^/]+\/snapshot\.jpg$/.test(pathname)) return image(jpeg, 'image/jpeg');
    if (/^\/api\/events\/[^/]+\/thumbnail\.webp$/.test(pathname)) return image(webp, 'image/webp');
    if (/^\/api\/[^/]+\/latest\.jpg$/.test(pathname)) return image(jpeg, 'image/jpeg');
    if (pathname === '/__e2e/sub-labels') return json(writes);

    json({ success: false, message: 'Not found' }, 404);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
};
