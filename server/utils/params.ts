import { getValidatedQuery, getValidatedRouterParams, type H3Event } from 'nitro/h3';
import { z } from 'zod';
import { DEVICE_ID } from '../../shared/utils/device';

/** A database identifier as it comes in a URL: a positive integer. */
export const idSchema = z.coerce.number().int().positive();

/** The identifier of a device as it comes in a URL. */
export const deviceRoute = async (event: H3Event) =>
  (await getValidatedRouterParams(event, z.object({ id: z.string().regex(DEVICE_ID) }))).id;

/** An optional identifier of a query: absent, or left empty. */
export const optionalIdSchema = z.preprocess(value => (value === '' ? undefined : value), idSchema.optional());

/** `?site=<id>`: one site, or all of them when absent. */
export const siteQuerySchema = z.object({ site: optionalIdSchema });

/** The identifier `name` of the route (`/…/[id]/…`); a 400 when it is not one. */
export const routeId = async (event: H3Event, name = 'id'): Promise<number> => {
  const params = await getValidatedRouterParams(event, z.object({ [name]: idSchema }));
  return params[name]!;
};

/**
 * A part of the route that is a name, not a number (`[file]`, `[image]`, `[token]`, a detection's `[id]`): what it may
 * be is for the caller to check, an unknown one being a 404 there.
 */
export const routeName = async (event: H3Event, name: string): Promise<string> => {
  const params = await getValidatedRouterParams(event, z.object({ [name]: z.string().min(1) }));
  return params[name]!;
};

/** The site of the query (`?site=<id>`): `undefined` for all of them. */
export const siteQuery = async (event: H3Event) => (await getValidatedQuery(event, siteQuerySchema)).site;

/**
 * For `readValidatedBody` and `getValidatedQuery`: refuses what does not match with a 400 that says `key` in the
 * language of the request, instead of the list of what is wrong.
 */
export const refusedAs = (event: H3Event, key: string) => ({ onError: () => httpError(event, 400, key) });
