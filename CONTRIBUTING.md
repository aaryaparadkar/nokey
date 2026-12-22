# Contributing to nokey

Thanks for helping. nokey aims to stay small enough to read in an afternoon,
so the bar for new features is "does this make passkeys or pasting clearly
better?" Open an issue to talk it through before starting anything large.

## Setup

```sh
bun install      # also installs the lefthook git hooks
bun run dev      # API on :3000, web on :5173
```

## Before you open a pull request

```sh
bun test
bun run typecheck
bun run lint
bun run lint:sodium   # only if you touched apps/web
```

The pre-commit hook runs Biome and the type check for you.

## Ground rules

- **Tests come with changes.** Server behaviour is tested through the real
  HTTP app (`createTestApp()` in `apps/server/src/test/app.ts`). For anything
  involving passkeys, use the `SoftAuthenticator` rather than mocking WebAuthn.
- **Validate at the edge with zod.** Request and response shapes live in
  `packages/shared/src/schemas`, so the server, web app and CLI agree.
- **Schema changes need a migration.** Edit `apps/server/src/db/schema.ts`, then
  run `bun run db:generate --name <what_changed>` and commit the generated SQL.
- **UI uses Sodium.** Build screens from `apps/web/src/components/sodium/ui`,
  and keep `lint:sodium` clean. Don't edit the Sodium components to suit one
  screen.
- **No new third-party scripts, fonts or requests in the web app.** The CSP is
  strict on purpose, and the E2E encryption relies on it.
- **Security-sensitive code** (anything under `webauthn/`, `middleware/`,
  sessions, tokens, recovery codes, `e2e.ts`) gets a comment saying _why_, not
  just what.

## Commit messages

Conventional commits: `feat: ...`, `fix: ...`, `docs: ...`, `test: ...`,
`refactor: ...`, `chore: ...`.

## Reporting security issues

Don't open a public issue. See [SECURITY.md](SECURITY.md).
