import { defineHandler } from 'nitro/h3';
import type { ExportSummary } from '../../../../shared/utils/export';
import { exportRequest } from '../../../utils/export-route';
import { exportSummary } from '../../../utils/observation-export';

/** What an export would hold: its observations, species, and what is missing from them. */
export default defineHandler(async (event): Promise<ExportSummary> => {
  await requireAdmin(event);
  const { query } = await exportRequest(event);
  return exportSummary(query, requestLocale(event));
});
