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

/** What is known of a visit's sound: its spectrogram, or nothing (an old visit, a camera without a microphone). */
export type VisitSound = { spectrogram: Spectrogram | null };
