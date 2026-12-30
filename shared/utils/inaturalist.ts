// Observations sent to iNaturalist, one species of a visit at a time, by a person who looked at it first.

import { z } from 'zod';
import type { Translate } from './locale';
import type { Box } from './visit';

/**
 * How a sent observation's position is shown on iNaturalist: obscured by default, since a feeder is at home. In the
 * order of iNaturalist's menu.
 */
export const GEOPRIVACIES = ['open', 'obscured', 'private'] as const;
export type Geoprivacy = (typeof GEOPRIVACIES)[number];
export const DEFAULT_GEOPRIVACY: Geoprivacy = 'obscured';

/** The page of an observation on iNaturalist. */
export const inaturalistUrl = (observationId: number) => `https://www.inaturalist.org/observations/${observationId}`;

/** Several observations on iNaturalist, in its search: casual ones too, and wherever its visitor's own place is. */
export const inaturalistListUrl = (observationIds: number[]) =>
  `https://www.inaturalist.org/observations?${new URLSearchParams({ id: observationIds.join(','), verifiable: 'any', place_id: 'any' })}`;

/** A project of iNaturalist the connected account joined, to which its observations can be added. */
export type InaturalistProject = { id: number; title: string };

/** Projects of iNaturalist, as the interface sends them back. */
export const inaturalistProjectsSchema = z
  .array(z.object({ id: z.number().int().positive(), title: z.string().max(500) }))
  .max(100);

/** Where projects are found and joined on iNaturalist. */
export const INATURALIST_PROJECTS_URL = 'https://www.inaturalist.org/projects';

/** Why a species of a visit cannot be sent (yet). */
export type InaturalistBlocker = 'inProgress' | 'toReview' | 'unconfirmed' | 'noImage';

/** An observation of a visit already on iNaturalist, as its page shows it. */
export type VisitObservation = {
  observationId: number;
  /** The bird whose image was sent, and the species iNaturalist was told, with its name. */
  detectionId: string | null;
  speciesId: number;
  name: string;
  url: string;
  sentAt: string;
  /** The projects that took it. */
  projects: InaturalistProject[];
};

/**
 * The observation already sent for a species of a visit: one sent as that species, or of a bird that is that species
 * now. A bird corrected after it was sent is still the same bird, so neither its old species nor its new one can be
 * sent again (the observation is then corrected on iNaturalist, or removed from here first).
 */
export const observationFor = <T extends { detectionId: string | null; speciesId: number }>(
  sent: T[],
  detections: { id: string; speciesId: number | null }[],
  speciesId: number,
) =>
  sent.find(
    row =>
      row.speciesId === speciesId ||
      detections.some(detection => detection.id === row.detectionId && detection.speciesId === speciesId),
  );

/** What someone else on iNaturalist says an observation is. */
export type CommunityIdentification = {
  login: string;
  at: string;
  name: string;
  /** Empty when they only name a genus, a family... */
  scientificName: string | null;
  /** That species in the application, when it is one of its own. */
  speciesId: number | null;
  /** They said they disagree, with a name less precise than a species. */
  disagrees: boolean;
};

/** What iNaturalist's community says of an observation. */
export type InaturalistCommunity = {
  observationId: number;
  grade: 'research' | 'needs_id' | 'casual';
  faves: number;
  comments: number;
  identifications: CommunityIdentification[];
};

/**
 * The community's opinion next to the species a bird has here now, which may have been corrected since it was sent.
 * It is disputed once more people see something else than confirm it: a single voice is enough when no one confirmed. A
 * lone disagreement among confirmations is only counted.
 */
export const communityOpinion = ({ grade, identifications }: InaturalistCommunity, scientificName: string | null) => {
  const agreeing = identifications.filter(item => item.scientificName === scientificName);
  const opposing = identifications.filter(item =>
    item.scientificName ? item.scientificName !== scientificName : item.disagrees,
  );
  const votes = (item: CommunityIdentification) =>
    opposing.filter(other => other.scientificName === item.scientificName).length;
  const [suggested] = opposing.filter(item => item.scientificName).sort((a, b) => votes(b) - votes(a));
  const disputed = opposing.length > agreeing.length;
  return {
    agreeing,
    opposing,
    disputed,
    /** The species most of them see, when it has more voices than the one here. */
    suggested: suggested && votes(suggested) > agreeing.length ? suggested : null,
    research: grade === 'research' && !disputed,
  };
};

/** A species of a visit, as the sending window shows it. */
export type InaturalistSpecies = {
  id: number;
  name: string;
  scientificName: string;
  /** The image that would be sent: the detection it comes from, and its bird's box. */
  coverId: string | null;
  coverBox: Box | null;
  /** Empty: it can be sent. */
  blocker: InaturalistBlocker | null;
  /** The observation already sent, and the projects that took it. */
  sent: { observationId: number; url: string; sentAt: string; projects: InaturalistProject[] } | null;
  /** The passage where the sound model heard this species, offered with the photo; null when it did not. */
  sound: SoundClip | null;
};

/** A passage of a visit's video, in seconds, and the sound model's best score for the species in it. */
export type SoundClip = { start: number; end: number; score: number };

/** What became of the sound asked with an observation: added, or missing while the observation was sent. */
export type InaturalistSoundResult = 'sent' | 'failed' | null;

/** What a person asks to add to an observation, and what became of it: the observation itself is sent in any case. */
export type InaturalistExtras = { sound?: boolean; projects?: InaturalistProject[] };
export type InaturalistSending = {
  sound: InaturalistSoundResult;
  /** The projects that could not take the observation. */
  refusedBy: InaturalistProject[];
};

/** What the sending window of a visit shows. */
export type InaturalistVisit = {
  connected: boolean;
  /** The iNaturalist account observations are sent as. */
  login: string | null;
  geoprivacy: Geoprivacy;
  /** The projects an observation is added to unless the person changes them. */
  projects: InaturalistProject[];
  /** The site has a position: an observation needs one. */
  placed: boolean;
  species: InaturalistSpecies[];
};

/**
 * Why a species cannot be sent: the visit goes on, the species waits for a person's answer (to review, or sure for the
 * model but not confirmed by a person yet: an observation vouches for a person's word), or it has no image.
 */
export const inaturalistBlocker = (
  visit: { endedAt: string | Date | null },
  species: { toReview: boolean; reviewed: boolean; coverId: string | null },
): InaturalistBlocker | null => {
  if (!visit.endedAt) return 'inProgress';
  if (species.toReview) return 'toReview';
  if (!species.reviewed) return 'unconfirmed';
  if (!species.coverId) return 'noImage';
  return null;
};

/** Said with every observation: how the picture was taken, and who named the bird. */
export const OBSERVATION_NOTE =
  'Photographed by a fixed camera at a garden feeder, recorded with Oizo. The species was suggested by an image classifier, then checked by the observer before sending.';
/** Added when a sound goes with it: where it comes from, and why it is this bird's. */
export const OBSERVATION_SOUND_NOTE =
  "The sound was recorded by the feeder's microphone during the same visit; a sound classifier heard the same species there.";

/** The observation as iNaturalist's API takes it. */
export const observationBody = (input: {
  taxonId: number;
  scientificName: string;
  observedAt: Date;
  latitude: number;
  longitude: number;
  geoprivacy: Geoprivacy;
  withSound?: boolean;
}) => ({
  observation: {
    taxon_id: input.taxonId,
    species_guess: input.scientificName,
    // With its offset (`Z`): iNaturalist would otherwise read it in the account's time zone.
    observed_on_string: input.observedAt.toISOString(),
    latitude: input.latitude,
    longitude: input.longitude,
    geoprivacy: input.geoprivacy,
    description: input.withSound ? `${OBSERVATION_NOTE} ${OBSERVATION_SOUND_NOTE}` : OBSERVATION_NOTE,
  },
});

/**
 * The taxon of a scientific name among iNaturalist's answers: the active species of that exact name, a bird when
 * several kingdoms share it. Nothing when the name is not iNaturalist's (the two taxonomies differ for some species).
 */
export const pickTaxon = (
  scientificName: string,
  results: { id: number; name?: string; rank?: string; is_active?: boolean; iconic_taxon_name?: string | null }[],
) => {
  const wanted = scientificName.trim().toLowerCase();
  const matches = results.filter(
    taxon => taxon.name?.toLowerCase() === wanted && taxon.rank === 'species' && taxon.is_active !== false,
  );
  return (matches.find(taxon => taxon.iconic_taxon_name === 'Aves') ?? matches[0])?.id;
};

const geoprivacyKey = (geoprivacy: Geoprivacy) =>
  `integrations.inaturalist.geoprivacy${geoprivacy[0]!.toUpperCase()}${geoprivacy.slice(1)}`;

/** The name of a geoprivacy, as the settings show it. */
export const geoprivacyLabel = (t: Translate, geoprivacy: Geoprivacy) => t(geoprivacyKey(geoprivacy));

/** What a geoprivacy shows of the position, under its name in the menu. */
export const geoprivacyHint = (t: Translate, geoprivacy: Geoprivacy) => t(`${geoprivacyKey(geoprivacy)}Hint`);
