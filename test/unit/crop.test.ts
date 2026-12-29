import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  cropToBox,
  previewFrame,
  previewImage,
  sceneFrame,
  sceneImage,
  squareAround,
  surroundings,
} from '../../server/utils/crop';
import { colorLikeness, likeness } from '../../server/utils/image-likeness';

describe('recadrage sur l’oiseau', () => {
  it('garde un carré serré autour de la boîte, avec une marge', () => {
    // 64×36 pixels on a 640×360 image: the longest side plus 15 % on each edge.
    expect(squareAround([0.5, 0.5, 0.1, 0.1], 640, 360)).toEqual({ left: 311, top: 157, width: 83, height: 83 });
  });

  it('ne descend pas sous une taille minimale', () => {
    expect(squareAround([0.5, 0.5, 0.01, 0.01], 640, 360)).toMatchObject({ width: 48, height: 48 });
  });

  it('reste dans l’image au bord', () => {
    expect(squareAround([0.95, 0.9, 0.05, 0.1], 640, 360)).toEqual({ left: 592, top: 312, width: 48, height: 48 });
    expect(squareAround([0, 0, 0.1, 0.1], 640, 360)).toMatchObject({ left: 0, top: 0 });
  });

  it('ne dépasse pas le petit côté de l’image', () => {
    expect(squareAround([0, 0, 1, 1], 640, 360)).toEqual({ left: 140, top: 0, width: 360, height: 360 });
  });

  it('découpe l’image', async () => {
    const image = await sharp({ create: { width: 640, height: 360, channels: 3, background: '#000' } })
      .jpeg()
      .toBuffer();
    const crop = await cropToBox(image, [0.5, 0.5, 0.1, 0.1]);
    expect(await sharp(crop).metadata()).toMatchObject({ format: 'jpeg', width: 83, height: 83 });
    expect(await sharp(await cropToBox(image, [0.5, 0.5, 0.1, 0.1], 40)).metadata()).toMatchObject({ height: 40 });
  });
});

describe('image of a link preview', () => {
  it('keeps the whole width of a 16:9 frame, cut to 1.91:1 around the bird', () => {
    // 1280×720: 672 pixels high, centered on a bird at the top, without leaving the image.
    expect(previewFrame([0.5, 0.4, 0.1, 0.1], 1280, 720)).toEqual({ left: 0, top: 0, width: 1280, height: 672 });
    expect(previewFrame([0.5, 0.9, 0.1, 0.1], 1280, 720)).toEqual({ left: 0, top: 48, width: 1280, height: 672 });
    expect(previewFrame(null, 1280, 720)).toEqual({ left: 0, top: 24, width: 1280, height: 672 });
  });

  it('keeps the bird in a 4:3 frame, and the whole height of a wider one', () => {
    expect(previewFrame([0.1, 0.7, 0.1, 0.1], 640, 480)).toEqual({ left: 0, top: 144, width: 640, height: 336 });
    expect(previewFrame([0.9, 0.5, 0.05, 0.1], 2400, 900)).toEqual({ left: 686, top: 0, width: 1714, height: 900 });
  });

  it('always has the size the page announces', async () => {
    for (const [width, height] of [
      [640, 360],
      [2560, 1440],
    ]) {
      const image = await sharp({ create: { width: width!, height: height!, channels: 3, background: '#4a6' } })
        .jpeg()
        .toBuffer();
      const preview = await previewImage(image, [0.5, 0.5, 0.1, 0.1]);
      expect(await sharp(preview).metadata()).toMatchObject({ format: 'jpeg', width: 1200, height: 630 });
    }
  });
});

describe('ressemblance de deux images autour de l’oiseau', () => {
  const frame = (left: number, scale = 1) =>
    sharp({ create: { width: 640 * scale, height: 360 * scale, channels: 3, background: '#808080' } })
      .composite([
        {
          input: { create: { width: 60 * scale, height: 60 * scale, channels: 3, background: '#203040' } },
          left: left * scale,
          top: 150 * scale,
        },
      ])
      .jpeg()
      .toBuffer();
  const box: [number, number, number, number] = [100 / 640, 150 / 360, 60 / 640, 60 / 360];

  it('reconnaît la même image à une autre résolution', async () => {
    expect(await likeness(await frame(100), await frame(100, 2), box)).toBeGreaterThan(0.95);
  });

  it('voit que l’oiseau a bougé', async () => {
    expect(await likeness(await frame(100), await frame(130, 2), box)).toBeLessThan(0.95);
  });
});

describe('couleurs de l’oiseau dans sa boîte', () => {
  // Sky and grass, and a bird as bright as the grass: in grey, it hardly shows.
  const scene = (bird: { left: number; top: number } | null, scale = 1) =>
    sharp({ create: { width: 640 * scale, height: 360 * scale, channels: 3, background: '#2e6b2e' } })
      .composite([
        {
          input: { create: { width: 640 * scale, height: 180 * scale, channels: 3, background: '#d8dde2' } },
          left: 0,
          top: 0,
        },
        ...(bird
          ? [
              {
                input: { create: { width: 40 * scale, height: 30 * scale, channels: 3, background: '#7d4428' } },
                left: bird.left * scale,
                top: bird.top * scale,
              },
            ]
          : []),
      ])
      .jpeg()
      .toBuffer();
  const box: [number, number, number, number] = [100 / 640, 160 / 360, 60 / 640, 60 / 360];

  it('retrouve l’oiseau à une autre résolution, même un peu déplacé dans sa boîte', async () => {
    const snapshot = await scene({ left: 110, top: 185 });
    expect(await colorLikeness(snapshot, await scene({ left: 110, top: 185 }, 2), box)).toBeGreaterThan(0.92);
    expect(await colorLikeness(snapshot, await scene({ left: 120, top: 185 }, 2), box)).toBeGreaterThan(0.92);
  });

  it('voit qu’il est parti, même quand le décor autour de lui est le même', async () => {
    const snapshot = await scene({ left: 110, top: 185 });
    const empty = await scene(null, 2);
    expect(await likeness(snapshot, empty, box)).toBeGreaterThan(0.95);
    expect(await colorLikeness(snapshot, empty, box)).toBeLessThan(0.8);
  });
});

describe('scene of a card', () => {
  it('shows the bird in the same share of the image, whatever its size', () => {
    expect(sceneFrame([0.45, 0.45, 0.1, 0.1], 1280, 720)).toMatchObject({ width: 624, height: 468 });
    expect(sceneFrame([0.4, 0.4, 0.2, 0.2], 1280, 720)).toEqual({ left: 328, top: 126, width: 624, height: 468 });
  });

  it('stays in the image, with the bird whole', () => {
    expect(sceneFrame([0.9, 0.85, 0.1, 0.15], 1280, 720)).toEqual({ left: 656, top: 252, width: 624, height: 468 });
    expect(sceneFrame([0.1, 0, 0.6, 1], 1280, 720)).toEqual({ left: 32, top: 0, width: 960, height: 720 });
  });

  it('comes closer to a distant bird', () => {
    expect(sceneFrame([0.5, 0.5, 0.05, 0.05], 1280, 720)).toMatchObject({ width: 341, height: 256 });
  });

  it('never goes beyond a narrow image', () => {
    expect(sceneFrame([0.2, 0.2, 0.6, 0.6], 360, 640)).toMatchObject({ left: 0, width: 360, height: 270 });
  });

  it('is a light image, not enlarged', async () => {
    const image = await sharp({ create: { width: 640, height: 360, channels: 3, background: '#484' } })
      .jpeg()
      .toBuffer();
    expect(await sharp(await sceneImage(image, [0.4, 0.4, 0.2, 0.2])).metadata()).toMatchObject({
      format: 'webp',
      width: 312,
      height: 234,
    });
  });
});

describe('surroundings of a bird, next to its close photo', () => {
  const image = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: '#648c46' } })
      .jpeg()
      .toBuffer();

  it('shows the bird in its scene at full size, never the whole image', async () => {
    const wide = await surroundings(await image(1280, 720), [0.45, 0.45, 0.1, 0.1], 0.25);
    expect(await sharp(wide!).metadata()).toMatchObject({ format: 'jpeg', width: 624, height: 468 });
  });

  it('is left out when the bird fills the image', async () => {
    expect(await surroundings(await image(1280, 720), [0.2, 0.05, 0.6, 0.9], 0.25)).toBeNull();
  });
});
