import sharp from 'sharp';
import type { Box } from '../../shared/utils/visit';
import { squareAround } from './crop';

// Whether two frames show the same thing around a bird: on its surroundings in grey, and on its own colors.

/** Side of the square two frames are compared on: around the bird, in grey, brought to a small size. */
export const PATCH = 32;

/** The pixels of such a square, normalized: neither the brightness nor the contrast counts. */
export const greyPatch = (pixels: Uint8Array) => {
  const values = Array.from(pixels);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const deviation = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length) || 1;
  return values.map(value => (value - mean) / deviation);
};

/** How alike two squares are: 1 for the same, around 0 for unrelated. */
export const patchLikeness = (a: number[], b: number[]) =>
  a.reduce((sum, value, index) => sum + value * b[index]!, 0) / a.length;

/** The square around a box of an image, to compare it with another frame. */
export const patchOf = async (image: Buffer, box: Box) => {
  const { width, height } = await sharp(image).metadata();
  if (!width || !height) throw new Error('Unreadable image');
  const pixels = await sharp(image)
    .extract(squareAround(box, width, height))
    .greyscale()
    .resize(PATCH, PATCH, { fit: 'fill' })
    .raw()
    .toBuffer();
  return greyPatch(pixels);
};

/** How alike two frames are around a box: 1 for the same, around 0 for unrelated. Exported for tests. */
export const likeness = async (a: Buffer, b: Buffer, box: Box) =>
  patchLikeness(...(await Promise.all([patchOf(a, box), patchOf(b, box)])));

// The colors inside the box, in a few levels per channel: the share of its pixels in each cell.
const LEVELS = 6;
const colorsOf = async (image: Buffer, [x, y, w, h]: Box) => {
  const { width, height } = await sharp(image).metadata();
  if (!width || !height) throw new Error('Unreadable image');
  const left = Math.min(Math.floor(x * width), width - 1);
  const top = Math.min(Math.floor(y * height), height - 1);
  const pixels = await sharp(image)
    .extract({
      left,
      top,
      width: Math.max(1, Math.min(Math.round(w * width), width - left)),
      height: Math.max(1, Math.min(Math.round(h * height), height - top)),
    })
    .resize(PATCH * 2, PATCH * 2, { fit: 'fill' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  // Each pixel shared between the two nearest levels of each channel: a flat color near the edge of a level, a little
  // brighter in one frame, does not change cell.
  const levels = (value: number) => {
    const position = (value * (LEVELS - 1)) / 255;
    const low = Math.min(Math.floor(position), LEVELS - 2);
    return [
      [low, low + 1 - position],
      [low + 1, position - low],
    ] as const;
  };
  const shares = new Array<number>(LEVELS ** 3).fill(0);
  const weight = 3 / pixels.length;
  for (let i = 0; i < pixels.length; i += 3) {
    const [red, green, blue] = [levels(pixels[i]!), levels(pixels[i + 1]!), levels(pixels[i + 2]!)];
    for (const [r, wr] of red)
      for (const [g, wg] of green)
        for (const [b, wb] of blue) shares[(r * LEVELS + g) * LEVELS + b]! += wr * wg * wb * weight;
  }
  return shares;
};

/**
 * Share of the colors of a box in one frame found again in the other, from 0 to 1: whether the bird is still in it,
 * wherever it moved within it. The likeness around the box cannot tell: the background, which does not move, makes
 * most of it, and a bird gone from a frame (blurred in flight, as bright as the grass behind it) can leave it above
 * 0.99. Its colors are missing. Exported for tests.
 */
export const colorLikeness = async (a: Buffer, b: Buffer, box: Box) => {
  const [first, second] = await Promise.all([colorsOf(a, box), colorsOf(b, box)]);
  return first.reduce((sum, share, index) => sum + Math.min(share, second[index]!), 0);
};
