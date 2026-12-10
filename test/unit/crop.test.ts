import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { cropToBox, squareAround } from '../../server/utils/crop';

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
