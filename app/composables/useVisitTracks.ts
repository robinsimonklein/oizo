/**
 * A visit's birds along its video: one row per species (birds left unnamed and those still being identified last), each
 * bird placed from its arrival to its departure, as a share of the video's width. Shared by the bar laid over the video
 * and by the timeline under it, so that a moment is at the same place on both.
 */
export const useVisitTracks = (visit: () => TimelineVisit, playback: () => Playback | undefined) => {
  const lead = computed(() => playback()?.lead ?? 0);
  const visitStart = computed(() => Date.parse(visit().startedAt));
  const from = computed(() => videoStart(visit()));
  const position = (detection: TimelineVisit['detections'][number], at: string) =>
    birdPosition(visit().recordings, from.value, detection, at);

  // When each bird left: Frigate ends a detection seconds after it last saw the bird.
  const leftAt = (detection: TimelineVisit['detections'][number]) => detection.lastSeenAt ?? detection.endedAt;

  /** The video's length in seconds; before it is known, the length it should have. */
  const total = computed(() => {
    const known = playback()?.duration;
    if (known) return known;
    const value = visit();
    const last = Math.max(...value.detections.map(detection => Date.parse(leftAt(detection) ?? detection.startedAt)));
    const end = value.endedAt ? Date.parse(value.endedAt) : Math.max(last, visitStart.value);
    return Math.max(videoLength(value.recordings, from.value, end), 1);
  });

  const rows = computed(() => {
    const value = visit();
    const state = playback();
    const current = state?.duration ? state.current : null;

    const build = (key: string, group: VisitSpecies | null, color: string, own: TimelineVisit['detections']) => {
      const spans = own.map(detection => {
        const start = Math.min(Math.max(position(detection, detection.startedAt) + lead.value, 0), total.value);
        const left = leftAt(detection);
        const end = Math.min(Math.max(left ? position(detection, left) + lead.value : total.value, start), total.value);
        return { start, end };
      });
      const lanes = packLanes(spans);
      return {
        key,
        group,
        color,
        coverId: group ? group.coverId : (own.find(detection => detection.hasSnapshot)?.id ?? null),
        lanes: Math.max(...lanes, 0) + 1,
        passages: own.map((detection, index) => ({
          ...detection,
          leftAt: detection.endedAt && leftAt(detection),
          lane: lanes[index]!,
          // Seconds from the asked start, as `seek` counts them.
          at: position(detection, detection.startedAt),
          left: (spans[index]!.start / total.value) * 100,
          width: ((spans[index]!.end - spans[index]!.start) / total.value) * 100,
          playing: current !== null && current >= spans[index]!.start && current <= spans[index]!.end,
        })),
      };
    };

    // A usual species keeps its color from one visit to the next; the others take those left, in order.
    const colors = speciesColors(
      value.species.flatMap(group => group.id ?? []),
      colorSlots(value.species),
    );
    const result = value.species.map(group =>
      build(
        String(group.id ?? 'unknown'),
        group,
        (group.id !== null && colors.get(group.id)) || OTHER_COLOR,
        value.detections.filter(
          detection => detection.speciesId === group.id && (group.id !== null || !detection.identifying),
        ),
      ),
    );
    const waiting = value.detections.filter(detection => detection.speciesId === null && detection.identifying);
    if (waiting.length) result.push(build('identifying', null, OTHER_COLOR, waiting));
    return result.filter(row => row.passages.length);
  });

  return { rows, total, lead };
};

export type VisitTrack = ReturnType<typeof useVisitTracks>['rows']['value'][number];
