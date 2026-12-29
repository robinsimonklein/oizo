# oizo

Garden bird feeder tracking application, plugged into Frigate. Chat with the maintainer in French; everything in the
repository is in English (see Language below).

The maintainer's own infrastructure (cameras, Frigate, MQTT broker, server) lives in a separate repository: nothing here
depends on it, and nothing specific to it belongs here.

## App

Nuxt 4 in v5 compatibility mode with Nitro 3 (release candidate), Nuxt UI, Drizzle + SQLite in WAL mode (`node:sqlite`),
better-auth. pnpm, Node 26. Commands are in `README.md`; before handing back: `pnpm lint`, `pnpm typecheck`,
`pnpm test`, `pnpm build`.

- Server: Nitro helpers are imported explicitly (`nitro`, `nitro/h3`, `nitro/runtime-config`); `server/utils/` stays
  auto-imported, so a handler does not import from it. Exceptions: its sub-folders (`integrations/`, `monitor/`), types,
  and a handler that a unit test imports (the tests run without Nitro's auto-imports).
- Validation: what a request brings goes through h3's validated readers with a zod schema, never `readBody`,
  `getQuery` or `getRouterParam` followed by `safeParse`: `readValidatedBody`, `getValidatedQuery`, and for route ids
  and `?site=` the helpers of `server/utils/params.ts` (`routeId`, `siteQuery`, `idSchema`). A refusal that the
  interface shows passes `refusedAs(event, 'errors.…')` as third argument to keep its translated message; otherwise
  h3's default 400 is fine. Exceptions: a handler that answers `{ ok: false, error }` instead of throwing, or that
  completes the body before validating it (`settings/`). Answers of external APIs are parsed with a schema too, not
  cast.
- Accounts: username and password, no email. The first account (`/setup`) is the administrator, no open sign-up.
- Do not put `allowedHosts: ['*']` in better-auth's `baseURL`: every origin would be accepted.
- Route names (pages, URL parameters, API) in English; interface texts in English, French, German and Spanish (`i18n/locales/`,
  default English).
- Code conventions: see `eslint.config.mjs` and `.prettierrc.json`.

## Domain

- A detection is one bird, as Frigate tracked it. A visit is a moment of activity on a site, whatever the species: it
  lasts until no bird has been seen for the visit gap. Its species are computed from its detections (`visit_species`),
  so a list, a count or a correction is per species of a visit, or per bird, never "the visit's species".
- A visit's page is built around the application's own player (`VisitPlayer`), its timeline of the birds
  (`VisitTimeline`) and the review line under the video (`VisitReview`), which the "To review" queue shares.
- `docs/how-it-works.md` describes the behavior in detail (grouping, identification, player, correcting, media): read
  the matching section before changing one of these, and update it in the same change.

## Demo data and screenshots

- `node scripts/seed-demo.mjs` fills a development database with fake visits (drawn birds, generated videos). Never
  run it against a real installation's database.
- The README's screenshots (`docs/screenshots/`, WebP) show a separate demo instance: its own database, an afternoon
  of invented visits, bird photos from Wikimedia Commons credited in `docs/screenshots/CREDITS.md`. Desktop
  1440×900 at 2×, phone 393×659 at 3×, English, light theme. Retake them when a screen they show changes noticeably,
  and keep the credits to the photos actually used.

## Language

- Commit messages: English, Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`…).
- Code comments: English.
- Markdown files (README, docs, CONTRIBUTING, NOTICE, release notes, release titles): English.
- The application's user interface is in English (default), French, German and Spanish: every text goes through `t()` with a key in
  every file of `i18n/locales/`; server texts use `server/utils/i18n.ts`. Species names are stored locally
  in all languages.
- Keep the four languages (`en`, `fr`, `de`, `es`) up to date together: any new or changed text, and any new species
  name, goes into every `i18n/locales/` file (and `species.json`) in the same change, never in English and French only.

## Database

- Claude may edit `schema.ts` and the database. One exception: better-auth tables are written by hand (structure:
  <https://better-auth.com/docs/concepts/database>), without better-auth's migration tool.
- Table names in the singular.
- Locally, `pnpm db:push`. Migrations (`pnpm db:generate`) are only generated at commit time.

## Git and secrets

- Commits, pushes to feature branches and opening or updating pull requests are allowed without asking.
- `main` is protected for everyone but the repository admin, who can bypass it. Claude may push directly to `main` with plain
  fast-forward pushes (release commits and tags via `npm version` included); never force-push `main`.
- Pull requests are for real features and large pieces of work only. Everything else (fixes, adjustments, docs, chores)
  is committed straight to `main`, once the checks pass.
- No secret in version control: `.env.example` files contain none, and nothing specific to one installation (IP,
  domain, accounts).
- Publishing releases and packages, and any force-push, need the maintainer's approval.
