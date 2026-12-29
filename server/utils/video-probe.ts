import { z } from 'zod';
import { ffprobe } from './ffmpeg';

const probeSchema = z.object({
  streams: z.array(z.object({ width: z.number().optional(), height: z.number().optional() })).optional(),
  format: z.object({ duration: z.string().optional() }).optional(),
});

/** A video's size in pixels and its length in seconds. */
export const probeVideo = async (path: string) => {
  const { streams, format } = await ffprobe(path, 'stream=width,height:format=duration', probeSchema, 'v:0');
  const { width, height } = streams?.[0] ?? {};
  const duration = Number(format?.duration);
  if (!width || !height || !Number.isFinite(duration) || duration <= 0) throw new Error('Unreadable video');
  return { width, height, duration };
};
