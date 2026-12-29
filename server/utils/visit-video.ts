import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { videoSpan } from '../../shared/utils/visit';
import { frigateEndpoint } from './frigate';
import { clipPath, fileExists, saveResponse } from './media-store';
import { currentPreRoll } from './pre-roll';
import { getSettings } from './settings';

/** What is needed of a visit to find its video. */
export type VideoVisit = {
  id: number;
  startedAt: Date;
  endedAt: Date | null;
  detections: { camera: { frigateName: string } }[];
};

/** Where Frigate cuts a camera's recordings into one video, between two moments in seconds. */
export const clipAddress = (camera: string, { start, end }: { start: number; end: number }) =>
  `api/${encodeURIComponent(camera)}/start/${start}/end/${end}/clip.mp4`;

/**
 * Frigate's cut of a finished visit's video, as the application copies it: from the camera's current pre-roll before
 * its start (or `preRoll`, the one its timeline was given) to `VIDEO_TAIL` after its end.
 */
export const frigateClip = async (visit: VideoVisit, preRoll?: number) => {
  const camera = visit.detections[0]?.camera.frigateName;
  if (!camera || !visit.endedAt) return null;
  return clipAddress(camera, videoSpan(visit.startedAt, visit.endedAt, preRoll ?? (await currentPreRoll(camera))));
};

/**
 * Runs `task` on a finished visit's video: its copy when there is one, otherwise Frigate's cut (with `preRoll`, as
 * `frigateClip`), fetched into a temporary file removed afterwards. Undefined when the video cannot be had (no
 * Frigate, no camera, Frigate refusing); `refused` is told the status of Frigate's refusal (404: it has no recording
 * any more). Throws when Frigate does not answer within `timeout`.
 */
export const withVisitVideo = async <T>(
  visit: VideoVisit,
  task: (_path: string) => Promise<T>,
  {
    preRoll,
    timeout = 2 * 60_000,
    refused,
  }: { preRoll?: number; timeout?: number; refused?: (_status: number) => void } = {},
): Promise<T | undefined> => {
  const copied = clipPath(visit.id);
  if (fileExists(copied)) return task(copied);

  const { frigateUrl } = getSettings();
  const clip = await frigateClip(visit, preRoll);
  if (!frigateUrl || !clip) return undefined;
  const response = await fetch(frigateEndpoint(frigateUrl, clip), { signal: AbortSignal.timeout(timeout) });
  if (!response.ok) {
    refused?.(response.status);
    return undefined;
  }
  const folder = mkdtempSync(join(tmpdir(), 'oizo-clip-'));
  try {
    const fetched = join(folder, 'clip.mp4');
    await saveResponse(response, fetched);
    return await task(fetched);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};
