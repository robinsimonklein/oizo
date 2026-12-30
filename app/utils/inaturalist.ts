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
