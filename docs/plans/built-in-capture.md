# Plan: built-in capture, without Frigate

Status: draft, not started (2026-12-15).

## Goal

Let Oizo handle the whole chain, from the camera to the visit: read the streams, find and track the birds, record the
videos, show the live view. Frigate stays supported as a source, for installations that already have it; nothing of
what Oizo does once a detection arrives changes (visits, identification, review, notifications, statistics).

Not a goal: replacing Frigate for anything else than birds (people, cars, a general NVR).

## Two components: an agent and a server

Capture has to happen next to the cameras; the application does not have to. Oizo is split in two:

- **The agent** (new) runs next to the cameras: reads the streams, detects and tracks the birds, records the video,
  keeps the media on its own disk, runs the live view (go2rtc). It has no interface and no database of visits.
- **The server** is today's application: database, visits, identification, interface, notifications, encoding of the
  saved videos. It configures its agents and asks them for media.

The same code supports three deployments, without a separate mode:

| Deployment                     | Where                                                                                | For                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| **All-in-one**                 | Agent and server on one machine at home, reached through a tunnel or a reverse proxy | Most installations: simplest, storage is cheap, works without internet             |
| **Agent at home, server away** | Agent on a small machine with a large disk, server on a VPS                          | An interface that stays up when the home is down, a VPS that stores a few MB a day |
| **Several agents**             | One agent per place (garden, balcony, another house), one server                     | Sites in different places, already supported by the data model                     |

All-in-one is the second one with both on the same machine: the agent connects to `localhost`, and the server may read
the agent's files directly instead of asking for them.

### Rules that hold in every deployment

- Recording and detection never depend on the network: a cut link loses nothing, only delays it.
- The agent keeps what it could not send, and sends it again when the link comes back.
- Clocks are synchronized (NTP) on both sides; the agent reports its offset, the server warns beyond 2 s.
- The database and the videos live on an SSD, never on an SD card.

## The link between agent and server

### Connection

The agent opens a websocket to the server (`/api/agents/ws`), never the other way round: nothing to open on the home
router, and the server needs no address for the agent. Everything goes through this one connection: events, the
configuration, and the media the server asks for (requests and streamed answers, multiplexed). A video watched from
outside thus crosses the home's upload; a short visit is a few MB.

**Pairing**: an administrator adds an agent in Settings, which shows a one-time code; the agent is started with the
server's address and the code, trades it for its own token (stored hashed on the server, revocable), and appears with
its cameras. Agents are a table of their own (`agent`: name, token hash, last seen, version, clock offset).

### Protocol

JSON messages with a type and a version, their schemas in `shared/` (zod), used by both sides.

- `hello` (agent → server): agent version, protocol version, clock, last acknowledged sequence. The server answers with
  the configuration, or refuses an unsupported protocol version with a message the agent logs. The server accepts the
  current protocol version and the previous one, so the two can be updated one after the other.
- `config` (server → agent): cameras (stream URLs, frame rate, mask, thresholds), the detector model, retention. The
  agent keeps the last one on disk and starts with it when the server cannot be reached.
- `event` (agent → server): a detection started, updated or ended, a recording segment written, with a sequence number.
  Events are written to the agent's journal before being sent; the server acknowledges the highest sequence it
  ingested, and the agent sends everything after it on reconnection. Ingestion is idempotent (a detection is updated by
  its identifier), as it is today for Frigate's history. This replaces Frigate's backfill.
- `status` (agent → server, every 30 s): per camera, connected or not, frames per second, decode and inference times,
  last error; disk used and free.
- `request` / `response` (server → agent → server): an image, a frame of the recording at a time, a visit's video
  between two times, the live stream. Answers are streamed in chunks.

### Media: who keeps what

The agent is where the media live: every frame and every video starts there, and stays there until its own retention
(by age and by disk space) removes it.

The server copies (`media-copy.ts`, as today with Frigate):

- always the small images: the crop and the thumbnail (a few dozen KB), so lists and visit pages show their birds even
  when the agent is offline;
- the full frame and the visit's video according to a setting: **all** (today's behavior, for all-in-one or a VPS with
  room), **favorites and confirmed visits only**, or **none** (they are asked from the agent when shown).

A visit page whose video is on an offline agent says so instead of waiting. Saving a video with its overlay fetches the
video from the agent, then encodes it on the server, as today.

## The agent

A separate package in the repository (`agent/`, pnpm workspace), its own Docker image (`oizo-agent`: Node, ffmpeg,
go2rtc, ONNX Runtime), its own version, released with the server. It supervises one capture worker per camera.

### One connection per camera

One `ffmpeg` per camera reads the stream once and writes two outputs:

1. the recording, without re-encoding: `-c copy -f segment -segment_time 10 -reset_timestamps 1`, MP4 segments named
   after their wall-clock start;
2. frames for detection, decoded, scaled to 640 px wide and thinned to a few per second (`fps=5`), as raw RGB on a pipe.

Both come from the same stream, so they share one clock: the snapshot's frame is the recording's frame, and the frame
matching of `crop.ts` (made for Frigate's two clocks) is not needed. A snapshot's full frame is taken from its segment
(`ffmpeg -ss … -frames:v 1`), at the record resolution.

Decoding the main stream costs more than a sub stream (see "Hardware"). A camera can give a second URL, its sub stream,
for detection; the two clocks then differ again, and the existing matching applies.

When go2rtc runs, ffmpeg reads its restream (`rtsp://127.0.0.1:8554/<camera>`) rather than the camera, which then has a
single client.

### Detection pipeline

For each frame of the pipe:

1. **Motion**: grey, reduced (160 px wide), compared with a running average of the background; the areas that changed,
   after the camera's mask. No motion and no bird tracked: the frame stops here, which keeps the CPU low most of the
   day.
2. **Detector**: an ONNX object detector, its `bird` class only, on the whole frame when there is motion or a bird
   being tracked.
3. **Tracking**: boxes matched with the birds being tracked by overlap (IoU, then the distance between centers for a
   bird that moved fast). A bird not matched for `max_disappeared` frames ends; a bird seen on fewer than 3 frames is
   dropped as a false positive.
4. **Snapshot**: the frame where the bird is best seen (score weighted by the box's size, a bird cut by the edge counts
   less), with its box and time, sent when the bird ends or after a few seconds, so identification can start while the
   bird is still there.

Detection identifiers keep the format `isPlausible` accepts (`<start seconds>.<micro>-<random>`).

### Detector model

Oizo is MIT and its classifiers Apache 2.0. Ultralytics YOLO models (v5, v8, 11) are AGPL-3.0 and are ruled out.
Candidates under Apache 2.0, to check variant by variant: D-FINE, RT-DETR, RF-DETR, YOLOX. COCO's `bird` class is
enough: the classifier names the species.

Criteria, on frames of real feeders (day, dusk, infrared, rain, several birds, a bird half hidden by the feeder): recall
on small birds, false positives (leaves, squirrels, the feeder itself), time per frame on the target machines. The
chosen file is distributed like the classifiers (release, `models.json`, SHA-256), downloaded by the agent when its
configuration names it.

### Recordings and retention

- Segments are kept for a short buffer (10 minutes) whatever happens, so a visit's video can start a few seconds before
  its first bird.
- A segment that overlaps a visit (plus padding) is kept for the agent's retention; others are deleted once older than
  the buffer. Continuous recording for N hours is an option, off by default.
- Retention by age (90 days by default) and by disk: under 10 % free, the oldest segments go first, favorites and
  confirmed visits last. The server tells the agent which visits are favorites or confirmed.
- A visit's video: the segments that cover it, joined with the concat demuxer, without re-encoding. The list of segments
  gives `visit.clip_recordings` (the gaps) directly.

### Live

go2rtc (MIT, a single Go binary) runs inside the agent's image, its configuration generated from the cameras. The live
stream goes through the websocket to the server, which relays it as today (`api/cameras/[id]/live.ts`); the browser
never reaches the agent.

### Hardware

Estimates, to be measured in phase 4:

- **Raspberry Pi 5**: no hardware H.264 decoder or encoder (the Pi 4 had a decoder). Decoding a 1080p stream at its full
  rate (every frame must be decoded, not only the 5 analysed) takes about one core: one or two cameras. The detector
  on CPU, a few tenths of a second per frame, fits thanks to motion gating. A Coral or a Hailo, if any, is not usable
  through ONNX Runtime.
- **Intel N100 mini PC**: H.264 decoding and encoding in hardware (Quick Sync), ONNX Runtime with OpenVINO: comfortable
  for all-in-one with several cameras.
- **Server on a VPS**: identification (a few tenths of a second per bird) and the saved videos' encoding, as today.

Identification stays on the server. Running it on the agent (a powerful home machine, a weak VPS) is a possible later
option, not part of this plan.

## The server

- **Sources**: a `CaptureSource` interface in `server/utils/capture/`, with `frigate` (today's code, moved) and `agent`.
  Each camera says its source (`camera.source`) and, for an agent, which one (`camera.agent_id`); `camera.frigate_name`
  becomes nullable. `Detection.frigateId` becomes `id`. Frigate-only features (sub-labels, read-only mode,
  `checkFrigate`) stay with that source and are hidden for agent cameras.
- **Settings and wizard**: "Frigate" or "Oizo agent" as the source; adding an agent (the code to give it); per camera: a
  name, an RTSP URL (the password in it is a secret, never sent back to the browser), an optional sub stream, a test
  that shows one frame, the frame rate, the sensitivity, a mask drawn on the frame, the site.
- **Health**: each agent's state in Settings > About and in the banner (offline since, version, clock offset, disk),
  and a notification to administrators when an agent has been offline for 10 minutes.
- Every text in the four languages, and `docs/how-it-works.md` updated in the same change as each phase.

## Phases

Each phase ends in a usable state and is merged on its own.

1. **Source interface.** Today's Frigate code behind `CaptureSource`, `camera.source`, `frigateId` renamed. No change in
   behavior.
2. **Detector choice.** A script that runs the candidate models on frames exported from Frigate (real visits, and frames
   without birds) and reports recall, false positives and time per frame on a Pi 5 and an x86 machine. Ends with the
   chosen model, exported to ONNX and published.
3. **Agent and protocol.** The `agent/` package, pairing, the websocket, `hello` / `config` / `status`, the journal with
   acknowledgements, the agent's state in Settings. A fake camera that emits detections stands in for capture, and the
   tests cut the link at every step.
4. **Capture in shadow mode.** The capture worker, on the maintainer's Pi next to Frigate, on the same camera: its
   detections go to a separate table, not into visits. A comparison: the visits Frigate made versus the ones the agent
   would make, the birds one saw and the other missed, the times. Exit criterion: over a week of real data, as many
   visits as Frigate, no more false visits, CPU, temperature and memory acceptable on the Pi.
5. **Recordings and media.** Segments, retention, media requests through the websocket, a visit's video and its
   recordings from the segments, the snapshot's full frame from its segment, the copy policy on the server.
6. **Agent source.** Agent cameras feed visits for real: wizard, settings, health, offline handling in the interface. A
   site can move from Frigate to an agent.
7. **Live.** go2rtc in the agent, the live stream through the websocket.
8. **All-in-one.** A Compose file with both services and a shared volume, the server reading the agent's files directly
   when it can, documentation (README, `how-it-works.md`, upgrade notes), screenshots retaken if the wizard or settings
   change noticeably.

## Rust

The agent is written in TypeScript first: decoding (ffmpeg) and inference (ONNX Runtime) are native code already, and
Node only moves buffers between them at a few frames per second. Phase 4 measures it on a Pi 5. If the capture worker
is the bottleneck, it is rewritten in Rust (`ort`, ffmpeg or GStreamer bindings) behind the same protocol, without
touching the server. The cost to weigh then: a second toolchain, arm64 builds, a second set of tests.

## Risks

- **RTSP in the real world**: cameras that drop, streams that freeze without closing, timestamps that jump. The worker
  needs a watchdog (no frame for N seconds: restart ffmpeg) and tests against recorded streams.
- **Detection quality**: a feeder has small, partly hidden birds. Phase 4 is there to know before anything depends on it.
- **Two components to keep in step**: protocol versions, released together, the server accepting the previous version.
- **The home's upload**: watching videos from outside depends on it when they are not copied to the server.

## Open questions

- The maintainer's hardware: which Pi, an accelerator or not, how many cameras, at what resolution?
- One Docker image with both components for all-in-one, or always two services in a Compose file?
- Keep Frigate as a source for good, or deprecate it once the agent is proven?
- Continuous recording at all, or only around visits?
- A mask per camera, or zones per site (the feeder, the bath)?
