/**
 * The sound model, which recognizes the birds heard during a visit: BirdNET+ (Apache 2.0), downloaded from the
 * administration like the identification models, optional (a camera without a microphone has no use for it).
 */
export type SoundModelDownload =
  { status: 'idle' } | { status: 'downloading'; received: number; total: number } | { status: 'failed'; error: string };

export type SoundModelState = {
  /** The published model's name and version, for information, and the size of its download, in bytes. */
  name: string;
  version: string;
  size: number;
  /** The installed version, null when it is not installed. */
  installed: string | null;
  upToDate: boolean;
  download: SoundModelDownload;
  /** The Frigate cameras whose sound is recorded, null when Frigate could not say. */
  cameras: string[] | null;
};
