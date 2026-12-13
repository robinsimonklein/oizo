# How it works

Details of how Oizo works. For installation, see the [README](../README.md).

## Settings

Frigate, the MQTT broker, identification thresholds, the gap between two visits and retention are set in Settings
(administrators) and saved in the database (`setting` table). Default values are in the code; as long as a setting has
not been saved, it takes the matching environment variable if there is one (`OIZO_FRIGATE_URL`, `OIZO_MQTT_URL`,
`OIZO_MQTT_USERNAME`, `OIZO_MQTT_PASSWORD`, `OIZO_MQTT_TOPIC_PREFIX`): these variables only prefill. The broker
password is never sent back to the browser.

**Read-only Frigate** (Settings > Frigate and MQTT): nothing is written back to Frigate (species sub-labels) and no push
notification is sent, while detections are still received, identified and shown. It lets a test or staging instance
share the real Frigate and broker without polluting them. `OIZO_FRIGATE_READ_ONLY=true` forces it on whatever the saved
setting, and the switch is then locked. A "Read-only" badge appears at the top of every page while it is active. Keep
the broker account of such an instance read-only as well (`frigate/#`), since Oizo never publishes to it.

Plan a dedicated Mosquitto account for the application (read access to `frigate/#`, and to `oizo/devices/#` for the
devices of the "System" screen).

Sites and cameras: each Frigate camera is put on a site. The site selector filters Today, Visits, Species and Stats; it
only appears from two sites. Settings > About shows the state of each component (Frigate, MQTT, model, database).

## Detections and visits

The server subscribes to `frigate/events` on the configured broker, and reconnects when the setting changes. With
Frigate's address, history is re-read on every connection from the last known detection: nothing is lost while the
application is stopped, as long as Frigate keeps the event. An unknown camera creates its site.

Detections are grouped into visits: a visit is a moment of activity on a site, whatever the species. It starts with a
bird and lasts as long as no more than 60 s (by default) go by without any bird; several species at the feeder
together are one visit. A bird is there from its detection's start to the last frame Frigate saw it on (its end
comes a few seconds later, and the last frame is only known from MQTT). The species of a visit are computed from its
detections (`visit_species`): for each, its headcount (the most birds of that species seen at the same time), its
number of detections and the model's best confidence; the visit's own headcount counts every bird. Birds the model
could not name are listed apart. Lists show one bird of each species, cropped on its own box, and the main image of a
visit frames its bird.

A visit's page shows its video in the application's own player (play, speed down to a quarter, sound, full screen; with
the keyboard: space, the arrows for 5 s, `,` and `.` for one frame). Its controls lie over the bottom of the image and
fade while the video plays untouched; under the progress bar, a thin line per species shows its birds in its color, from
arrival to departure (hatched while the species is to review). Pointing at the bar names the birds there at that moment,
each with its image, and the species on screen at the moment played are named in a corner. A button in the controls
opens the detailed timeline under the video: one row per species, each bird a bar, birds of the same species there
together one under the other. Hovering a bar shows the bird, a click selects it and moves the video to its arrival, without playing it (to correct
that bird alone or split the visit there), and a press or a drag beside the bars moves the video.
On an iPhone, full screen is the system's own video player. Closing it, or coming back to the home screen app after a
while, makes the page refresh its touch handling (`useNativeFullscreen`), since WebKit can otherwise leave a home screen
app that no longer takes taps; the live view uses the same code.

The same address serves images, live view (go2rtc's H.264 stream over MSE, relayed by websocket, cut after 5 min;
iOS 17.1 or later on iPhone) and videos (HLS), relayed by the application to signed-in accounts: the browser does not
need to reach Frigate. They disappear with Frigate's retention.

## Species identification

Every minute, finished detections are identified, each on a crop of its own bird, with the Birder
`convnext_v2_tiny_eu-common` model (707 species of Europe, Apache 2.0). Below 40 %, the detection stays "Unknown
species" ("Identification in progress…" while it waits its turn); below 70 % it is "to review" (adjustable
thresholds). The crop is made by the application from a full frame and the bird's box (`data.box` of the event, the box
at the snapshot's frame, kept in `detection.box`): Frigate's own crop is at least 300 pixels wide, half of a 640×360
detection frame, so birds side by side would all be identified on the same picture. The frame is the clean snapshot
(`snapshot-clean.webp` since Frigate 0.17, `snapshot-clean.png` before, then the snapshot without overlays), or better,
the same frame taken from the recording, at the record stream's resolution
(`/api/{camera}/recordings/{time}/snapshot.jpg`) when Frigate gives the snapshot's time (`data.snapshot_frame_time`,
Frigate 0.17 and later, kept in `detection.snapshot_at`). The recording's clock is not quite the detection stream's
(often half a second late), enough for a bird to have left its box: the frames around that time are compared with the
snapshot around the bird, and one is only used if it matches. The shift found is remembered per camera and tried first.
Without a box, Frigate's crop is used. The English (IOC) name and the score are written as a sub-label in Frigate, whatever the language of the
interface.

**The model** is downloaded from the wizard or Settings > Identification and visits (114 MB), into `models/birds.onnx`
of the cache folder (next to the database by default, see "Storage"). Its source, SHA-256 and version are in
`server/database/models.json`: the file comes from the releases of the Oizo repository (see `scripts/model/README.md`).
It is checked then loaded as a trial before replacing the previous one, and the administration offers the update when
`models.json` changes. A `birds.onnx` file can also be imported by hand; `scripts/model/` explains how to produce one.
An installed model can be uninstalled from the same page, except the one in use and the last one installed.
Without a model, visits are recorded without a species and will be identified once the model is installed.

**The suggested species** depend on the site. With its position, the application asks [GBIF](https://www.gbif.org) for
the bird species observed since 2015 within 25 km, at least 20 times, and the model only chooses among them. Without a
position, or if GBIF does not answer, no region is assumed and every species of the model is allowed (a position is
never guessed). Each species can be ticked or unticked by hand, per site. The
mapping between the model and GBIF is in `server/database/gbif.json` (`node scripts/gbif/match.mjs` redoes it).

Species names: [IOC World Bird List](https://worldbirdnames.org) 15.2, CC BY 3.0 license.

## Correcting and sorting

A visit with a species to review asks about it in one line under its video, one species at a time, so that the video
stays in view: the birds concerned as the model saw them (a click plays the video from the bird's arrival), then the
model's species, which "That's right" confirms. A menu holds its other guesses and the most frequent species on the
site, which correct it in one gesture, the palette to pick another, and "Not a bird". Each species comes with a picture
to compare with: one
of its birds seen here that is certain (set by hand, or the model was sure), otherwise Wikipedia's. The species set by
hand goes to the visit's birds the model suggested as that species (or left unnamed) and that were not set by hand yet
(`detection.reviewed_at`), and to their sub-label in Frigate: the visit's other species are left as they are. A species
set by hand is no longer changed by the model. Birds taken for the same species may not all be: among several, a click
on one of them keeps the answer to that bird alone, and the others stay to review. A bird set by hand does not vouch
for the others of its species: the species stays to review until each of its birds is set by hand, or the model was
sure of one. "Correct this bird's species", on a bird selected in the timeline, corrects that bird alone; the pencil
of a settled species changes all its birds, those set by hand too, or one of them when it has several.

The "To review" queue (`/visits/review`) runs through the species to review, each with its visit's video played from
its first bird and the same line under it, with the keyboard: Enter confirms, `1` to `3` pick another suggested
species, `/` opens the palette, → skips, `x` removes ("Not a bird").

From a visit's page: the star makes it a favorite (for the whole household); the "…" menu merges it with the previous or
next visit of the same site, or removes it; "Split the visit here" on a selected bird splits the visit right before it. A merged or split
visit is no longer grouped automatically (`visit.locked_at`). Removed detections stay in the database
(`detection.dismissed_at`) so that Frigate does not bring them back, and follow retention.

## Stats

Over 7 days, 30 days or the season: visits per day and arrival hours, stacked by species (one color for each of the top
six, the others in gray), species per day, each species' hours, first sightings of the season, ranking with peak
headcount and the best image of each species. The overall peak adds up the visits of a site that overlap in time:
3 blue tits and 2 great tits at the feeder together make 5.

## System

The "System" screen (administrators) shows the machines an installation runs on: processor, memory, storage and
temperature, each as a chart over the last hour, 24 hours or 7 days, with the latest value. A device is one machine,
and gives what it has: a measurement it does not report is simply not shown.

| Device                          | How it is read                                             | What it gives                                                                                                                     |
| ------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| The server running Oizo         | By the application itself, every minute (`monitor` task)   | Processor, memory and disk of the host, its temperature when it has a sensor; Oizo's own processor share, memory, database, media |
| The machine running Frigate     | Frigate's `GET /api/stats`, every minute (same task)       | Processor and memory of the machine, the recordings disk, the detectors' inference time, each camera's frames per second          |
| Any other device, with an agent | The device publishes on the broker, on `oizo/devices/<id>` | Processor, memory, disk, temperature, time since start-up                                                                         |

Limits to know:

- Frigate does not know the temperature of its machine's processor, only that of what it computes with (Coral,
  some graphics processors). To get it, run the agent on that machine too: it shows as a device of its own.
- A virtual server has no temperature sensor.
- In Docker, the application reads the host's processor and memory, and the disks its volumes are on. On a server
  shared with other applications, "Oizo itself" tells its own share apart.
- A camera that cannot run a script (an off-the-shelf IP camera) only shows through Frigate: its frames per second,
  and how many times Frigate had to connect to it again over the last hour.

**The agent** is anything that publishes a JSON message on `oizo/devices/<id>`, on the broker Oizo already listens to:
`examples/device-agent/` has a shell script that does it every minute, an installer that sets it up as a systemd
service in one command, a compose service for a machine that runs Docker, and describes the message.
The identifier is the last level of the topic (letters, digits, `-` and `_`, 64 at most; `oizo` and `frigate` are
taken). Every field is optional: `name`, `cpu` (percentage of the whole machine), `memory` and `disk`
(`{ "used", "total" }` in bytes), `temperature` (°C), `uptime` (seconds). Anyone on the broker can publish: a message
that is not a plausible report is ignored, as is a 33rd device. The topic does not follow the Frigate topic prefix.

One sample per device and minute is kept (`device_sample` table), a week long; the nightly purge removes the older
ones. Charts over 24 hours and 7 days average them by slices of 5 and 34 minutes. A device that has not reported for
3 minutes is shown offline, with its last values; an agent's device that is gone can then be forgotten (it comes back
if it reports again). The screen follows the reports live, over server-sent events (`GET /api/devices/events`): each
one updates the figures and adds its point to the charts.

## Weather and sun

For a placed site, the `weather` task asks [Open-Meteo](https://open-meteo.com) (free, keyless, CC BY 4.0) for the
weather every 15 minutes (`minutely_15`, falling back to hourly data where the area has none), stored in the
`weather` table. The first time, it goes back to the site's oldest visit
(92 days at most); a moved site starts over from zero. Each visit shows the weather of the quarter hour it started in (or of its hour for older data), and the stats compare
activity per hour of daylight depending on rain and temperature (quarter hours are merged into hours there).

### Local weather stations

Open-Meteo stays the base for every placed site. A local station linked to a site (Settings › Sites and cameras)
replaces Open-Meteo's values, field by field, for what it measures: temperature, humidity, rain and wind. Everything
else (snow, cloud cover, the sky) keeps coming from Open-Meteo, and so does any field the station has no reading for.
The merge happens when reading: a visit takes the station reading whose period contains its start (and shows "via
Netatmo"), the stats take the hour's mean (total for rain).

Each station brand is an adapter in `server/utils/weather-sources/` (fields it measures, period of a reading, listing
and fetching readings), declared in `index.ts`; the connection to its service lives in Settings › Integrations
(`server/utils/integrations/`). The `weather-stations` task fetches new readings every 10 minutes into
`weather_station_reading`; a new station catches up on the site's visits (92 days at most). A failing station keeps
its last error (shown in the settings) and never stops Open-Meteo.

Netatmo: create an app on [dev.netatmo.com](https://dev.netatmo.com/apps/createanapp#form), add the redirect URI shown in Settings ›
Integrations, paste its client ID and secret there, then "Connect to Netatmo" (OAuth, `read_station` scope). Readings
come from `getmeasure` at 30 minutes, for the outdoor module (temperature, humidity), the rain gauge and the
anemometer. Tokens are kept in the database; Netatmo rotates the refresh token on every refresh.

Sunrise and sunset are computed locally (`suncalc`): a visit is placed "25 min after sunrise", and the stats give the
usual time of the first bird relative to sunrise.

## Data

Three locations, by kind of data:

| Location                       | Variable            | Content                                                                         | Backup     |
| ------------------------------ | ------------------- | ------------------------------------------------------------------------------- | ---------- |
| `/data` (`.data/` in dev)      | `OIZO_DB_FILE_NAME` | `db.sqlite` (visits, settings, sites, accounts, species, weather, integrations) | Always     |
| `media/` (default: in `/data`) | `OIZO_MEDIA_DIR`    | Images and videos copied from Frigate (see "Media")                             | As needed  |
| `cache/` (default: in `/data`) | `OIZO_CACHE_DIR`    | Identification model (`models/`), Nitro's disk cache (`nitro/`: resized images) | Not needed |

`OIZO_DB_FILE_NAME` moves the database (the rest follows). `OIZO_APP_SECRET`, required, is the root secret: sessions
and the encryption of stored secrets derive their keys from it (`server/utils/secrets.ts`); do not change it
afterwards, or everyone is signed out and the connected services are forgotten. By default everything is in `/data`, a single volume;
`examples/compose.separate-volumes.yaml` shows the split into three volumes. A model that lived in `<data>/models` is
moved to the cache by itself at startup. Nitro's cache (`useStorage('cache')`, `defineCachedFunction`) is mounted on disk
in `cache/nitro` by `server/plugins/00.storage.ts`: it survives restarts. Every night (4:15 am), the purge applies
retention.

**Changing one of these locations on an existing installation**: the application moves nothing. Stop the container,
move the files from the old folder to the new one yourself (the database, or `media/`, or
`cache/models/`), then start again. Otherwise the application starts from an empty folder: with a new database, there
are no more visits or accounts; with an empty media or cache folder, the old images, videos and the model are missing.
At startup, it writes this to the logs (a new database, images or the model not found while the database mentions
them), and Settings > About and diagnostics > Storage shows the paths and the gap.

## Notifications

Web Push (PWA): each account enables notifications on its device in Settings > Notifications (on iPhone, Oizo must
first be added to the home screen, iOS 16.4 or later). VAPID keys are created when first needed and kept in the
database (`setting`, key `vapidKeys`), without any environment variable; the private key is sealed with a key derived
from `OIZO_APP_SECRET`, like the other stored secrets. If it no longer opens (the root secret changed, or a pair stored
in plain by an older version), a new pair is created and every device subscribes again.

A device's subscription is bound to the session it was registered with: signing out, a revoked session or a password
reset forgets it, and the application registers it again with its new session when it opens. Only the browsers' push
services (Google, Mozilla, Microsoft, Apple) are accepted as endpoints, and a device that does not answer within 10
seconds counts as a failed delivery.

A Nitro task (`notify`, every minute) spots settled visits (sure or confirmed species, no new detection for the visit
gap) and queues a notification for each subscribed account that chose that type:

- **New species**: never seen on the site;
- **Rare here**: rarely observed around the site (GBIF list), back after 7 days or more;
- **First of the season**: back after 30 days or more, at the start of a meteorological season (depending on the
  site's hemisphere);
- **Visits to review**: at least 5 waiting, once a day;
- **Health** (administrators): MQTT cut or Frigate unreachable for more than 10 minutes.

Anti-spam: a unique key per account and per event (`notification.key`), quiet hours per account (10 pm to 7 am by
default, only health gets through), and beyond 3 pending notifications a single grouped message goes out.

## Media

Frigate is only an intermediary and purges its events: every minute, the application copies
(`server/tasks/media.ts`) the three images of each finished detection (full frame, crop, thumbnail, ~100 KB in total)
and the video of each visit finished for 2 min (a few MB; copied again if the visit is merged or split). They are
served from this storage, and from Frigate while they are not copied yet. Detections that still exist in Frigate at
first startup are caught up the same way.

Folder: `media/` next to the database (so in `/data`), or `OIZO_MEDIA_DIR` for another volume (see "Data"). Settings >
Retention and storage: video copying, retention (30 days by default, except favorites and confirmed visits), and size
used. Images follow the retention of visits. Order of magnitude: 100 detections a day, ~10 MB of images; ~1 MB per 10 s
video visit, so ~30 GB for 30 days at 1,000 visits a day.

**Optimized images**: Nuxt Image (`oizo` provider, `app/providers/oizo.ts`) requests
`/api/detections/:id/snapshot.jpg?w=640&f=webp`, and the endpoint resizes with IPX/sharp (`server/utils/image.ts`) from
the copied original, which stays intact. Served widths: 160, 320, 640, 960, 1280; immutable browser cache. No public
`/_ipx`: images stay behind the session. An image not copied yet is relayed as is from Frigate.

## Tests

Two sets: `test/unit/` for server and shared logic, on a temporary SQLite database created from `schema.ts`, with
Frigate, GBIF, Open-Meteo and the model simulated; `test/nuxt/` for components, in the application's environment.

## Versions

The version is in `package.json`, shown in Settings > About (`runtimeConfig.public.version`). To release:
`npm version <patch|minor|major> --no-git-tag-version`, commit, then tag `vX.Y.Z`; the tag triggers the Docker image
build on GHCR.
