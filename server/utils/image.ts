import { createIPX, ipxFSStorage } from 'ipx';
import { useStorage } from 'nitro/storage';
import { mediaDir } from './media-store';

/** Served widths: outside them, the browser gets the nearest one, and the cache stays small. */
export const IMAGE_WIDTHS = [160, 320, 640, 960, 1280] as const;
const FORMATS = ['webp', 'avif', 'jpeg'] as const;
type ImageFormat = (typeof FORMATS)[number];

let ipx: ReturnType<typeof createIPX> | undefined;

/**
 * Resizes an image copied into storage (path relative to it), with IPX, without changing the original. The
 * result is kept in Nitro's cache (on disk, see `plugins/00.storage.ts`): an image is only reduced once per
 * size, including after a restart. Originals are immutable, so the key does not need to expire.
 */
export const resizeMedia = async (relativePath: string, width: number, format: ImageFormat) => {
  const cache = useStorage('cache');
  const key = `images:${relativePath.replaceAll('/', ':')}:${width}.${format}`;

  const cached = await cache.getItemRaw<Uint8Array>(key).catch(() => null);
  if (cached) return { data: Buffer.from(cached), format };

  ipx ??= createIPX({ storage: ipxFSStorage({ dir: mediaDir() }), maxAge: 31_536_000 });
  const { data, format: outputFormat } = await ipx(relativePath, { w: width, f: format, q: 75 }).process();
  const buffer = Buffer.from(data);
  await cache.setItemRaw(key, buffer).catch(() => {});
  return { data: buffer, format: outputFormat };
};

/** The requested width brought down to those served, or `null` without a valid request. */
export const pickWidth = (value: string | null) => {
  const wanted = Number(value);
  return Number.isFinite(wanted) && wanted > 0
    ? (IMAGE_WIDTHS.find(width => width >= wanted) ?? IMAGE_WIDTHS.at(-1)!)
    : null;
};

export const pickFormat = (value: string | null): ImageFormat | null =>
  (FORMATS as readonly string[]).includes(value ?? '') ? (value as ImageFormat) : null;
