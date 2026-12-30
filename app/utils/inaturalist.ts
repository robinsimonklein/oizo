/** The photos an observation goes with unless the person chooses others: the bird close, then in its surroundings. */
export const defaultPhotos = (bird: Pick<InaturalistSpecies, 'coverBox'>): InaturalistPhoto[] =>
  bird.coverBox ? ['close', 'wide'] : ['close'];

/** A photo as the sending window shows it, `base` being the address of the species' sending. */
export const inaturalistPhotoUrl = (
  base: string,
  bird: Pick<InaturalistSpecies, 'coverId'>,
  photo: InaturalistPhoto,
) => {
  if (typeof photo === 'number') return `${base}/photos/${photo}.jpg`;
  return `/api/detections/${bird.coverId}/${photo === 'close' ? 'crop.jpg?w=320&f=webp' : 'scene.webp'}`;
};

/**
 * A passage once its start, its end or the whole of it is moved to a moment of a sound `duration` long, in seconds. An
 * end that reaches the other, or goes too far from it, takes it along.
 */
export const movePassage = (
  { start, end }: BirdPassage,
  part: 'start' | 'end' | 'whole',
  to: number,
  duration: number,
): BirdPassage => {
  const last = Math.floor(duration * 10) / 10;
  const shortest = Math.min(MIN_SOUND_SECONDS, last);
  const within = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
  const round = (value: number) => Math.round(value * 10) / 10;
  if (part === 'whole') {
    const from = round(within(to, 0, last - (end - start)));
    return { start: from, end: round(from + end - start) };
  }
  if (part === 'start') {
    const from = round(within(to, 0, last - shortest));
    return { start: from, end: round(within(end, from + shortest, from + MAX_SOUND_SECONDS)) };
  }
  const until = round(within(to, shortest, last));
  return { start: round(within(start, until - MAX_SOUND_SECONDS, until - shortest)), end: until };
};
