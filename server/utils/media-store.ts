import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { useRuntimeConfig } from 'nitro/runtime-config';

/** The images of a detection, in the order they are copied. */
export const DETECTION_IMAGES = ['snapshot.jpg', 'crop.jpg', 'thumbnail.webp'] as const;
export type DetectionImage = (typeof DETECTION_IMAGES)[number];

/**
 * Folder of the media copied from Frigate. `OIZO_MEDIA_DIR` puts it on another volume than the database; otherwise it is
 * next to it, so in `/data` of the Docker image.
 */
export const mediaDir = () => {
  const { mediaDir: configured, dbFileName } = useRuntimeConfig() as { mediaDir?: string; dbFileName: string };
  return configured || join(dirname(dbFileName), 'media');
};

// Frigate identifiers start with the time (`1796747146.080924-l02m34`): the first six digits sort
// files into slices of about twelve days, without a giant folder.
const safeId = (id: string) => (/^[\w.-]+$/.test(id) ? id : null);

export const detectionImagePath = (id: string, image: DetectionImage) => {
  const safe = safeId(id);
  return safe && join(mediaDir(), 'detections', safe.slice(0, 6), `${safe}.${image}`);
};

export const clipPath = (visitId: number) => join(mediaDir(), 'clips', `${visitId}.mp4`);

/** Writes a response body to a file, never leaving a half-written file. */
export const saveResponse = async (response: Response, path: string) => {
  if (!response.body) throw new Error('Empty response');
  mkdirSync(dirname(path), { recursive: true });
  const partial = `${path}.part`;
  try {
    await pipeline(Readable.fromWeb(response.body as never), createWriteStream(partial));
    renameSync(partial, path);
  } catch (error) {
    rmSync(partial, { force: true });
    throw error;
  }
};

export const removeFile = (path: string | null) => path && rmSync(path, { force: true });

export const fileExists = (path: string | null) => !!path && existsSync(path);

/** Serves a file, with the byte ranges that video players (Safari especially) need. */
export const serveFile = (path: string, contentType: string, range: string | null, cacheControl: string) => {
  const size = statSync(path).size;
  const headers: Record<string, string> = {
    'content-type': contentType,
    'cache-control': cacheControl,
    'accept-ranges': 'bytes',
  };
  const match = range && /^bytes=(\d*)-(\d*)$/.exec(range);

  if (match && (match[1] || match[2])) {
    // `bytes=-N`: the last N bytes.
    const start = match[1] ? Number(match[1]) : Math.max(size - Number(match[2]), 0);
    const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    }
    return new Response(Readable.toWeb(createReadStream(path, { start, end })) as never, {
      status: 206,
      headers: {
        ...headers,
        'content-range': `bytes ${start}-${end}/${size}`,
        'content-length': String(end - start + 1),
      },
    });
  }
  return new Response(Readable.toWeb(createReadStream(path)) as never, {
    headers: { ...headers, 'content-length': String(size) },
  });
};

/** Size and number of files in the media folder. */
export const mediaUsage = () => {
  let size = 0;
  let files = 0;
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else {
        files++;
        size += statSync(path).size;
      }
    }
  };
  if (existsSync(mediaDir())) walk(mediaDir());
  return { size, files };
};
