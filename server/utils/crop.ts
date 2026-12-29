import sharp from 'sharp';
import { PREVIEW_IMAGE } from '../../shared/utils/share';
import type { Box } from '../../shared/utils/visit';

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
export const cropToBox = async (image: Buffer, box: Box, height?: number, margin?: number) => {
  const { width, height: imageHeight } = await sharp(image).metadata();
  if (!width || !imageHeight) throw new Error('Unreadable image');

  const cropped = sharp(image).extract(squareAround(box, width, imageHeight, margin));
  return (height ? cropped.resize({ height, withoutEnlargement: true }) : cropped).jpeg({ quality: 90 }).toBuffer();
};

/**
 * The largest frame of an image in the proportions of a link's preview (`PREVIEW_IMAGE`), centered on the bird as far
 * as the image allows, or on the image without a box: platforms crop a wider image in its middle, and could cut it off.
 */
export const previewFrame = (box: Box | null, width: number, height: number) => {
  const ratio = PREVIEW_IMAGE.width / PREVIEW_IMAGE.height;
  const frameWidth = Math.min(width, Math.round(height * ratio));
  const frameHeight = Math.min(height, Math.round(width / ratio));
  const [x, y, w, h] = box ?? [0, 0, 1, 1];
  const clamp = (value: number, max: number) => Math.min(Math.max(Math.round(value), 0), max);
  return {
    left: clamp((x + w / 2) * width - frameWidth / 2, width - frameWidth),
    top: clamp((y + h / 2) * height - frameHeight / 2, height - frameHeight),
    width: frameWidth,
    height: frameHeight,
  };
};

/**
 * A detection's image framed for a link's preview: always `PREVIEW_IMAGE`'s size, so the page can announce it, and a
 * JPEG of good quality, which every platform reads, light enough for those that refuse heavy images.
 */
export const previewImage = async (image: Buffer, box: Box | null) => {
  const { width, height } = await sharp(image).metadata();
  if (!width || !height) throw new Error('Unreadable image');

  return sharp(image)
    .extract(previewFrame(box, width, height))
    .resize(PREVIEW_IMAGE.width, PREVIEW_IMAGE.height, { fit: 'fill' })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();
};

/** Height of a scene, as a share of the image's: the bird with what it is on, without the whole garden. */
const SCENE_SHARE = 0.65;
/** A scene's height in bird's longest sides: closer to a distant bird, never cutting one right in front of the camera. */
const SCENE_BIRDS = [1.5, 4] as const;

/**
 * The 4:3 frame that shows a bird in its surroundings, centered on it as far as the image allows. The same share of the
 * image for most birds, so that cards side by side show the same place at the same scale.
 */
export const sceneFrame = ([x, y, w, h]: Box, width: number, height: number) => {
  const bird = Math.max(w * width, h * height);
  const wanted = Math.min(Math.max(height * SCENE_SHARE, bird * SCENE_BIRDS[0]), bird * SCENE_BIRDS[1]);
  const frameHeight = Math.round(Math.min(height, (width * 3) / 4, Math.max(MIN_SIDE, wanted)));
  const frameWidth = Math.min(width, Math.round((frameHeight * 4) / 3));
  const clamp = (value: number, max: number) => Math.min(Math.max(Math.round(value), 0), max);
  return {
    left: clamp((x + w / 2) * width - frameWidth / 2, width - frameWidth),
    top: clamp((y + h / 2) * height - frameHeight / 2, height - frameHeight),
    width: frameWidth,
    height: frameHeight,
  };
};

/** A scene this much taller than the close crop shows something more. */
const WIDER = 1.3;

/**
 * An image's scene (`sceneFrame`) at its full size, as a JPEG, next to a crop with this margin; nothing when the bird
 * fills the image so much that both would show the same. Never the whole image: it may show the house.
 */
export const surroundings = async (image: Buffer, box: Box, margin: number) => {
  const { width, height } = await sharp(image).metadata();
  if (!width || !height) throw new Error('Unreadable image');
  const frame = sceneFrame(box, width, height);
  if (frame.height < squareAround(box, width, height, margin).height * WIDER) return null;
  return sharp(image).extract(frame).jpeg({ quality: 90 }).toBuffer();
};

/** A detection's image framed as a scene (`sceneFrame`), light enough for a card. */
export const sceneImage = async (image: Buffer, box: Box) => {
  const { width, height } = await sharp(image).metadata();
  if (!width || !height) throw new Error('Unreadable image');

  return sharp(image)
    .extract(sceneFrame(box, width, height))
    .resize({ width: 640, withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
};

export const validBox = (box: Box) => box.every(value => value >= 0 && value <= 1) && box[2] > 0 && box[3] > 0;
