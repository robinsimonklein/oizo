import { getValidatedQuery, getValidatedRouterParams, type H3Event } from 'nitro/h3';
import { z } from 'zod';

/** A database identifier as it comes in a URL: a positive integer. */
export const idSchema = z.coerce.number().int().positive();

/** An optional identifier of a query: absent, or left empty. */
export const optionalIdSchema = z.preprocess(value => (value === '' ? undefined : value), idSchema.optional());

/** `?site=<id>`: one site, or all of them when absent. */
export const siteQuerySchema = z.object({ site: optionalIdSchema });

/** The identifier `name` of the route (`/…/[id]/…`); a 400 when it is not one. */
export const routeId = async (event: H3Event, name = 'id'): Promise<number> => {
  const params = await getValidatedRouterParams(event, z.object({ [name]: idSchema }));
  return params[name]!;
};

/** The site of the query (`?site=<id>`): `undefined` for all of them. */
export const siteQuery = async (event: H3Event) => (await getValidatedQuery(event, siteQuerySchema)).site;
