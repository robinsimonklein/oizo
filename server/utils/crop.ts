import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { z } from 'zod';
import { detectionTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { frigateEndpoint } from './frigate';

/** A bird's box in Frigate's snapshot, relative to the image: x, y, width, height, between 0 and 1. */
export type Box = [number, number, number, number];

/** Margin kept around the bird on each side, as a share of its longest side: the model saw birds with some background. */
const MARGIN = 0.15;
/** Smallest crop, in pixels: below it, a tiny box would give the model too little to look at. */
const MIN_SIDE = 48;

/**
 * The square around a box, in pixels of an image of the given size. Frigate's own crop is at least 300 pixels wide,
 * which on a 640×360 detection stream is half the image: with several birds side by side, each would be identified on
 * the same picture. This one stays close to its bird.
 */
export const squareAround = ([x, y, w, h]: Box, width: number, height: number, margin = MARGIN) => {
  const side = Math.round(
    Math.min(width, height, Math.max(MIN_SIDE, Math.max(w * width, h * height) * (1 + 2 * margin))),
  );
  const clamp = (value: number, max: number) => Math.min(Math.max(Math.round(value), 0), Math.max(max, 0));
  return {
    left: clamp((x + w / 2) * width - side / 2, width - side),
    top: clamp((y + h / 2) * height - side / 2, height - side),
    width: side,
    height: side,
  };
};

/** Crops an image on a bird's box, as a JPEG, optionally brought down to a height. */
export const cropToBox = async (image: Buffer, box: Box, height?: number) => {
  const { width, height: imageHeight } = await sharp(image).metadata();
  if (!width || !imageHeight) throw new Error('Unreadable image');

  const cropped = sharp(image).extract(squareAround(box, width, imageHeight));
  return (height ? cropped.resize({ height, withoutEnlargement: true }) : cropped).jpeg({ quality: 90 }).toBuffer();
};

const eventSchema = z.object({
  data: z.object({ box: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullish() }).nullish(),
});

const validBox = (box: Box) => box.every(value => value >= 0 && value <= 1) && box[2] > 0 && box[3] > 0;

/**
 * The bird's box in its snapshot, read from Frigate (`data.box` of the event) once, then kept with the detection.
 * `undefined` when Frigate cannot be reached, `null` when it gives none.
 */
export const detectionBox = async (
  frigateUrl: string,
  detection: { id: string; box: Box | null },
): Promise<Box | null | undefined> => {
  if (detection.box) return detection.box;

  const url = frigateEndpoint(frigateUrl, `api/events/${encodeURIComponent(detection.id)}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!response) return undefined;
  if (!response.ok) return null;

  const event = eventSchema.safeParse(await response.json().catch(() => null));
  const box = event.success ? event.data.data?.box : null;
  if (!box || !validBox(box)) return null;

  useDrizzle().update(detectionTable).set({ box }).where(eq(detectionTable.id, detection.id)).run();
  return box;
};

/** Frigate's snapshot path for a detection's image: the clean full frame when we crop it ourselves. */
export const snapshotPath = (id: string, box: Box | null, height?: number) => {
  const params = box
    ? new URLSearchParams({ bbox: '0', timestamp: '0' })
    : new URLSearchParams({ crop: '1', ...(height && { height: String(height) }) });
  return `api/events/${encodeURIComponent(id)}/snapshot.jpg?${params}`;
};

/**
 * The image of a detection cropped on its bird: Frigate's clean snapshot cropped on the box, or Frigate's own crop
 * without a box. `null` when Frigate cannot be reached, otherwise the response, whose body is replaced by the crop.
 */
export const fetchBirdImage = async (
  frigateUrl: string,
  id: string,
  box: Box | null,
  { height, timeout = 30_000 }: { height?: number; timeout?: number } = {},
) => {
  const response = await fetch(frigateEndpoint(frigateUrl, snapshotPath(id, box, height)), {
    signal: AbortSignal.timeout(timeout),
  }).catch(() => null);
  if (!response?.ok || !box) return response;

  const crop = await cropToBox(Buffer.from(await response.arrayBuffer()), box, height);
  return new Response(new Uint8Array(crop), { headers: { 'content-type': 'image/jpeg' } });
};
