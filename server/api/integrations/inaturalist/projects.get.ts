import { defineHandler } from 'nitro/h3';
import { inaturalistProjects } from '../../../utils/integrations/inaturalist';

/** The projects the connected iNaturalist account joined, to choose from. */
export default defineHandler(async event => {
  await requireAdmin(event);
  try {
    return await inaturalistProjects();
  } catch (error) {
    if (error instanceof TranslatedError) throw httpError(event, 502, error.key, error.params);
    throw error;
  }
});
