import { and, eq, inArray } from 'drizzle-orm';
import { opposes } from '../../shared/utils/inaturalist';
import type { Locale } from '../../shared/utils/locale';
import {
  detectionTable,
  inaturalistObservationTable,
  speciesTable,
  visitSpeciesTable,
  visitTable,
} from '../database/schema';
import { useDrizzle } from './drizzle';
import { translator } from './i18n';
import { speciesOf } from './inaturalist-community';
import { inaturalistAccount, type PublicObservation, publicObservations } from './integrations/inaturalist';
import { type NotificationDraft, photoOf } from './notification-rules';
import { enqueue } from './notifications';
import { isFrigateReadOnly } from './settings';
import { speciesName } from './species';

// What others say on iNaturalist of the observations sent, notified to administrators: another species, the species of
// a bird sent under its genus or family, a comment. A mere confirmation is not worth a message.

/** Observations asked at once: iNaturalist takes 200, whose answer weighs several MB. */
const BATCH = 100;
/** Between two requests: iNaturalist asks for one a second at most. */
const PAUSE = 1000;
// An iPhone shows about four short lines, the title aside: what is said comes first, then who said it, both cut.
const COMMENT_LENGTH = 80;
const LOGIN_LENGTH = 20;

/** The observations sent whose bird is still here, with the species it has now. */
const watched = () =>
  useDrizzle()
    .select({
      sent: inaturalistObservationTable,
      visitId: visitTable.id,
      speciesId: detectionTable.speciesId,
      reviewed: visitSpeciesTable.reviewed,
    })
    .from(inaturalistObservationTable)
    .innerJoin(detectionTable, eq(detectionTable.id, inaturalistObservationTable.detectionId))
    .innerJoin(visitTable, eq(visitTable.id, detectionTable.visitId))
    .leftJoin(
      visitSpeciesTable,
      and(
        eq(visitSpeciesTable.visitId, detectionTable.visitId),
        eq(visitSpeciesTable.speciesId, detectionTable.speciesId),
      ),
    )
    .all();
type Watched = ReturnType<typeof watched>[number];

/** A comment as plain text on one line, cut between two words. */
export const commentText = (body: string) => {
  const text = body
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= COMMENT_LENGTH) return text;
  return `${text.slice(0, COMMENT_LENGTH).replace(/\s+\S*$/, '')}…`;
};

/** A login on iNaturalist, which can hold 40 characters. */
const shortLogin = (login: string) => (login.length > LOGIN_LENGTH ? `${login.slice(0, LOGIN_LENGTH - 1)}…` : login);

const time = (item: { created_at: string }) => new Date(item.created_at).getTime();

/** What is new and worth a message in what iNaturalist says of an observation. `own` are the logins of this side. */
const reactionDrafts = (
  { sent, visitId, speciesId, reviewed }: Watched,
  observation: PublicObservation,
  own: (string | null)[],
): NotificationDraft[] => {
  const seenAt = sent.reactionsSeenAt?.getTime() ?? 0;
  const fromOthers = (item: { user: { login: string }; hidden?: boolean }) =>
    !item.hidden && item.user.login !== observation.user.login && !own.includes(item.user.login);

  const current = speciesId ?? sent.speciesId;
  const identifications = observation.identifications
    .filter(item => item.current && !item.own_observation && fromOthers(item))
    .map(item => ({ ...item, scientificName: speciesOf(item.taxon), disagrees: !!item.disagreement }))
    .sort((a, b) => time(a) - time(b));
  const names = [...new Set(identifications.flatMap(item => item.scientificName ?? []))];
  const species = useDrizzle()
    .select()
    .from(speciesTable)
    .where(inArray(speciesTable.id, [current, sent.speciesId]))
    .all();
  const named = names.length
    ? useDrizzle().select().from(speciesTable).where(inArray(speciesTable.scientificName, names)).all()
    : [];
  const here = species.find(row => row.id === current)!;
  const nameOf = (scientificName: string, locale: Locale) => {
    const row = named.find(item => item.scientificName === scientificName);
    return row ? speciesName(row, locale) : scientificName;
  };

  const asks = sent.taxonRank !== 'species';
  const news = identifications.filter((item, index) => {
    if (time(item) <= seenAt) return false;
    // The same thing said by someone before: only one more voice.
    if (
      identifications
        .slice(0, index)
        .some(before => before.scientificName === item.scientificName && (item.scientificName || before.disagrees))
    )
      return false;
    // Sent to ask which species it is, any is an answer, unless a person already settled on it here.
    if (asks) return !!item.scientificName && !(reviewed && item.scientificName === here.scientificName);
    return opposes(item, here.scientificName);
  });

  const draft = (id: string, body: (_locale: Locale) => string): NotificationDraft => ({
    type: 'inaturalist',
    key: `inaturalist:${id}`,
    url: `/visits/${visitId}`,
    image: photoOf(visitId, current),
    // The bird as it is named here, or as it was asked about.
    render: locale => ({ title: (asks && sent.taxonName) || speciesName(here, locale), body: body(locale) }),
  });
  return [
    ...news.map(({ id, user: { login }, scientificName }) =>
      draft(`identification:${id}`, locale => {
        const t = translator(locale);
        if (!scientificName) return t('notifications.messages.inaturalist.doubt', { login: shortLogin(login) });
        const key = `notifications.messages.inaturalist.${asks ? 'answer' : 'disagreement'}`;
        return t(key, { login: shortLogin(login), species: nameOf(scientificName, locale) });
      }),
    ),
    ...observation.comments
      .filter(item => fromOthers(item) && time(item) > seenAt)
      .map(({ id, body, user: { login } }) =>
        draft(`comment:${id}`, locale =>
          translator(locale)('notifications.messages.inaturalist.comment', {
            login: shortLogin(login),
            text: commentText(body),
          }),
        ),
      ),
  ];
};

/**
 * Looks at what was said on iNaturalist since the last time, and queues the notifications. Read from the public API,
 * without the account. What was looked at is remembered with each observation, so nothing is said twice, even after a
 * restart, nor once the log of the notifications is emptied. A failure leaves it as it was: the next run catches up.
 */
export const watchInaturalistReactions = async (now = new Date()) => {
  const rows = watched();
  const own = [inaturalistAccount().login];
  let created = 0;
  for (let index = 0; index < rows.length; index += BATCH) {
    if (index) await new Promise(resolve => setTimeout(resolve, PAUSE));
    const batch = rows.slice(index, index + BATCH);
    const observations = await publicObservations(
      batch.map(({ sent }) => sent.observationId),
      'en',
    );
    for (const observation of observations) {
      const row = batch.find(({ sent }) => sent.observationId === observation.id);
      if (!row) continue;
      const latest = Math.max(0, ...[...observation.identifications, ...observation.comments].map(time));
      if (latest <= (row.sent.reactionsSeenAt?.getTime() ?? 0)) continue;
      // Read-only Frigate: nothing is prepared, so none is sent in bulk once the mode is turned off.
      if (!isFrigateReadOnly()) created += enqueue(reactionDrafts(row, observation, own), now);
      useDrizzle()
        .update(inaturalistObservationTable)
        .set({ reactionsSeenAt: new Date(latest) })
        .where(eq(inaturalistObservationTable.id, row.sent.id))
        .run();
    }
  }
  return created;
};
