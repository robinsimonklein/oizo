# Plan: the Oizo agent, capture next to the cameras

Status: draft, set aside for later (2026-12-15). Nothing is started.

## Goal

Make capture a part of Oizo: one thing to install next to the cameras, configured from Oizo's own settings, that reads
the streams, finds and tracks the birds, records the videos and shows the live view. Media stay where disk is cheap, and
nothing of what Oizo does once a detection arrives changes (visits, identification, review, notifications, statistics).

Frigate is not thrown away: it becomes the first **engine** inside the agent, started and configured by it, so nobody
has to write its configuration or set up a broker. An engine of Oizo's own is a later, optional step, taken only if
measurements justify it.

Not a goal: a general NVR (people, cars), or beating Frigate at what it already does well.

## Two components: an agent and a server

Capture has to happen next to the cameras; the application does not have to. Oizo is split in two:

- **The agent** (new) runs next to the cameras: it drives a capture engine (streams, detection, tracking, recording,
  live), keeps the media on its own disk, and talks to the server. It has no interface and no database of visits. One
  site, one agent, in the usual case.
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
its cameras. Agents are a table of their own (`agent`: name, token hash, last seen, version, engine, clock offset).

### Protocol

JSON messages with a type and a version, their schemas in `shared/` (zod), used by both sides. The protocol says
nothing of the engine: the server does not know whether Frigate or another one made a detection.

- `hello` (agent → server): agent version, protocol version, engine and its version, clock, last acknowledged sequence.
  The server answers with the configuration, or refuses an unsupported protocol version with a message the agent logs.
  The server accepts the current protocol version and the previous one, so the two can be updated one after the other.
- `config` (server → agent): cameras (stream URLs, frame rate, mask, thresholds), hardware choices, retention. The agent
  keeps the last one on disk and starts with it when the server cannot be reached.
- `event` (agent → server): a detection started, updated or ended, with a sequence number. Events are written to the
  agent's journal before being sent; the server acknowledges the highest sequence it ingested, and the agent sends
  everything after it on reconnection. Ingestion is idempotent (a detection is updated by its identifier). This
  replaces the server's backfill from Frigate.
- `status` (agent → server, every 30 s): per camera, connected or not, frames per second, last error; the engine's
  state; disk used and free.
- `request` / `response` (server → agent → server): an image, a frame of the recording at a time, a visit's video
  between two times and its recordings, the live stream. Answers are streamed in chunks.

### Why not MQTT between agent and server

MQTT stays where it is Frigate's interface: inside the agent, on a local broker that is not exposed. It is not the link
to the server:

- a broker both sides can reach would have to be exposed to the internet, or put behind a VPN;
- it does not carry images and videos, so a second channel to the agent would be needed anyway;
- a broker's queue for an offline client is not a journal: a long cut needs the acknowledged sequence above.

Publishing Oizo's own events (visits, species) to a broker, for Home Assistant and the like, is a possible feature of
the server, apart from this plan.

### Media: who keeps what

The agent is where the media live: every frame and every video starts there, and stays there until the engine's
retention (by age and by disk space) removes it.

The server copies (`media-copy.ts`, as today with Frigate):

- always the small images: the crop and the thumbnail (a few dozen KB), so lists and visit pages show their birds even
  when the agent is offline;
- the full frame and the visit's video according to a setting: **all** (today's behavior, for all-in-one or a VPS with
  room), **favorites and confirmed visits only**, or **none** (they are asked from the agent when shown).

A visit page whose video is on an offline agent says so instead of waiting. Saving a video with its overlay fetches the
video from the agent, then encodes it on the server, as today.

## The agent

A separate package in the repository (`agent/`, pnpm workspace), its own Docker image (`oizo-agent`), its own version,
released with the server. It holds the link to the server (pairing, journal, requests) and drives one engine through a
`CaptureEngine` interface: apply a configuration, emit detections, give an image, a frame of the recording, a video and
its recordings, a live stream, a state.

### First engine: Frigate, embedded

The agent's Compose file runs three services: the agent, Frigate (a pinned version, MIT) and Mosquitto, the last two
reachable from the agent only.

- **Configuration**: the agent writes Frigate's `config.yml` from Oizo's configuration and restarts Frigate when it
  changes: cameras and their streams (detection on the sub stream, recording on the main one), `bird` as the only
  tracked object, masks, recording around detections with the retention asked, go2rtc streams for the live view, the
  local broker. Nobody edits this file by hand; it says so at its top.
- **Hardware**: Frigate's detectors and decoding presets, offered as a short list in Oizo's settings (CPU, Coral,
  Hailo, OpenVINO; the decoding preset of the machine). This is what an engine of Oizo's own would not have.
- **Events**: the agent listens to `frigate/events` on the local broker, and re-reads Frigate's history on start from
  its last event (today's `mqtt.ts`, `parseDetection` and `backfill.ts`, moved into the agent), then writes them to its
  journal.
- **Media**: requests from the server are answered from Frigate's API (today's `crop.ts`, `detection-media.ts` and
  `fetchRecordings` logic, with the frame matching between Frigate's two clocks).
- **Live**: Frigate's go2rtc, relayed through the websocket.
- **Versions**: an agent release names the Frigate version it was tested with; a Frigate upgrade comes with an agent
  release, since the generated configuration follows Frigate's format.

**An existing Frigate**: an agent can also attach to a Frigate that is already there and used for other things, given
its address and broker, without writing its configuration ("external" engine). The media then still stay next to
Frigate, and the link's journal still applies.

### Second engine: Oizo's own (optional, later)

Decided after the agent is in use, on measurements. What it would bring: less memory and fewer parts than Frigate, one
clock for detection and recording (no frame matching), a snapshot chosen for identification, several frames of a bird
identified rather than one. What it would cost: no accelerator beyond what ONNX Runtime supports, and a capture engine
to maintain.

It would be assembled from proven parts rather than written whole:

- **Streams and live**: go2rtc (MIT), its configuration generated from the cameras; the camera has a single client.
- **Recording**: one `ffmpeg` per camera, reading go2rtc's restream, with two outputs: the recording without
  re-encoding (`-c copy -f segment`, 10 s MP4 segments named after their wall-clock start) and frames for detection
  (640 px wide, a few per second, raw on a pipe). MediaMTX (MIT) is an alternative for the recording part. A 10-minute
  buffer of segments, those overlapping a visit kept for the retention, the oldest removed first under 10 % of free
  disk.
- **Detection**: motion first (grey, reduced, compared with a running average of the background, after the mask), then
  an ONNX detector on its `bird` class, then tracking by overlap of the boxes; a bird seen on fewer than 3 frames is
  dropped. The best frame of each bird is kept with its box, cut from its segment at the record resolution.
- **Detector model**: Oizo is MIT and its classifiers Apache 2.0, so Ultralytics YOLO models (AGPL-3.0) are ruled out.
  Candidates under Apache 2.0, to check variant by variant: D-FINE, RT-DETR, RF-DETR, YOLOX.

**What a bird-only engine can do that a general one does not.** Ideas, none measured yet:

- analyse the feeder's area only: the scene is fixed, so that area can be cut out at the stream's full resolution, which
  gives small birds more pixels and the detector less to do;
- decode almost nothing while idle: only the stream's keyframes (one every second or two) while nothing moves, then
  every frame as soon as something does; the buffer of segments covers the visit's first seconds. Probably the largest
  saving of CPU;
- one class to detect: a small detector is enough, and it could be fine-tuned on frames of feeders;
- identify a bird on several of its frames rather than on one;
- no interface, no database, no continuous recording.

**What to take from Frigate.** Frigate is MIT: its code can be read, ported, and copied with its copyright notice (in a
`NOTICE` file, to create then). Before writing each part, read how Frigate handles it and which cases its code and
issues name:

- the ffmpeg watchdog: a stream that freezes without closing, restarts, the per-platform decoding presets;
- motion: sudden changes of the whole image (a cloud, the infrared switching on), contrast, calibration;
- the regions sent to the detector, rather than the whole frame;
- tracking: birds that stay still for a long time, `max_disappeared`, scores taken over several frames to drop false
  positives;
- recording: segments checked before being kept, gaps, timestamps that jump.

Reading the code does not replace its years of use: the same cases can come back in another shape, which is what the
shadow run of the phases is for.

### Alternatives considered

As a ready-made engine, nothing replaces Frigate for "detect a bird, track it, record, tell": Viseron (MIT) is the
closest, with a much smaller community; Shinobi and ZoneMinder are general NVRs where detection is an add-on; Scrypted
NVR, Agent DVR and Blue Iris are partly or wholly proprietary; Motion only detects motion. Moonfire NVR (Rust, GPL,
recording only) and Kerberos Agent (MIT, one agent per camera and a hub, motion only) are worth reading for their
design. Licences and states quoted from memory: to check again before relying on one.

### Hardware

Estimates, to be measured:

- **Raspberry Pi 5**: no hardware H.264 decoder or encoder (the Pi 4 had a decoder). Decoding takes CPU whatever the
  engine: detection on the sub stream keeps it low. With Frigate as the engine, a Coral or a Hailo is usable.
- **Intel N100 mini PC**: H.264 decoding and encoding in hardware (Quick Sync), OpenVINO for detection: comfortable for
  all-in-one with several cameras.
- **Server on a VPS**: identification (a few tenths of a second per bird) and the saved videos' encoding, as today.

Identification stays on the server. Running it on the agent (a powerful home machine, a weak VPS) is a possible later
option, not part of this plan.

## The server

- **Sources**: a `CaptureSource` interface in `server/utils/capture/`, with `frigate` (today's direct link, kept while
  installations use it) and `agent`. Each camera says its source (`camera.source`) and, for an agent, which one
  (`camera.agent_id`); `camera.frigate_name` becomes nullable. `Detection.frigateId` becomes `id`. Writing species
  sub-labels to Frigate becomes a request to the agent, for the engines that support it.
- **Settings and wizard**: adding an agent (the code to give it); per camera: a name, an RTSP URL (the password in it
  is a secret, never sent back to the browser), an optional sub stream, a test that shows one frame, the sensitivity, a
  mask drawn on the frame, the site; per agent: its hardware choices and retention.
- **Health**: each agent's state in Settings > System and in the banner (offline since, version, engine, clock offset,
  disk), and a notification to administrators when an agent has been offline for 10 minutes.
- Every text in the four languages, and `docs/how-it-works.md` updated in the same change as each phase.

## Phases

Each phase ends in a usable state and is merged on its own.

1. **Source interface.** Today's Frigate code behind `CaptureSource`, `camera.source`, `frigateId` renamed. No change in
   behavior.
2. **Agent and protocol.** The `agent/` package, pairing, the websocket, `hello` / `config` / `status`, the journal with
   acknowledgements, the agent's state in Settings. A fake engine that emits detections stands in for capture, and the
   tests cut the link at every step.
3. **Frigate engine, external.** The agent attached to an existing Frigate: events, history, media and live through the
   link. Tried on the maintainer's installation, next to today's direct link, on a second server instance (read-only
   Frigate).
4. **Agent source.** Agent cameras feed visits for real: settings, health, the copy policy, offline handling in the
   interface. A site can move from the direct link to an agent.
5. **Frigate engine, embedded.** The generated configuration, the Compose file with Frigate and Mosquitto, hardware
   choices, cameras added from Oizo's wizard.
6. **All-in-one.** A Compose file with the server and the agent's services, a shared volume the server reads directly
   when it can, documentation (README, `how-it-works.md`, upgrade notes), screenshots retaken if the wizard or settings
   change noticeably.

Optional, decided after phase 6:

7. **Detector choice.** A script that runs the candidate models on frames of real visits, and frames without birds, and
   reports recall, false positives and time per frame on a Pi 5 and an x86 machine.
8. **Own engine in shadow mode.** Inside the same agent, next to the Frigate engine and on the same camera: its
   detections go to a separate table, not into visits. Exit criterion: over a week of real data, as many visits as
   Frigate, no more false visits, less memory, CPU no higher.
9. **Own engine, selectable.** Recordings, media and live from the own engine; an agent chooses its engine.

**Prototype first, as an alternative order.** Phases 7 and 8 do not need the agent: a standalone program on the
maintainer's Pi, reading one camera next to Frigate, is enough to compare the detections and the load. If the own engine
is what motivates the work, it can be tried before phase 2, so the agent is built knowing which engine it will mainly
drive.

## Rust

It only concerns the own engine. It would be written in TypeScript first: decoding (ffmpeg) and inference (ONNX
Runtime) are native code already, and Node only moves buffers between them at a few frames per second. Phase 8
measures it. If the engine is the bottleneck, it is rewritten in Rust (`ort`, ffmpeg or GStreamer bindings) behind the
`CaptureEngine` interface, without touching the rest of the agent or the server. The cost to weigh then: a second
toolchain, arm64 builds, a second set of tests.

## Risks

- **Generating Frigate's configuration**: its format changes between versions; the agent pins the version it writes
  for, and tests the generated file against it.
- **Two components to keep in step**: protocol versions, released together, the server accepting the previous version.
- **The home's upload**: watching videos from outside depends on it when they are not copied to the server.
- **Own engine**: RTSP in the real world and detection quality on small, partly hidden birds; phase 8 is there to know
  before anything depends on it.

## Open questions

- The maintainer's hardware: which Pi, an accelerator or not, how many cameras, at what resolution?
- Keep the server's direct link to Frigate for good, or deprecate it once the agent is proven?
- All-in-one: always a Compose file with several services, or one image that holds the server and the agent?
- Continuous recording at all, or only around visits?
- A mask per camera, or zones per site (the feeder, the bath)?
