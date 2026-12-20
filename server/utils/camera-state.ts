import type { DeviceReport } from '../../shared/utils/device';
import { camerasChanged } from './events';

// Whether Frigate receives images from each camera, by its name in Frigate, as last read (every minute, `monitor`
// task). In memory: unknown until the first reading.
let states = new Map<string, boolean>();
// Frigate did not answer: none of its cameras gives an image.
let unreachable = false;

const update = (next: Map<string, boolean>, down: boolean) => {
  const same =
    down === unreachable &&
    next.size === states.size &&
    [...next].every(([name, online]) => states.get(name) === online);
  states = next;
  unreachable = down;
  if (!same) camerasChanged();
};

/** Keeps what Frigate's statistics say of its cameras: without any frame per second, a camera is silent. */
export const recordCameras = (cameras: DeviceReport['cameras'] = []) =>
  update(new Map(cameras.map(({ name, fps }) => [name, fps > 0])), false);

/** Frigate did not answer. */
export const camerasUnreachable = () => update(new Map(), true);

/** Nothing is known of the cameras: Frigate is not configured. */
export const forgetCameras = () => update(new Map(), false);

/** Whether a camera gives images, or `null` when nothing says so. */
export const isCameraOnline = (frigateName: string) => (unreachable ? false : (states.get(frigateName) ?? null));
