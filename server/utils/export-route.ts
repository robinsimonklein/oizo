import { getValidatedQuery, getValidatedRouterParams, type H3Event } from 'nitro/h3';
import { z } from 'zod';
import { EXPORT_FORMATS, exportQuerySchema } from '../../shared/utils/export';

/** The format of an export route (`/api/exports/[format]/…`) and what it is asked with; a 400 otherwise. */
export const exportRequest = async (event: H3Event) => {
  const { format } = await getValidatedRouterParams(event, z.object({ format: z.enum(EXPORT_FORMATS) }));
  const query = await getValidatedQuery(event, exportQuerySchema, refusedAs(event, 'errors.exportQuery'));
  return { format, query };
};
