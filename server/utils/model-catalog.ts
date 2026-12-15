import source from '../database/models.json';
import { DEFAULT_MODEL, type ModelId, type ModelRegion, type ModelTier } from '../../shared/utils/model';
import { getSettings } from './settings';

/**
 * A published identification model. `models.json` lists them: each time a model is published, this file changes and the
 * administration offers the download or the update. `input`, `mean` and `std` are the size and normalization the
 * model was trained with (published by Birder with the weights); `region` says which classes it gives
 * (`server/database/classes/`).
 */
export type ModelSpec = {
  id: ModelId;
  region: ModelRegion;
  tier: ModelTier;
  version: string;
  name: string;
  url: string;
  sha256: string;
  size: number;
  input: number;
  mean: number[];
  std: number[];
};

export const MODEL_CATALOG = source.models as ModelSpec[];

export const modelSpec = (id: ModelId) => MODEL_CATALOG.find(model => model.id === id);

/** The default model is always published: the other ones are added once they are. */
export const defaultSpec = () => modelSpec(DEFAULT_MODEL)!;

/** The model chosen in the administration, the default one if the chosen one is not published (any more). */
export const selectedModel = (): ModelId => {
  const { identificationModel } = getSettings();
  return modelSpec(identificationModel) ? identificationModel : DEFAULT_MODEL;
};

export const selectedSpec = () => modelSpec(selectedModel())!;
