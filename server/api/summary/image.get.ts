import { defineHandler, getQuery } from 'nitro/h3';
import { bestImage } from '../../utils/summary';

/** The best image of a period (`from` and `to`, ISO dates), for one site or all. */
export default defineHandler(async event => {
  await requireSession(event);

  const query = getQuery(event);
  const from = new Date(String(query.from ?? ''));
  const to = new Date(String(query.to ?? ''));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw httpError(event, 400, 'errors.periodInvalid');

  return { image: bestImage(from, to, siteParam(query)) };
});
