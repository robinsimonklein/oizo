/** Version recorded for a model file dropped by hand. */
export const MODEL_IMPORTED = 'imported';

/**
 * The regions the models know the birds of: `europe`, the Birder classifiers of 707 species of Europe and the
 * Mediterranean, the most accurate there; `world`, those of the 1,486 bird species of iNaturalist 2021, every continent.
 */
export const MODEL_REGIONS = ['europe', 'world'] as const;
export type ModelRegion = (typeof MODEL_REGIONS)[number];

/** Within a region, the models only differ in size, speed and accuracy. */
export const MODEL_TIERS = ['light', 'default', 'accurate'] as const;
export type ModelTier = (typeof MODEL_TIERS)[number];

/**
 * The identification models offered by the application: the region, then the tier unless it is the default one. The
 * model is `birds-<id>.onnx` in the cache folder.
 */
export const MODEL_IDS = ['europe-light', 'europe', 'europe-accurate', 'world', 'world-accurate'] as const;
export type ModelId = (typeof MODEL_IDS)[number];

/** The model of a new installation, and the one used when the chosen one is not published (any more). */
export const DEFAULT_MODEL: ModelId = 'europe';

export type ModelDownload =
  | { status: 'idle' }
  | { status: 'downloading'; model: ModelId; received: number; total: number }
  | { status: 'failed'; model: ModelId; error: string };

export type ModelOption = {
  id: ModelId;
  region: ModelRegion;
  tier: ModelTier;
  /** Birder's name of the model, for information. */
  name: string;
  /** Size of the download, in bytes. */
  size: number;
  /** Installed version, `MODEL_IMPORTED` for a file dropped by hand, null when this model is not installed. */
  installed: string | null;
  upToDate: boolean;
  /** Whether it can be uninstalled: not the chosen model, not the only installed one, and not shipped elsewhere. */
  removable: boolean;
};

export type ModelState = {
  /** The model used for identification. */
  selected: ModelId;
  /** The region whose models know best the birds seen around the placed sites, null without one. */
  recommended: ModelRegion | null;
  /** The published models, in `MODEL_IDS` order. */
  models: ModelOption[];
  download: ModelDownload;
};
