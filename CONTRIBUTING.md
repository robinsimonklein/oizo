# Contributing

- Commit messages: English, [Conventional Commits](https://www.conventionalcommits.org) (`feat:`, `fix:`, `chore:`,
  `docs:`, `refactor:`, `test:`…).
- Code comments and Markdown files (README, docs, release notes): English. The application's user interface is in English,
  French, German and Spanish (`i18n/locales/`): no hardcoded text in components, add the key to every file.
- Before opening a pull request: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
- Database changes: edit `server/database/schema.ts`, use `pnpm db:push` locally, and generate the migration
  (`pnpm db:generate`) only when committing.
- No secrets, and nothing specific to one installation (IP addresses, domains, accounts) in the repository.
