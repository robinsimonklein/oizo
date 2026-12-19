import { readFile } from 'node:fs/promises';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import sharp from 'sharp';
import { detectionTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { detectionImagePath, fileExists } from './media-store';

/** Side a crop is measured at: about that of a species portrait on a 2× screen. */
const SIDE = 320;
/** Share of each edge left out: the bird is in the middle of its crop, the background around it. */
const EDGE = 0.15;
/**
 * Colorfulness from which an image counts as fully in color: a feeder camera's daylight photos measure 25 to 50, a
 * grey (infrared) one 0.
 */
const FULL_COLOR = 20;
/** Crops scored per run of the media task, for those copied before scores existed. */
const BATCH = 300;

/**
 * How good a crop is as a portrait of its bird, higher is better. It is its sharpness around the bird once brought to the
 * size a portrait is shown at: a small crop, enlarged, comes out soft, and so does a blurred bird. An image without color
 * (infrared at dusk) counts half.
 */
export const photoScore = async (image: Buffer) => {
  const inner = Math.round(SIDE * (1 - 2 * EDGE));
  const offset = Math.round(SIDE * EDGE);
  const { data, info } = await sharp(image)
    .resize(SIDE, SIDE, { fit: 'cover' })
    // After the resize: the middle of the resized image.
    .extract({ left: offset, top: offset, width: inner, height: inner })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const pixels = width * height;

  // Colorfulness after Hasler and Süsstrunk: the spread of the red-green and yellow-blue oppositions, and their mean.
  const grey = new Float32Array(pixels);
  let rg = 0;
  let rgSquares = 0;
  let yb = 0;
  let ybSquares = 0;
  for (let index = 0; index < pixels; index++) {
    const red = data[index * channels]!;
    const green = data[index * channels + 1]!;
    const blue = data[index * channels + 2]!;
    grey[index] = 0.299 * red + 0.587 * green + 0.114 * blue;
    const redGreen = red - green;
    const yellowBlue = (red + green) / 2 - blue;
    rg += redGreen;
    rgSquares += redGreen ** 2;
    yb += yellowBlue;
    ybSquares += yellowBlue ** 2;
  }
  const spread = (sum: number, squares: number) => Math.sqrt(Math.max(squares / pixels - (sum / pixels) ** 2, 0));
  const colorfulness = Math.hypot(spread(rg, rgSquares), spread(yb, ybSquares)) + (0.3 * Math.hypot(rg, yb)) / pixels;

  // Sharpness: the spread of the Laplacian, strong where the image has fine detail.
  let sum = 0;
  let squares = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const index = y * width + x;
      const value =
        4 * grey[index]! - grey[index - 1]! - grey[index + 1]! - grey[index - width]! - grey[index + width]!;
      sum += value;
      squares += value ** 2;
      count++;
    }
  }
  const sharpness = Math.sqrt(Math.max(squares / count - (sum / count) ** 2, 0));

  const color = 0.5 + 0.5 * Math.min(colorfulness / FULL_COLOR, 1);
  return Math.round(sharpness * color * 100) / 100;
};

/** The score of a detection's copied crop: 0 when there is none, or it cannot be read. */
export const cropScore = async (detectionId: string) => {
  const path = detectionImagePath(detectionId, 'crop.jpg');
  if (!fileExists(path)) return 0;
  return readFile(path!)
    .then(photoScore)
    .catch(() => 0);
};

/** Scores a batch of the crops copied before scores existed; the number scored. */
export const scoreCopiedPhotos = async (limit = BATCH) => {
  const db = useDrizzle();
  const pending = db
    .select({ id: detectionTable.id })
    .from(detectionTable)
    .where(and(isNotNull(detectionTable.mediaSavedAt), isNull(detectionTable.photoScore)))
    .limit(limit)
    .all();
  for (const { id } of pending) {
    db.update(detectionTable)
      .set({ photoScore: await cropScore(id) })
      .where(eq(detectionTable.id, id))
      .run();
  }
  return pending.length;
};
