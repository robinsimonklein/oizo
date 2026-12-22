/**
 * A visit's spectrogram: a grid of intensities (time × frequency) drawn from the sound of its video, kept as a
 * grayscale WebP image. Colors and contrast are applied where it is shown, so they change without computing anything
 * again.
 */
export type Spectrogram = {
  /** The image, versioned: it can be kept by the browser for good. */
  src: string;
  /** The video's length, in seconds: the spectrogram is laid out along it, as the player's bar. */
  duration: number;
  /** Where the sound starts in the video, in seconds, and how long it lasts. */
  offset: number;
  length: number;
  /** The highest frequency drawn, at the top of the image, in hertz; the bottom is 0 Hz. */
  maxFrequency: number;
};

/** A species the sound model heard during a visit, and when: in seconds of the video, as the spectrogram. */
export type HeardSpecies = {
  speciesId: number;
  /** Its name in the language of the request, and its scientific one. */
  name: string;
  scientificName: string;
  /** The model's best score for it during the visit (0 to 1; not a probability). */
  score: number;
  /** The moments it was heard, merged when they follow each other. */
  moments: { start: number; end: number }[];
};

/**
 * What is known of a visit's sound: its spectrogram, or nothing (an old visit, a camera without a microphone), and the
 * species heard, best first, empty until the sound model has listened to it (or without the model).
 */
export type VisitSound = {
  spectrogram: Spectrogram | null;
  /** Whether the sound model listened to the visit: without it, nothing heard says nothing. */
  listened: boolean;
  heard: HeardSpecies[];
};
