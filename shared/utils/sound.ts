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
  /** Whether the species is also one of the visit's, as seen on the video (identified, corrected or confirmed). */
  seen: boolean;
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
  /** What the sound would change, for the signed-in users of a listened visit with hesitant birds; null otherwise. */
  trial: SoundTrial | null;
};

/** A species, as the trial shows it. */
type NamedSpecies = { speciesId: number; name: string };

/**
 * What the sound would change to a visit's identification, computed without changing anything: the image's hesitant
 * birds ranked again with what was heard (`shared/utils/local-prior.ts`). `weight` is the sound's weight, learned on the
 * birds reviewed by hand whose candidates were heard (`heard`): `before` and `after` count those the identification
 * had right without and with the sound. Provisional while few birds teach it.
 */
export type SoundTrial = {
  weight: number;
  heard: number;
  before: number;
  after: number;
  /** The visit's birds the image hesitated on: what the sound changes is said of them. */
  hesitant: number;
  /** The suggestions the sound would change, with how many birds each. */
  changes: { from: NamedSpecies; to: NamedSpecies; birds: number }[];
};

/**
 * A reference recording of a species, from Wikimedia Commons or iNaturalist: what it sounds like in general, not what a
 * microphone heard here.
 */
export type SpeciesSound = {
  /** What it holds; null when it does not say, or mixes several. */
  kind: 'song' | 'call' | 'drumming' | 'alarm' | 'flight' | null;
  /** In seconds. */
  duration: number;
  audio: string;
  spectrogram: string;
  /** The highest frequency of the spectrogram, at the top of the image, in hertz. */
  maxFrequency: number;
  author: string | null;
  license: string | null;
  licenseUrl: string | null;
  /** The recording's page. */
  source: string;
};
