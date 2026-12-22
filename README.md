# nokey

A pastebin you sign in to with a passkey, and nothing else. No passwords, no
emails, no usernames to remember.

nokey is two things at once:

- **A useful pastebin.** Syntax highlighting, expiry, burn after reading,
  end-to-end encryption, private pastes, a CLI.
- **A readable reference for passkeys.** The WebAuthn code is small, commented
  and tested. The built-in **ceremony inspector** decodes every passkey
  ceremony your browser runs, byte by byte, and redoes the server's checks in
  front of you.

## Features

|                           |                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Passkey-only accounts** | Sign up with a handle and a passkey. Sign in with autofill or one button, no username typed.                                                     |
| **Passkey management**    | Add several passkeys (phone, laptop, security key), rename them, see which provider holds each one. You can't delete your last one.              |
| **Recovery codes**        | Ten one-time codes, stored hashed, for when every passkey is gone. A recovery sign-in nudges you to add a new passkey.                           |
| **Sessions**              | See where you're signed in and sign out other devices.                                                                                           |
| **Pastes**                | Shiki highlighting for 28 languages, public / unlisted / private, expiry from 10 minutes to never, raw view.                                     |
| **Burn after reading**    | The first reader destroys it. Link previews and prefetchers can't, because opening takes a POST.                                                 |
| **End-to-end encryption** | AES-256-GCM in the browser. The key is only in the link's `#fragment`, which browsers never send to a server.                                    |
| **Ceremony inspector**    | `/inspector` decodes client data, authenticator data, flags, COSE keys and attestation, and shows each check that makes passkeys phishing-proof. |
| **API tokens and CLI**    | `cat log.txt \| nokey` prints a link. Tokens can only touch pastes, never the account.                                                           |

## Quick start

You need [Bun](https://bun.sh) 1.3 or newer.

```sh
git clone https://github.com/aaryaparadkar/nokey.git
cd nokey
bun install
bun run dev
```

Open <http://localhost:5173>. The API runs on port 3000 and Vite proxies
`/api` and `/raw` to it. The database is created and migrated on first start,
in `apps/server/data/nokey.db`.

Passkeys need a secure context. `http://localhost` counts, so dev works
without HTTPS. For a passkey on your phone, use a tunnel with a real HTTPS
domain and set `RP_ID` and `ORIGIN` to match (see
[self-hosting](docs/self-hosting.md)).

## The CLI

```sh
bun run --filter @nokey/cli build     # standalone binary in apps/cli/dist/nokey
nokey login --url https://your.host nk_...   # token from the Account page
nokey main.go                         # prints the link
git diff | nokey -l diff -x 1d
nokey -e -b secrets.env               # encrypted, burns after reading
nokey get https://your.host/p/abc123XYZ_#key
```

See [docs/cli.md](docs/cli.md).

## How it's built

```
apps/server     Bun + Hono + SQLite/libSQL (Drizzle; Turso in production). WebAuthn via @simplewebauthn/server.
apps/web        React 19 + Vite + TanStack Query, on the Sodium design system.
apps/cli        The nokey command-line client.
packages/shared zod schemas, the E2E crypto and the passkey provider table,
                shared by all three.
```

- [Architecture](docs/architecture.md): request flow, data model and security
  decisions.
- [How WebAuthn works](docs/how-webauthn-works.md): the passkey ceremonies,
  in the order you meet them in the code.
- [HTTP API](docs/api.md): every endpoint.
- [Self-hosting](docs/self-hosting.md): configuration and running in production.
- [Deploying](docs/deploy.md): Vercel + Render + Turso, step by step.

## Development

```sh
bun run dev          # server + web, with reload
bun test             # all tests (server, shared, web decoders, CLI)
bun run typecheck    # tsc -b across the workspace
bun run lint         # Biome
bun run lint:sodium  # design-system rules for apps/web
bun run db:generate  # new migration after editing apps/server/src/db/schema.ts
```

The server tests drive real WebAuthn ceremonies with a software authenticator
(`apps/server/src/test/soft-authenticator.ts`), so registration, sign-in and
recovery are tested end to end without a browser.

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request, and
[SECURITY.md](SECURITY.md) before reporting a vulnerability.

## License

[MIT](LICENSE)
