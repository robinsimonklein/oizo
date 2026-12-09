# Oizo

A logbook for the birds of your garden. Oizo plugs into [Frigate](https://frigate.video): it receives your camera's
detections, identifies the species, groups the comings and goings into **visits** and builds stats from them, with the
photo, video and weather of each visit.

> A personal, self-hosted project. The interface is available in English, French, German and Spanish. Inspired by
> [YA-WAMF](https://github.com/Jellman86/YetAnother-WhosAtMyFeeder), whose idea it builds on.

## What it does

- **Visits**: detections of the same bird are grouped into one visit, with its images, video, species, weather and
  time relative to sunrise.
- **Identification**: the [Birder](https://huggingface.co/birder-project/convnext_v2_tiny_eu-common) model (707 species
  of Europe) runs locally, restricted to the species plausible near you. Species names in English, French, German and Spanish.
- **One-gesture correction**: confirm, correct, merge or split a visit; a "To review" queue can be run through with the
  keyboard.
- **Stats**: visits per day and per hour, species, first sightings of the season, peak headcount, influence of rain and
  temperature.
- **Several sites**: feeder, nest box… each Frigate camera is put on a site.
- **Live view** of the camera and **notifications** (new species, rare species, first of the season) through Web Push
  / PWA.
- **English, French, German and Spanish**: dates, numbers, species names, notifications and the Wikipedia sheets follow each account's
  language (see [Languages](#languages)).
- **Your data stays at home**: a SQLite database and files in a volume; images and videos are copied from Frigate,
  which purges its own.

## Requirements

- [Frigate](https://frigate.video) 0.18 or later, with a camera detecting `bird`, snapshots (`snapshots`) enabled, and
  recording if you want videos. An example configuration is in
  [`examples/frigate-config.yml`](examples/frigate-config.yml).
- Frigate's **MQTT broker** (Mosquitto, for example), with an account for Oizo.
- Docker and Docker Compose, on a machine that can reach Frigate and the broker.
- About 114 MB for the identification model, downloaded on first launch.

## Installation

```bash
curl -O https://raw.githubusercontent.com/robinsimonklein/oizo/main/compose.yaml
docker compose up -d
```

Oizo listens on <http://localhost:3000>. [`compose.yaml`](compose.yaml) pulls the published image
(`ghcr.io/robinsimonklein/oizo`) and mounts a single volume, `/data`, which holds everything. No environment variable
is required.

Behind an https reverse proxy, remove `ports` and set `NUXT_AUTH_URL=https://oizo.example.org`: the session cookie
becomes `Secure` and only that origin is accepted. `TZ` sets the time of the nightly purge (UTC by default).

To build the image from the sources instead, clone the repository, run `docker build -t oizo .`, and set `image: oizo`
in `compose.yaml`.

### Volumes

By default everything lives in `/data`:

| Location | Variable            | Content                                                       | Back up         |
| -------- | ------------------- | ------------------------------------------------------------- | --------------- |
| `/data`  | `NUXT_DB_FILE_NAME` | `db.sqlite` (visits, settings, accounts…) and `auth-secret`   | Yes             |
| `media/` | `NUXT_MEDIA_DIR`    | Images and videos copied from Frigate                         | As needed       |
| `cache/` | `NUXT_CACHE_DIR`    | Identification model, resized images                          | No              |

To put the (large) media and the cache on other volumes, see
[`examples/compose.separate-volumes.yaml`](examples/compose.separate-volumes.yaml). A folder mounted on `/data` must be
writable by the `node` user (uid 1000). Changing a location on an existing installation moves nothing: see
[How it works](docs/how-it-works.md).

## First launch

1. Open Oizo: `/setup` creates the **administrator** account (username and password, no email). There is no open
   sign-up; the administrator then adds the other accounts. Do it right away: until it exists, the first person to
   open the application creates it.
2. The wizard connects Frigate (`http://frigate:5000`) and the MQTT broker, puts each camera on a site (position
   optional, it drives the weather and the local species list), then downloads the identification model.

Lost the administrator's password? `docker compose exec oizo node scripts/reset-password.mjs [username]` sets a random
one (oldest administrator by default), prints it once and signs the account out everywhere.

Everything can then be changed in Settings. To update, change the image tag in `compose.yaml` and run
`docker compose up -d`; database migrations run at startup.

## Languages

The interface is in English, French, German and Spanish. The language is chosen, in this order, by the account's **Language** setting
(Settings), by the `oizo-locale` cookie the interface keeps, then by the browser's `Accept-Language`; English
otherwise. A new account without a setting saves the language it first used. The sign-in, setup and welcome pages have
their own switcher.

- **What follows the language**: texts, dates, hours, numbers and units (`Intl`), species names (the IOC name in each language;
  the scientific name stays the key), the Wikipedia sheet of a species, the text of push notifications (each
  recipient is written to in their own language) and the messages the server returns to the interface.
- **What does not**: server logs (English) and the sub-label written in Frigate, which is always the English (IOC)
  name of the species, so that it does not depend on who reviewed a visit.
- **Adding a language**: add its code to `LOCALES` and its `Intl` tag to `INTL_LOCALES` in
  `shared/utils/locale.ts`, copy `i18n/locales/en.json` to `i18n/locales/<code>.json` and translate it, declare it
  in the `i18n` block of `nuxt.config.ts`, and add the species names (a column in `species`, filled from
  `server/database/species.json`, see `nameColumn` in `server/utils/species.ts`). `test/unit/i18n.test.ts` checks that every file has the same keys and
  placeholders. The server reads the very same files (`server/utils/i18n.ts`).
- **Plurals**: a `count` parameter chooses the form, `"{count} visit | {count} visits"`.

## Going further

[`docs/how-it-works.md`](docs/how-it-works.md) details the grouping into visits, identification, storage, weather,
notifications and media.

## Development

Node 24, pnpm. Nuxt 4 in v5 compatibility mode with Nitro 3 (release candidate), Nuxt UI, Drizzle and SQLite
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

End-to-end tests ([Playwright](https://playwright.dev) with `@nuxt/test-utils`, in `test/e2e/`) build the application
and run it in Chromium and WebKit against a fake Frigate and an in-memory MQTT broker, with a stub identification model:
setup and the wizard, sign-in, languages, a bird's visit from Frigate to its correction, read-only Frigate, models and
site positions. They run in CI on every pull request; locally:

```bash
pnpm exec playwright install chromium webkit   # once
pnpm test:e2e                                  # or: pnpm exec playwright test --project=chromium
```

`playwright test` alone reuses the last `pnpm build`. The two visit tests wait for the identification task, which runs
every minute. `E2E_SERVER_LOGS=1` shows the application's logs.

## Credits

- Identification: [Birder](https://github.com/birder-project/birder), model `convnext_v2_tiny_eu-common` (Apache 2.0),
  converted to ONNX by this repository (the "Model" workflow, `models-birds-*` releases).
- Species names: [IOC World Bird List](https://worldbirdnames.org) 15.2 (CC BY 3.0).
- Species traits: [AVONET](https://doi.org/10.6084/m9.figshare.16586228) (CC BY 4.0).
- Species observed near you: [GBIF](https://www.gbif.org).
- Weather: [Open-Meteo](https://open-meteo.com) (CC BY 4.0).
- Species photos and descriptions: [Wikipedia](https://www.wikipedia.org) (in the language of the account) and
  [Wikidata](https://www.wikidata.org).
- Inspiration: [YA-WAMF](https://github.com/Jellman86/YetAnother-WhosAtMyFeeder).

## License

[MIT](LICENSE).

---

<sub>Not to be confused with [Mr. Oizo](https://www.youtube.com/watch?v=p2OFUmv1X94), though we share a positive attitude.</sub>
