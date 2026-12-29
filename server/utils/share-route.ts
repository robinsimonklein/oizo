import { getRouterParam, type H3Event } from 'nitro/h3';
import { routeId } from './params';
import { findActiveShare, shareDetection, shareVisit } from './share';

// What the public routes (`/api/public/[token]/…`) are asked for: the link's token is their only key.

/** The link of the route, while it is alive. */
export const routeShare = (event: H3Event) => findActiveShare(getRouterParam(event, 'token') ?? '');

/** The visit the route names (`[id]`) with the link that shows it; nothing when the link does not show it. */
export const routeShareVisit = async (event: H3Event) => {
  const share = await routeShare(event);
  const visit = share && (await shareVisit(share, await routeId(event)));
  return share && visit ? { share, visit } : undefined;
};

/** The detection the route names (`[id]`), when the link shows it. */
export const routeShareDetection = async (event: H3Event) => {
  const share = await routeShare(event);
  return share ? shareDetection(share, getRouterParam(event, 'id') ?? '') : undefined;
};
