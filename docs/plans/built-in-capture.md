# Plan: built-in capture, without Frigate

Status: draft, not started (2026-12-15).

## Goal

Let an installation run with cameras only: Oizo reads the streams, finds and tracks the birds, records the videos and
shows the live view itself. Frigate stays supported as a second source, for installations that already have it; nothing
of what Oizo does after a detection arrives changes (visits, identification, review, media copy, notifications,
statistics).

Not a goal: replacing Frigate for anything else than birds (people, cars, zones, a general NVR).

## What Frigate does for Oizo today

| Role                                    | Where Oizo depends on it                                                                             |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Detection and tracking of birds         | `frigate/events` over MQTT (`mqtt.ts`, `parseDetection`), history (`fetchDetections`, `backfill.ts`) |
| The bird's box and the snapshot's frame | `crop.ts` (`data.box`, `snapshot_frame_time`, clean snapshot, recording's frame + matching)          |
| Images of a detection                   | `detection-media.ts`, `media-copy.ts` (snapshot, thumbnail, crop), relayed until copied              |
| Recordings and a visit's video          | `media-copy.ts`, `fetchRecordings` (`visit.clip_recordings`), `video-export.ts`, HLS relay           |
| Live view                               | go2rtc inside Frigate (`live.ts`, `api/cameras/[id]/live.ts`, public live image)                     |
| Cameras                                 | `camera.frigate_name`; an unknown Frigate camera creates its site (`ingest.ts`)                      |
| Writing back                            | species sub-labels (`sub-label.ts`), read-only mode                                                  |
| Health                                  | `checkFrigate`, banner, status page, notification health                                             |

What Oizo already does on its own: species identification (ONNX through `onnxruntime-node`, on a crop of the bird),
grouping, media storage and retention, and video encoding with `ffmpeg` (already in the Docker image).

## Architecture

### Two sources behind one interface

A `CaptureSource` interface in `server/utils/capture/` with two implementations, `frigate` (today's code, moved) and
`builtin`. It covers what the rest of the application asks for:

- detections: a stream of `Detection` (new, updated, ended) handed to `ingestDetection`, and the history since a date
  (for the built-in source: nothing to catch up, its detections are written as they happen);
- a detection's images: full frame, box, frame time, thumbnail;
- a frame of the recording at a given time, at the record stream's resolution;
- a visit's video between two times, and its recordings (the gaps);
- the live stream's address.

Each camera says which source it belongs to (`camera.source`, `frigate` or `builtin`), so a site can move from one to
the other, and an installation can use both during the transition. `Detection.frigateId` becomes `id`, and
`camera.frigate_name` stays for Frigate cameras only (nullable). The ID format accepted by `isPlausible` already fits
generated identifiers (`<start seconds>.<micro>-<random>`), so the built-in source keeps it.

Frigate-only features (sub-labels, read-only mode, `checkFrigate`) stay with the Frigate source and are hidden for
built-in cameras.

### The capture worker

One process per camera, started and supervised by a Nitro plugin (`server/plugins/`), restarted with a backoff when it
exits. A separate process rather than a thread: a crash in native code (ffmpeg, ONNX Runtime) or a leak must not take
the web server down, and the worker can be swapped for another language later (see "Rust").

The worker talks to the server over its stdin/stdout, one JSON message per line:

- server → worker: the camera's configuration (stream URLs, frame rate, mask, detector, thresholds), sent again on
  change;
- worker → server: `detection` (new / update / end, with box, score, last seen, snapshot file), `segment` (a recording
  segment written, with its start and length), `status` (connected, fps, decode and inference times, errors).

Only the server writes to the database: the worker writes files (segments, snapshots) and reports them.

### One connection per camera

One `ffmpeg` per camera reads the RTSP stream once and writes two outputs:

1. the recording, without re-encoding: `-c copy -f segment -segment_time 10 -reset_timestamps 1`, MP4 segments named
   after their wall-clock start, in `cache/recordings/<camera>/`;
2. frames for detection, decoded, scaled to 640 px wide and thinned to a few per second (`fps=5`), as raw RGB on a pipe.

Both come from the same stream, so they share one clock: the snapshot's frame and the recording's frame are the same,
and the frame matching of `crop.ts` (made for Frigate's two clocks) is not needed for built-in cameras. The full frame
of a snapshot is taken from the segment at its time (`ffmpeg -ss … -frames:v 1`), at the record resolution.

Decoding the main stream costs more than a sub stream: fine for 1080p on a recent CPU, worth measuring for 4K. If it is
too much, a camera can give a second URL (its sub stream) for detection; the two clocks then differ again, and the
existing matching applies.

When go2rtc is there (see "Live"), ffmpeg reads go2rtc's restream (`rtsp://127.0.0.1:8554/<camera>`) rather than the
camera: the camera then has a single client.

### Detection pipeline

For each frame of the pipe:

1. **Motion**: grey, reduced (e.g. 160 px wide), compared with a running average of the background; areas that changed
   beyond a threshold, after the camera's mask. No motion and no bird tracked: the frame stops here. This keeps the CPU
   low most of the day.
2. **Detector**: an ONNX object detector, its `bird` class only, on the whole frame (640 px) when there is motion or a
   bird being tracked. Boxes below a score are dropped.
3. **Tracking**: boxes are matched with the birds being tracked by overlap (IoU, then the distance between centers for a
   bird that moved fast), SORT-like without a motion model at first: birds at a feeder move little. A bird not matched
   for `max_disappeared` frames ends; a bird tracked on too few frames (e.g. fewer than 3) is dropped as a false
   positive, as Frigate does.
4. **Snapshot**: the frame where the bird's score is best (weighted by the box's size, a bird seen whole beats a bird
   cut by the edge) is kept, with its box and time, and written when the bird ends (or after a few seconds, so the
   identification can start while the bird is still there).

Messages to the server mirror what MQTT gives today: start, last seen, end, best score, box, snapshot time.

### Detector model

Licence first: Oizo is MIT and its classifiers Apache 2.0. Ultralytics YOLO models (v5, v8, 11) are AGPL-3.0 and are
ruled out. Candidates under Apache 2.0, to check variant by variant before choosing: D-FINE, RT-DETR, RF-DETR, YOLOX.
COCO's `bird` class is enough: the classifier names the species.

Criteria, on frames of real feeders (day, dusk, infrared, rain, several birds, a bird half hidden by the feeder): recall
on small birds, false positives (leaves, squirrels, the feeder itself), time per frame on CPU (N100, Raspberry Pi 5,
recent x86). The chosen file is distributed like the classifiers: release of the repository, `models.json` (source,
SHA-256, version), downloaded from the wizard. `scripts/model/` gets the export to ONNX.

Execution providers: CPU first; the accelerators `onnxruntime-node` supports can come later, as a setting.

### Recordings and retention

- Segments are kept for a short buffer (e.g. 10 minutes) whatever happens, so a visit's video can start before its
  first bird (a few seconds of padding, as Frigate's `pre_capture`).
- A segment that overlaps a visit (plus padding) is kept until the visit's video is copied; others are deleted once
  older than the buffer. Optionally, continuous recording for N hours (a setting, off by default).
- A visit's video: the segments that cover it, joined with the concat demuxer, without re-encoding, then cut at the
  keyframes around the visit. The list of segments gives `visit.clip_recordings` (the gaps) directly.
- The rest is unchanged: `media-copy.ts` copies the video into the media storage, retention applies, `video-export.ts`
  burns the overlay.

The segments live in the cache folder, which may be another volume (`OIZO_CACHE_DIR`); their size is shown in Settings >
Retention and storage.

### Live

go2rtc (MIT, a single Go binary) runs next to Oizo: in the Docker image, started by the server with a configuration
generated from the cameras, or as its own container for those who prefer. `liveStreamUrl` points at it; the relay of
`api/cameras/[id]/live.ts` stays as it is (the browser never reaches go2rtc). Without go2rtc, no live view, and ffmpeg
reads the camera directly.

### Settings and wizard

- Wizard: "Frigate" or "Cameras" as the source. Cameras: a name, an RTSP URL (the password in it is a secret: stored like
  the broker's, never sent back to the browser), an optional sub stream, a test that shows one frame.
- Per camera: detection frame rate, sensitivity (motion and score thresholds), a mask drawn on the frame (the sky, a
  moving branch), the site.
- Settings > About: each worker's state (connected, frames per second, inference time, last error).
- Every text in the four languages, `docs/how-it-works.md` updated in the same change as each phase.

## Phases

Each phase ends with a usable state and is merged on its own.

1. **Source interface.** Move today's Frigate code behind `CaptureSource`, `camera.source`, rename `frigateId`. No
   change in behavior; the tests keep passing.
2. **Detector choice.** A script that runs the candidate models on a set of frames exported from Frigate (snapshots and
   recording frames of real visits, plus frames without birds), and reports recall, false positives and time per
   frame. Ends with the chosen model, exported to ONNX and published.
3. **Worker in shadow mode.** The capture worker for one camera, running next to Frigate on the same camera: its
   detections go to a separate table, not into visits. A comparison page or script: the visits Frigate made versus the
   ones the worker would make, the birds one saw and the other missed, the times. Exit criterion: on a week of real
   data, as many visits as Frigate (the visits Frigate missed count for the worker), no more false visits, an
   acceptable CPU load on the target machine.
4. **Recordings.** Segments, retention, a visit's video and its recordings from the segments, the snapshot's full frame
   from the segment. Still in shadow mode for the visits.
5. **Built-in source.** Built-in cameras feed visits for real: wizard, settings, health, images and videos from the
   worker's files. A site can switch from Frigate to built-in.
6. **Live.** go2rtc in the image, its configuration generated, the worker reading its restream.
7. **Release.** Documentation (README, `how-it-works.md`, upgrade notes), screenshots retaken if the wizard or
   settings change noticeably.

## Rust

The worker is written in TypeScript first: decoding (ffmpeg) and inference (ONNX Runtime) are native code already, and
Node only moves buffers between them at a few frames per second. Phase 3 measures it (CPU, memory over a week, latency
from the bird's arrival to its message). If the worker is the bottleneck, it is rewritten in Rust (`ort`, ffmpeg or
GStreamer bindings) behind the same JSON lines protocol, without touching the server. The cost to weigh then: a second
toolchain, arm64 builds, and a second set of tests.

## Risks

- **RTSP in the real world**: cameras that drop, streams that freeze without closing, timestamps that jump. The worker
  needs a watchdog (no frame for N seconds → restart ffmpeg) and tests against recorded streams.
- **Detection quality**: Frigate's detector is tuned by years of use; a feeder has small, partly hidden birds. Phase 3 is
  there to know before anything depends on it.
- **CPU on small machines**: motion gating and a low frame rate should be enough for one or two cameras; to measure on a
  Raspberry Pi 5 and an N100.
- **Disk**: segments in the cache folder; the buffer keeps it bounded, continuous recording does not.

## Open questions

- Keep both sources for good, or deprecate Frigate once the built-in one is proven?
- go2rtc inside the Docker image (simplest) or as a separate container (cleaner)?
- Continuous recording at all, or only around visits?
- Which machines must be supported (Raspberry Pi 5, N100, others), and with how many cameras?
- Masks and zones: a mask per camera is enough, or zones per site (the feeder, the bath)?
