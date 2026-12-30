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

/**
 * How precisely a bird is named to iNaturalist: a species vouches for it, a wider rank asks its community which one it
 * is, without swaying it.
 */
export const TAXON_RANKS = ['species', 'genus', 'family'] as const;
export type TaxonRank = (typeof TAXON_RANKS)[number];

/** A species' genus or family at iNaturalist, with its common name when it has one in the language asked. */
export type WiderTaxon = { rank: Exclude<TaxonRank, 'species'>; id: number; name: string; commonName: string | null };

/** Why a species of a visit cannot be sent (yet). */
export type InaturalistBlocker = 'inProgress' | 'toReview' | 'unconfirmed' | 'noImage';

/** An observation of a visit already on iNaturalist, as its page shows it. */
export type VisitObservation = {
  observationId: number;
  /** The bird whose image was sent, and the species iNaturalist was told, with its name. */
  detectionId: string | null;
  speciesId: number;
  name: string;
  /** Sent under its genus or family only: its rank, and that taxon's scientific name. */
  taxonRank: TaxonRank;
  taxonName: string | null;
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
  /** The rank it was sent under. */
  taxonRank: TaxonRank;
  grade: 'research' | 'needs_id' | 'casual';
  faves: number;
  comments: number;
  identifications: CommunityIdentification[];
};

/**
 * Whether what iNaturalist was told still holds for the bird as it is named here. A species has to be the same, a genus
 * has to hold it; a family is taken as holding, since nothing here tells which one a species is of.
 */
export const toldStands = (
  told: { speciesId: number; taxonRank: TaxonRank; taxonName: string | null },
  species: { id: number | null; scientificName: string | null },
) =>
  told.speciesId === species.id ||
  told.taxonRank === 'family' ||
  (told.taxonRank === 'genus' && !!told.taxonName && !!species.scientificName?.startsWith(`${told.taxonName} `));

/**
 * The community's opinion next to the species a bird has here now, which may have been corrected since it was sent.
 * It is disputed once more people see something else than confirm it: a single voice is enough when no one confirmed. A
 * lone disagreement among confirmations is only counted. One sent under a wider rank asked which species it is: any
 * species is an answer, never a disagreement.
 */
export const communityOpinion = (
  { grade, taxonRank, identifications }: InaturalistCommunity,
  scientificName: string | null,
) => {
  if (taxonRank !== 'species') {
    const named = identifications.filter(item => item.scientificName);
    const votes = (item: CommunityIdentification) =>
      named.filter(other => other.scientificName === item.scientificName).length;
    const [answer] = [...named].sort((a, b) => votes(b) - votes(a));
    const none: CommunityIdentification[] = [];
    return {
      agreeing: none,
      opposing: none,
      disputed: false,
      suggested: null,
      research: grade === 'research',
      answer: answer ? { ...answer, votes: votes(answer) } : null,
    };
  }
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
    /** The species most of them name, for an observation that asked. */
    answer: null,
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
  /** Why it cannot be sent at all; empty when it can, at least under a wider rank. */
  blocker: InaturalistBlocker | null;
  /** A person confirmed the species: it can be sent as such. */
  confirmed: boolean;
  /** The species of its genus the model hesitated between, itself included; empty when there is no other. */
  lookalikes: string[];
  /** The observation already sent, and the projects that took it. */
  sent: { observationId: number; url: string; sentAt: string; projects: InaturalistProject[] } | null;
  /** The sound model heard this species: the sound then goes with the photo unless the person leaves it out. */
  heard: boolean;
};

/** A passage of a visit's video, in seconds. */
export type BirdPassage = { start: number; end: number };

/**
 * A photo of an observation: the bird close, or in its surroundings, both from its best image, or the moment of the
 * visit's video it is taken at, in milliseconds.
 */
export type InaturalistPhoto = 'close' | 'wide' | number;
export const MAX_PHOTOS = 10;

/** The note a person adds to an observation. */
export const MAX_NOTE = 2000;

/** The sound a species of a visit can go with: the length of the video it is cut from, and the passage proposed. */
export type InaturalistSound = { duration: number; passage: BirdPassage };
/** The longest passage sent, and the shortest, in seconds: long enough to find a call, short enough to be listened to. */
export const MAX_SOUND_SECONDS = 30;
export const MIN_SOUND_SECONDS = 1;

/** A passage of a visit's video, in seconds, and the sound model's best score for the species in it. */
export type SoundClip = { start: number; end: number; score: number };

/** What became of the sound asked with an observation: added, or missing while the observation was sent. */
export type InaturalistSoundResult = 'sent' | 'failed' | null;

/** What a person asks to add to an observation, and what became of it: the observation itself is sent in any case. */
export type InaturalistExtras = {
  rank?: TaxonRank;
  note?: string;
  /** In this order; the bird close then in its surroundings when it is not said. */
  photos?: InaturalistPhoto[];
  /** The passage to add, or the one proposed. */
  sound?: boolean | BirdPassage;
  projects?: InaturalistProject[];
};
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
 * model but not confirmed by a person yet: an observation vouches for a person's word), or it has no image. Under a
 * wider rank, the species may stay unsure: it is the genus or the family that the person vouches for.
 */
export const inaturalistBlocker = (
  visit: { endedAt: string | Date | null },
  species: { toReview: boolean; reviewed: boolean; coverId: string | null },
  rank: TaxonRank = 'species',
): InaturalistBlocker | null => {
  if (!visit.endedAt) return 'inProgress';
  if (rank === 'species' && species.toReview) return 'toReview';
  if (rank === 'species' && !species.reviewed) return 'unconfirmed';
  if (!species.coverId) return 'noImage';
  return null;
};

const PICTURE_NOTE = 'Photographed by a fixed camera at a garden feeder, recorded with Oizo.';
const SOUND_NOTE = "The sound was recorded by the feeder's microphone during the same visit";

/**
 * Said with every observation, after the person's own note: how the pictures were taken and who named the bird, then,
 * when a sound goes with it, where it comes from and whether the sound model heard the species told there.
 */
export const observationNote = ({
  rank = 'species',
  note,
  sound,
}: {
  rank?: TaxonRank;
  note?: string;
  sound?: 'heard' | 'unheard' | null;
}) => {
  const named =
    rank === 'species'
      ? 'The species was suggested by an image classifier, then checked by the observer before sending.'
      : `The observer is only sure of the ${rank}.`;
  const said = [
    PICTURE_NOTE,
    named,
    ...(sound
      ? [
          sound === 'heard' && rank === 'species'
            ? `${SOUND_NOTE}; a sound classifier heard the same species there.`
            : `${SOUND_NOTE}; it may be of another bird.`,
        ]
      : []),
  ].join(' ');
  return note?.trim() ? `${note.trim()}\n\n${said}` : said;
};

/** The observation as iNaturalist's API takes it. */
export const observationBody = (input: {
  taxonId: number;
  /** Of the species, or of the wider taxon it is sent under. */
  scientificName: string;
  observedAt: Date;
  latitude: number;
  longitude: number;
  geoprivacy: Geoprivacy;
  description: string;
}) => ({
  observation: {
    taxon_id: input.taxonId,
    species_guess: input.scientificName,
    // With its offset (`Z`): iNaturalist would otherwise read it in the account's time zone.
    observed_on_string: input.observedAt.toISOString(),
    latitude: input.latitude,
    longitude: input.longitude,
    geoprivacy: input.geoprivacy,
    description: input.description,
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
