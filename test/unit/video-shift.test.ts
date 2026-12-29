import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { beforeEach, describe, expect, it } from 'vitest';
import { detectionTable, visitTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { clipPath, detectionImagePath } from '../../server/utils/media-store';
import { measureVideoShifts, shiftFrom } from '../../server/utils/video-shift';
import { birdPosition } from '../../shared/utils/visit';
import { at, detection, emptyDatabase } from '../helpers';

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('shift of a video', () => {
  const frames = (...likeness: number[]) => likeness.map((value, index) => ({ shift: index * 100, likeness: value }));

  it('is where the snapshot is found', () => {
    expect(shiftFrom(frames(0.5, 0.6, 0.99, 0.985, 0.7))).toBe(250);
  });

  it('is unknown without a frame alike, with a bird that stood still, or at the edge', () => {
    expect(shiftFrom([])).toBeNull();
    expect(shiftFrom(frames(0.5, 0.94, 0.5))).toBeNull();
    expect(shiftFrom(frames(0.5, 0.99, 0.99, 0.99, 0.99, 0.99, 0.5))).toBeNull();
    expect(shiftFrom(frames(0.99, 0.8, 0.5))).toBeNull();
  });

  it('moves a bird in the video', () => {
    const from = at(0).getTime();
    expect(birdPosition([], from, { videoShift: -500 }, at(3).toISOString())).toBe(2.5);
  });
});

describe.runIf(hasFfmpeg)('measured on a video', () => {
  beforeEach(emptyDatabase);

  // A bird (a dark square with a light corner) crossing a 320×180 scene, 16 pixels per tenth of a second.
  const scene = (tenth: number) => {
    const left = Math.min(Math.max((tenth - 20) * 16, 0), 280);
    return sharp({ create: { width: 320, height: 180, channels: 3, background: '#7a9' } })
      .composite([
        { input: { create: { width: 32, height: 32, channels: 3, background: '#222' } }, left, top: 70 },
        { input: { create: { width: 12, height: 12, channels: 3, background: '#fe6' } }, left, top: 70 },
      ])
      .png()
      .toBuffer();
  };

  it('finds how far a bird is from its video, and gives it to those that cannot be measured', async () => {
    ingestDetection(detection('moving', 0, 4));
    ingestDetection(detection('no-photo', 1, 4, { hasSnapshot: false }));
    const db = useDrizzle();
    const visit = db.select().from(visitTable).get()!;

    const dir = mkdtempSync(join(tmpdir(), 'oizo-test-'));
    for (let tenth = 0; tenth < 60; tenth++)
      writeFileSync(join(dir, `${String(tenth).padStart(3, '0')}.png`), await scene(tenth));
    mkdirSync(dirname(clipPath(visit.id)), { recursive: true });
    execFileSync('ffmpeg', [
      ...['-loglevel', 'error', '-y', '-framerate', '10', '-i', join(dir, '%03d.png')],
      ...['-pix_fmt', 'yuv420p', clipPath(visit.id)],
    ]);

    // The bird is at 128 pixels 2.8 s into the video; its snapshot says 3.4 s.
    const snapshot = detectionImagePath('moving', 'snapshot.jpg')!;
    mkdirSync(dirname(snapshot), { recursive: true });
    writeFileSync(
      snapshot,
      await sharp(await scene(28))
        .jpeg()
        .toBuffer(),
    );
    db.update(detectionTable)
      .set({ mediaSavedAt: at(10), box: [128 / 320, 70 / 180, 32 / 320, 32 / 180], snapshotAt: at(3.4) })
      .run();
    db.update(visitTable)
      .set({
        clipSavedAt: at(10),
        clipStartedAt: at(0),
        clipEndedAt: at(4),
        clipPreRoll: 0,
        clipRecordings: [{ start: at(0).getTime(), end: at(6).getTime() }],
      })
      .run();

    expect(await measureVideoShifts()).toBe(1);
    const shifts = Object.fromEntries(
      db
        .select()
        .from(detectionTable)
        .all()
        .map(row => [row.id, row.videoShift]),
    );
    expect(Math.abs(shifts.moving! + 600)).toBeLessThanOrEqual(100);
    expect(shifts['no-photo']).toBeNull();
    expect(db.select().from(visitTable).get()!.videoShift).toBe(shifts.moving);
    // Once.
    expect(await measureVideoShifts()).toBe(0);
  });
});
