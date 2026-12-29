import { execFile, type ExecFileOptions } from 'node:child_process';
import { promisify } from 'node:util';
import type { z } from 'zod';

const run = promisify(execFile);

// Only what goes wrong is written.
const QUIET = ['-hide_banner', '-loglevel', 'error'];

type BufferOptions = ExecFileOptions & { encoding: 'buffer' };

/** Runs ffmpeg with these arguments; its output is text, or bytes with `encoding: 'buffer'`. */
export function ffmpeg(_args: string[], _options: BufferOptions): Promise<{ stdout: Buffer; stderr: Buffer }>;
export function ffmpeg(_args: string[], _options?: ExecFileOptions): Promise<{ stdout: string; stderr: string }>;
export function ffmpeg(
  args: string[],
  options: ExecFileOptions = {},
): Promise<{ stdout: string | Buffer; stderr: string | Buffer }> {
  return run('ffmpeg', [...QUIET, ...args], options);
}

/** What ffprobe says of a file's `entries` (`-show_entries`), of its streams `select` only when given, read with `schema`. */
export const ffprobe = async <T>(path: string, entries: string, schema: z.ZodType<T>, select?: string) => {
  const { stdout } = await run(
    'ffprobe',
    ['-v', 'error', ...(select ? ['-select_streams', select] : []), '-show_entries', entries, '-of', 'json', path],
    { timeout: 30_000 },
  );
  return schema.parse(JSON.parse(stdout));
};

/** Whether a failure is ffmpeg, or ffprobe, not being installed. */
export const isMissingTool = (error: unknown) => (error as { code?: string }).code === 'ENOENT';
