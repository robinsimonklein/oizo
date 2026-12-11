import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { cropToBox, extraMoments, likeness, squareAround } from '../../server/utils/crop';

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

describe('autres images d’une détection', () => {
  const box: [number, number, number, number] = [0.4, 0.2, 0.1, 0.2];

  it('répartit les instants sur la détection, l’oiseau là où il a été vu en dernier', () => {
    // A 20 s detection, the snapshot at 2 s; the bird moved to (0.7, 0.8) at 8 s.
    const moments = extraMoments(
      box,
      2_000,
      [
        { x: 0.45, y: 0.4, at: 0 },
        { x: 0.7, y: 0.8, at: 8_000 },
      ],
      0,
      20_000,
    );

    expect(moments.map(moment => moment.at)).toEqual([5_000, 10_000, 15_000]);
    // At 5 s, the snapshot is the latest known position.
    expect(moments[0]!.box).toEqual(box);
    expect(moments[1]!.box.map(value => Number(value.toFixed(3)))).toEqual([0.65, 0.6, 0.1, 0.2]);
  });

  it('écarte les instants trop proches de l’instantané', () => {
    expect(extraMoments(box, 10_000, [{ x: 0.45, y: 0.4, at: 0 }], 0, 20_000).map(moment => moment.at)).toEqual([
      5_000, 15_000,
    ]);
  });

  it('n’en donne pas pour une détection courte, ni sans trajectoire', () => {
    expect(extraMoments(box, 0, [{ x: 0.45, y: 0.4, at: 0 }], 0, 3_000)).toEqual([]);
    expect(extraMoments(box, 0, [], 0, 20_000)).toEqual([]);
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
