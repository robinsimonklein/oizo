# oizo

Garden bird feeder tracking application, plugged into Frigate. Chat with the maintainer in French; everything in the
repository is in English (see Language below).

The maintainer's own infrastructure (cameras, Frigate, MQTT broker, server) lives in a separate repository: nothing here
depends on it, and nothing specific to it belongs here.

## App

Nuxt 4 in v5 compatibility mode with Nitro 3 (release candidate), Nuxt UI, Drizzle + SQLite in WAL mode (`node:sqlite`),
better-auth. pnpm, Node 24. Commands are in `README.md`; before handing back: `pnpm lint`, `pnpm typecheck`,
`pnpm test`, `pnpm build`.

- Server: Nitro helpers are imported explicitly (`nitro`, `nitro/h3`, `nitro/runtime-config`); `server/utils/` stays
  auto-imported.
- Accounts: username and password, no email. The first account (`/setup`) is the administrator, no open sign-up.
- Do not put `allowedHosts: ['*']` in better-auth's `baseURL`: every origin would be accepted.
- Route names (pages, URL parameters, API) in English; interface texts in English, French, German and Spanish (`i18n/locales/`,
  default English).
- Code conventions: see `eslint.config.mjs` and `.prettierrc.json`.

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
  fast-forward pushes (small changes, release commits and tags via `npm version`); never force-push `main`. Feature work can
  still go through pull requests.
- No secret in version control: `.env.example` files contain none, and nothing specific to one installation (IP,
  domain, accounts).
- Publishing releases and packages, and any force-push, need the maintainer's approval.
