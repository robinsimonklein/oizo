<h1 align="center">Oizo</h1>

<p align="center">
  <strong>A logbook for the birds of your garden.</strong><br />
  Point a camera at your feeder: Oizo tells you who came, when, how often and in what weather.
</p>

<p align="center">
  <a href="https://github.com/robinsimonklein/oizo/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/robinsimonklein/oizo?sort=semver" /></a>
  <a href="https://github.com/robinsimonklein/oizo/pkgs/container/oizo"><img alt="Docker image" src="https://img.shields.io/badge/docker-ghcr.io%2Frobinsimonklein%2Foizo-2496ED?logo=docker&logoColor=white" /></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/robinsimonklein/oizo" /></a>
</p>

<p align="center">
  <img src="docs/screenshots/today.webp" alt="The Today screen: the feeder camera, the weather and the sun's course, the latest visits, and the summary of the day" width="900" />
</p>

Oizo plugs into [Frigate](https://frigate.video), the open-source video surveillance system. Frigate spots a bird on
your camera; Oizo names the species of each bird with a model that runs on your own machine, groups the comings and
goings into **visits**, keeps the photos, the video and the weather of each one, and turns it all into stats you can
actually enjoy. Self-hosted, private, one Docker container.

## Features

- 🐦 **Species identification, locally.** A [Birder](https://github.com/birder-project/birder) model, trained on 707
  European species or on 1,486 species from every continent, runs on your server, names each bird on its own crop, and
  only considers the species actually seen around your feeder.
- 🎙️ **Birds heard, too.** With a microphone on the camera, an optional [BirdNET+](https://github.com/birdnet-team/birdnet-V3.0-dev)
  model listens to each visit and shows which birds sang, and when, under its spectrogram. Each species' page plays
  reference recordings of its song and calls.
- 🎬 **Visits, not raw detections.** A visit is a moment of activity at the feeder: every bird of every species that
  came until it went quiet again, with their photos, one video, the headcount of each species, the weather and the
  time relative to sunrise or sunset.
- ▶️ **A player that knows its birds.** Under the progress bar, one line per species shows when each bird arrived and
  left; point at it to see who was there, pick a bird in the list of species under the video, slow down to a quarter or
  step frame by frame.
- ✅ **Fix it in one tap.** Uncertain identifications are asked in the species' row under the video: confirm, pick another
  species, or answer for one bird alone. A "To review" queue clears them with the keyboard, and a visit can be merged
  or split.
- 📊 **Stats worth looking at.** The season at a glance, or the last 7 days or 12 months: what stands out, visits over
  time and arrival times by species, the hours of each, newcomers, peak headcount, what changed since the previous week or the same season
  last year, and how rain and temperature change things. Keep a life list of every species in the order it first came.
- 📍 **Several sites.** A feeder, a nest box… each Frigate camera belongs to a site.
- 🔴 **Live view and notifications.** Watch the camera live, and get push notifications (PWA) for a new species, a
  rare visitor, the first of the season, every visit if you are curious, and a summary of the day after sunset.
- 🩺 **Keep an eye on the machines.** Processor, memory, storage and temperature of the server, of Frigate's machine
  and of the device holding the camera, as live charts with a week of history
  ([how to add a device](examples/device-agent/README.md)).
- 🔗 **Share without an account.** A visit in one tap, or a whole site, for friends or a local nature group: a read-only
  link, never with the exact position, revoked when you want. A site's can hide the times of day and expire.
- 🔬 **Contribute to science.** Hand your checked birds to [iNaturalist](https://www.inaturalist.org): send one species
  of a visit at a time, with its photo and a blurred position by default, or export a whole period as one observation
  per species, day and site, whose photos carry their date, place and species for iNaturalist's uploader.
- 🌍 **Four languages.** English, French, German and Spanish, down to species names, dates and notifications.
- 🏠 **Your data stays at home.** A SQLite database and a folder of media. Images and videos are copied out of Frigate,
  which purges its own.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/visit.webp" alt="A visit beside the journal of the day: the video with the species on screen, and under it each species with its birds, the one to review asking its question" /></td>
    <td width="50%"><img src="docs/screenshots/stats.webp" alt="Stats of the season: what stands out, visits per day and arrival times by species, and the species seen as portraits" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/species.webp" alt="The species seen at the feeder as portraits, beside the page of one of them" /></td>
    <td>
      <p align="center">
        <img src="docs/screenshots/today-mobile.webp" alt="The Today screen on a phone: the camera, the latest visits to swipe through, and the weather" width="45%" />
        &nbsp;
        <img src="docs/screenshots/visit-mobile.webp" alt="A visit on a phone: the video pinned at the top, the species to review asking its question" width="45%" />
      </p>
    </td>
  </tr>
</table>

<sub>Demo data. Bird photos from Wikimedia Commons, see [credits](docs/screenshots/CREDITS.md).</sub>

## Quick start

You need [Frigate](https://frigate.video) 0.18 or later with a camera detecting `bird`, its MQTT broker, and Docker.

```bash
curl -O https://raw.githubusercontent.com/robinsimonklein/oizo/main/compose.yaml
echo "OIZO_APP_SECRET=$(openssl rand -base64 32)" > .env
docker compose up -d
```

Open <http://localhost:3000>. The first screen creates the administrator account, then a short wizard connects Frigate
and the broker, puts each camera on a site and downloads the identification model. The only required variable is
`OIZO_APP_SECRET`, generated above.

## Requirements

- [Frigate](https://frigate.video) 0.18 or later, with a camera detecting `bird`, snapshots (`snapshots`) enabled, and
  recording if you want videos. An example configuration is in
  [`examples/frigate-config.yml`](examples/frigate-config.yml).
- Frigate's **MQTT broker** (Mosquitto, for example), with an account for Oizo.
- Docker and Docker Compose, on a machine that can reach Frigate and the broker.
- Disk space for the identification model (44 to 356 MB depending on the one you pick), downloaded on first launch.

## Installation

[`compose.yaml`](compose.yaml) pulls the published image (`ghcr.io/robinsimonklein/oizo`) and mounts two
volumes: `/data`, the one to back up, and `/cache`. Oizo listens on port 3000.

`OIZO_APP_SECRET` is Oizo's root secret: sessions and the encryption of the secrets it stores (Netatmo and iNaturalist tokens, the
broker password, the push notification key) derive their keys from it. The server does not start without it. Keep it stable (changing it signs
everyone out and forgets the connected services) and out of the `/data` backups: a copy of the database alone then
reveals none of them. Every variable is prefixed with `OIZO_`.

Behind an https reverse proxy, remove `ports` and set `OIZO_AUTH_URL=https://oizo.example.org`: the session cookie
becomes `Secure` and only that origin is accepted. Also set `OIZO_TRUSTED_PROXIES` to the proxy's address or network
(for example `172.16.0.0/12` for a proxy in another Docker container, or the subnet of `dokploy-network` with Dokploy,
usually `10.0.1.0/24`: `docker network inspect dokploy-network` shows it): only those addresses may name the client in
`X-Forwarded-For`, which the sign-in attempt limit counts by. Without it, the connection's address is used, so every
sign-in behind the proxy shares one limit. `TZ` sets the time of the nightly purge (UTC by default).

To build the image from the sources instead, clone the repository, run `docker build -t oizo .`, and set `image: oizo`
in `compose.yaml`.

`/health` answers `200` when Oizo runs and can read its database, `503` otherwise, without an account and without any
detail. The image already checks it (`docker ps` shows `healthy`); a monitoring tool can too. Frigate, the broker and
the cameras do not count: their state is in Settings, System.

### Volumes

| Location | Variable            | Content                                   | Back up   |
| -------- | ------------------- | ----------------------------------------- | --------- |
| `/data`  | `OIZO_DB_FILE_NAME` | `db.sqlite` (visits, settings, accounts…) | Yes       |
| `media/` | `OIZO_MEDIA_DIR`    | Images and videos copied from Frigate     | As needed |
| `cache/` | `OIZO_CACHE_DIR`    | Identification model, resized images      | No        |

`compose.yaml` puts the cache on its own volume, `/cache`. Without `OIZO_MEDIA_DIR` or `OIZO_CACHE_DIR`, `media/` and
`cache/` are in `/data`. To put the (large) media on another volume too, see
[`examples/compose.separate-volumes.yaml`](examples/compose.separate-volumes.yaml). A folder of the machine mounted on
one of them must be writable by the `node` user (uid 1000).

An installation with a single volume keeps working as it is. To give it a cache volume, take the current
`compose.yaml` (from Oizo 0.21.2 on): the cache moves there by itself at the next start. For the database and the media,
nothing moves by itself: see [How it works](docs/how-it-works.md).

### Backups

- **Back up `/data`**: the database and, unless they are on another volume, the images and videos. Leave the cache out,
  it is downloaded or computed again.
- **Stop Oizo while the copy runs** (`docker compose stop`, then `docker compose start`): a database copied while it is
  being written to may be unusable. Backup tools often have an option for it, such as "Stop service during backup" in
  Dokploy.
- **Keep `OIZO_APP_SECRET` somewhere else**, in a password manager for example: it is not in the volume, and a restored
  database without it forgets the connected services.

### First launch

1. Open Oizo: `/setup` creates the **administrator** account (username and password, no email). There is no open
   sign-up; the administrator then invites the others with a link (Settings, Users), each with its role
   (below). Do it right away: until it exists, the first person to open the application creates it.
2. The wizard connects Frigate (`http://frigate:5000`) and the MQTT broker, puts each camera on a site and places it
   on a map (optional, roughly is enough: it drives the weather and the local species list), then downloads the
   identification model.

An **invitation** is a link to send, or a QR code to show: whoever opens it chooses their username and password. It works
once, for 7 days, and can be cancelled. A forgotten password is replaced the same way, with a link that works for 24
hours. The links use the address of `OIZO_AUTH_URL`, or the one the administrator is using: set it if they are to work
outside your network.

Each account has a role, which an administrator can change at any time in Settings, Users:

| Role              | May                                                                                       |
| ----------------- | ----------------------------------------------------------------------------------------- |
| **Administrator** | Everything, including the settings, the accounts and sharing a whole site                 |
| **Ornithologist** | See everything, correct species and visits, choose portraits, say the seeds were refilled |
| **Observer**      | See everything, keep favorites and share a visit, without correcting anything             |

Lost the administrator's password? `docker compose exec oizo node scripts/reset-password.mjs [username]` sets a random
one (oldest administrator by default), prints it once and signs the account out everywhere.

An account can add **passkeys** to sign in with a fingerprint, a face or a device code instead of its password, which
keeps working: Oizo offers one after a sign-in with the password, and Settings, Passkeys lists them. Browsers only allow passkeys over https on a host name, and a passkey belongs to
that host: Oizo offers them when it is opened over https at the address of `OIZO_AUTH_URL`, and nowhere else (not on
a local IP address, not over plain http). Changing that address leaves the existing passkeys unusable.

Everything can then be changed in Settings.

### Updating

`compose.yaml` follows the latest release. Settings tells administrators when a new version is out. To update, back up
`oizo_data`, then run `docker compose pull && docker compose up -d`; database migrations run at startup. To stay on a
given version, put `OIZO_VERSION=0.6.0` (see the [releases](https://github.com/robinsimonklein/oizo/releases)) in a
`.env` file next to `compose.yaml`.

## Identification models

Oizo identifies species with models from the [Birder](https://github.com/birder-project/birder) project, converted to
ONNX by this repository. Pick one in **Settings → Identification**, where the region suited to your sites comes first:

| Region | Model    | Birder model                                    | Size   | Best for                                  |
| ------ | -------- | ----------------------------------------------- | ------ | ----------------------------------------- |
| Europe | Light    | `regnet_y_1_6g_eu-common`                       | 44 MB  | Low-power servers, fastest                |
| Europe | Balanced | `convnext_v2_tiny_eu-common`                    | 114 MB | A good balance                            |
| Europe | Accurate | `rope_vit_reg4_b14_capi-intermediate-eu-common` | 353 MB | Telling similar species apart, but slower |
| World  | Balanced | `hieradet_d_small_dino-v2-inat21`               | 141 MB | Gardens outside Europe                    |
| World  | Accurate | `rope_vit_reg4_b14_capi-inat21`                 | 356 MB | Telling similar species apart, but slower |

The European models know 707 species of Europe and the Mediterranean, and stay the most accurate there. The world
models know the 1,486 bird species of [iNaturalist 2021](https://github.com/visipedia/inat_comp/tree/master/2021), the
most observed ones of every continent: almost every bird seen in North America, most of those of Australia, Asia,
Africa and South America, less complete in the tropics.

When Frigate records a camera's sound, **Settings → Identification** also offers the
[BirdNET+ V3.0](https://zenodo.org/records/24362980) sound model (174 MB, Apache 2.0), which recognizes the birds heard
during each visit. It is optional, and does not change the species identified from the image.

Frigate only detects that there is a bird; the species is always decided by Oizo, for each bird on a crop of its own:
two species side by side at the feeder get two names. When a site has a position, only the species observed nearby
(according to [GBIF](https://www.gbif.org)) are considered, which avoids exotic guesses.

## Languages

The interface is in English, French, German and Spanish. The language is chosen, in this order, by the account's
**Language** setting (Settings), by the `oizo-locale` cookie the interface keeps, then by the browser's
`Accept-Language`; English otherwise. A new account without a setting saves the language it first used. The sign-in,
setup and welcome pages have their own switcher.

- **What follows the language**: texts, dates, hours, numbers and units (`Intl`), species names (the IOC name in each
  language; the scientific name stays the key), the Wikipedia sheet of a species, the text of push notifications (each
  recipient is written to in their own language) and the messages the server returns to the interface.
- **What does not**: server logs (English) and the sub-label written in Frigate, which is always the English (IOC)
  name of the species, so that it does not depend on who reviewed a visit.
- **Adding a language**: add its code to `LOCALES` and its `Intl` tag to `INTL_LOCALES` in
  `shared/utils/locale.ts`, copy `i18n/locales/en.json` to `i18n/locales/<code>.json` and translate it, declare it in
  the `i18n` block of `nuxt.config.ts`, and add the species names (a column in `species`, filled from
  `server/database/species.json`, see `nameColumn` in `server/utils/species.ts`). `test/unit/i18n.test.ts` checks that
  every file has the same keys and placeholders. The server reads the very same files (`server/utils/i18n.ts`).
- **Plurals**: a `count` parameter chooses the form, `"{count} visit | {count} visits"`.

## Going further

[`docs/how-it-works.md`](docs/how-it-works.md) details the grouping into visits, the player and its timeline,
identification, correcting and the review queue, the System screen and its devices, storage, weather, notifications
and media.

## Development

Node 26, pnpm. Nuxt 4 in v5 compatibility mode with Nitro 3 (release candidate), Nuxt UI, Drizzle and SQLite
(`node:sqlite`), better-auth.

```bash
pnpm install
pnpm db:push   # creates or updates the dev database (.data/)
pnpm dev
```

Before proposing a change: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`. Commits follow
[Conventional Commits](https://www.conventionalcommits.org) in English; code comments and Markdown files are in English
too (see [`CONTRIBUTING.md`](CONTRIBUTING.md)). Migrations (`pnpm db:generate`) are only generated at commit time.
`.env.example` lists the optional variables.

`pnpm dev` runs without the service worker, which the installed application uses for notifications and to move to a new
version: to try those, set `OIZO_DEV_SERVICE_WORKER=true` in `.env` and start the server again. Once it is off again, the
next page removes it from the browser.

`pnpm dev --https` serves the app over https with a self-signed certificate. With `OIZO_AUTH_URL` on `localhost`, dev
accepts both `http://` and `https://` for that address, so signing in and passkeys work either way.

To work without a feeder, `node scripts/seed-demo.mjs` fills the dev database with a week of fake visits (several
species at once, birds to review, generated images) once the application has been started and the account created; with
`ffmpeg` installed, the latest visits also get a generated video. Running it again replaces what it seeded.

To keep the dev database for a real Frigate (with `OIZO_FRIGATE_READ_ONLY=true` in `.env`, so nothing is written back to
it) and still have demo data at hand, a second instance runs next to it on port 3001, with its own database
(`.data-demo/`, see [`dev/demo/demo.env`](dev/demo/demo.env)) and build folder, no Frigate and no broker:

```bash
OIZO_DB_FILE_NAME=./.data-demo/db.sqlite pnpm db:push
pnpm dev:demo    # http://localhost:3001, create the account at /setup
pnpm seed:demo   # in another terminal
```

End-to-end tests ([Playwright](https://playwright.dev) with `@nuxt/test-utils`, in `test/e2e/`) build the application
and run it in Chromium and WebKit against a fake Frigate and an in-memory MQTT broker, with a stub identification model:
setup and the wizard, sign-in, languages, a bird's visit from Frigate to its correction, read-only Frigate, models,
site positions and staying out of search engines. They run in CI on every pull request; locally:

```bash
pnpm exec playwright install chromium webkit   # once
pnpm test:e2e                                  # or: pnpm exec playwright test --project=chromium
```

`playwright test` alone reuses the last build. Several tests wait for the tasks that run every minute (identification,
cameras, jobs): `pnpm test:e2e` builds with `E2E_FAST_TASKS=1`, which runs them every 5 seconds instead; after a plain
`pnpm build` the tests still pass, a few minutes slower. `E2E_SERVER_LOGS=1` shows the application's logs.

[`dev/staging/`](dev/staging/README.md) runs the whole chain without a feeder: the application built from the
code, a real Frigate, an MQTT broker and a fake camera that plays a feeder video aligned on the clock, or relays a live
stream (`docker compose up -d --build`).

## Credits

- Inspiration: [YA-WAMF](https://github.com/Jellman86/YetAnother-WhosAtMyFeeder) (Yet Another WhosAtMyFeeder), whose
  idea Oizo builds on.
- Identification: [Birder](https://github.com/birder-project/birder) models (Apache 2.0), converted to ONNX by this
  repository (the "Model" workflow, `models-birds-*` and `models-world-*` releases); the world ones are trained on
  [iNaturalist 2021](https://github.com/visipedia/inat_comp/tree/master/2021).
- Birds heard: [BirdNET+ V3.0](https://github.com/birdnet-team/birdnet-V3.0-dev) (Apache 2.0) by the K. Lisa Yang
  Center for Conservation Bioacoustics (Cornell Lab of Ornithology) and Chemnitz University of Technology, downloaded
  from [Zenodo](https://zenodo.org/records/24362980).
- Species names: [IOC World Bird List](https://worldbirdnames.org) 15.2 (CC BY 3.0).
- Species traits: [AVONET](https://doi.org/10.6084/m9.figshare.16586228) (CC BY 4.0).
- Species observed near you: [GBIF](https://www.gbif.org).
- Species range maps: [iNaturalist](https://www.inaturalist.org) Open Range Map Dataset (CC BY 4.0), simplified, the seasons
  worked out from [GBIF](https://www.gbif.org)'s observations, over land
  from [Natural Earth](https://www.naturalearthdata.com) (public domain).
- Site map: [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause), tiles from [OpenFreeMap](https://openfreemap.org)
  (© [OpenMapTiles](https://openmaptiles.org), data © [OpenStreetMap](https://www.openstreetmap.org/copyright)
  contributors), place search by [Photon](https://photon.komoot.io).
- Weather: [Open-Meteo](https://open-meteo.com) (CC BY 4.0), and optionally your own [Netatmo](https://dev.netatmo.com)
  station (the Netatmo logo in the settings is Netatmo's trademark, used only to identify the integration).
- Observations, sent at your request with your own account and application, or exported as an archive:
  [iNaturalist](https://www.inaturalist.org) (the iNaturalist logo in the settings is iNaturalist's trademark, used
  only to identify the service; Oizo is not endorsed by iNaturalist).
- Species descriptions: [Wikipedia](https://www.wikipedia.org) (in the language of the account) and
  [Wikidata](https://www.wikidata.org).
- Species reference photos: [Wikimedia Commons](https://commons.wikimedia.org) contributors, each under its own free
  license, credited where the photo is enlarged; the list, with authors and licenses, is
  [`server/database/photos.json`](server/database/photos.json).
- Species reference songs and calls: recordings of [xeno-canto](https://xeno-canto.org) contributors published on
  [Wikimedia Commons](https://commons.wikimedia.org), and of [iNaturalist](https://www.inaturalist.org) observers, each
  under its own free license, credited where it is played, shortened and brought to a similar volume; the list,
  with authors and licenses, is [`server/database/sounds.json`](server/database/sounds.json).
- Font: [Geist](https://github.com/vercel/geist-font) (SIL Open Font License 1.1), bundled for the text burnt into
  saved videos (`server/assets/fonts/`).
- Sign-in prints: woodblock prints by Ohara Koson (1877–1945), [Rijksmuseum](https://www.rijksmuseum.nl), Amsterdam
  (Public Domain Mark 1.0), see [credits](app/assets/prints/CREDITS.md).
- Screenshot photos: [Wikimedia Commons](https://commons.wikimedia.org) contributors, see
  [credits](docs/screenshots/CREDITS.md).

## License

[MIT](LICENSE).

---

<sub>Not to be confused with [Mr. Oizo](https://www.youtube.com/watch?v=p2OFUmv1X94), though we share a positive attitude.</sub>
