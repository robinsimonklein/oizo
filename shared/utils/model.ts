/** Version recorded for a model file dropped by hand. */
export const MODEL_IMPORTED = 'imported';

export type ModelState = {
  /** Installed version, `MODEL_IMPORTED` for a file dropped by hand, null without a model. */
  installed: string | null;
  available: { version: string; size: number };
  upToDate: boolean;
  download:
    | { status: 'idle' }
    | { status: 'downloading'; received: number; total: number }
    | { status: 'failed'; error: string };
};
