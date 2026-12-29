import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** A video's size in pixels and its length in seconds. */
export const probeVideo = async (path: string) => {
  const { stdout } = await run(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height:format=duration',
      '-of',
      'json',
      path,
    ],
    { timeout: 30_000 },
  );
  const { streams, format } = JSON.parse(stdout) as {
    streams?: { width?: number; height?: number }[];
    format?: { duration?: string };
  };
  const { width, height } = streams?.[0] ?? {};
  const duration = Number(format?.duration);
  if (!width || !height || !Number.isFinite(duration) || duration <= 0) throw new Error('Unreadable video');
  return { width, height, duration };
};
