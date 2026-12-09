/** Version recorded for a model file dropped by hand. */
export const MODEL_IMPORTED = 'imported';

/**
 * The identification models offered by the application, all Birder classifiers of the same 707 European species: they
 * only differ in size, speed and accuracy.
 */
export const MODEL_TIERS = ['light', 'default', 'accurate'] as const;
export type ModelTier = (typeof MODEL_TIERS)[number];

export type ModelDownload =
  | { status: 'idle' }
  | { status: 'downloading'; tier: ModelTier; received: number; total: number }
  | { status: 'failed'; tier: ModelTier; error: string };

export type ModelOption = {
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
  selected: ModelTier;
  /** The published models, in `MODEL_TIERS` order. */
  models: ModelOption[];
  download: ModelDownload;
};
