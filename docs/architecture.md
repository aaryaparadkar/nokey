# Architecture

nokey is a Bun monorepo with one server, one web app, one CLI and a shared
package. In production the server serves the built web app too, so a deploy
is a single process and a single SQLite database (a local file, or Turso).

```
browser ── HTTPS ──▶ Hono server ──▶ SQLite / Turso (libSQL + Drizzle)
   │                   │
   │  passkey          ├─ /api/*   JSON API (zod-validated)
   │  ceremonies       ├─ /raw/*   plain-text pastes
   ▼                   └─ /*       built web app (WEB_DIST)
authenticator
                  nokey CLI ── Authorization: Bearer nk_... ──▶ /api/pastes, /raw
```

## Packages

| Path              | What it is                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/server`     | Hono app (`src/app.ts`), wired by `src/index.ts`. Routes in `src/routes`, data access in `src/db/repos`, WebAuthn in `src/webauthn`. |
| `apps/web`        | React 19 single-page app. Pages in `src/pages`, the API client in `src/lib/api.ts`, passkey ceremonies in `src/lib/passkey.ts`.      |
| `apps/cli`        | The `nokey` command. `src/cli.ts` takes its I/O as a parameter so the tests can run it against the real app in memory.               |
| `packages/shared` | zod schemas for every request and response, the E2E crypto (`e2e.ts`) and the AAGUID → provider name table.                          |

## Request pipeline

`createApp()` applies middleware in this order:

1. **Security headers** on every response: CSP, `nosniff`, `Referrer-Policy`,
   `frame-ancestors 'none'`, and HSTS in production.
2. **Rate limit** on `/api/auth/*`: a token bucket per client IP, 20 at once
   and then one every 3 seconds. `TRUST_PROXY` decides whether the IP comes from
   `X-Forwarded-For`.
3. **CSRF** on `/api/*`: a state-changing request must carry an allowed
   `Origin`. A request with no `Origin` passes only if it carries no cookies,
   so curl and the CLI work and a cross-site form can't.
4. **Session**: reads the signed session cookie, or an `Authorization: Bearer`
   API token, and attaches `user` (plus `session` or `apiToken`).
5. **Routes**, then the static web app, and a JSON error handler.

## Data model

| Table            | Notes                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| `users`          | `id` is random bytes and doubles as the WebAuthn user handle, so it reveals nothing. `handle` is the display name. |
| `credentials`    | One row per passkey: COSE public key, sign counter, transports, backup flags, AAGUID, nickname.                    |
| `challenges`     | Single-use, expire after 5 minutes, deleted when consumed.                                                         |
| `sessions`       | `id` is the SHA-256 of the cookie token. 30-day sliding expiry; `via` records passkey or recovery sign-in.         |
| `recovery_codes` | SHA-256 hashes of ten one-time codes.                                                                              |
| `api_tokens`     | SHA-256 hash, name, and a 7-character prefix for display.                                                          |
| `pastes`         | Content, language, visibility, expiry, burn and encrypted flags, view count.                                       |

Deleting a user cascades to everything they own. Migrations live in
`apps/server/drizzle` and run when the server starts. Account deletion
deletes child rows explicitly too, since a remote libSQL connection may not
enforce foreign keys.

## Security decisions

**Passkeys only.** With no passwords or email, there is no credential to
phish, stuff or reset by email. The browser binds each passkey to the RP ID
and stamps the real origin into `clientDataJSON`; the server checks both. See
[how-webauthn-works.md](how-webauthn-works.md).

**Losing access.** Users can register several passkeys, and the server refuses
to delete the last one. Recovery codes are the fallback: each works once and
creates a session marked `via: "recovery"`, which the UI uses to push for a
new passkey.

**Secrets at rest.** Session tokens, recovery codes and API tokens are high
entropy, so they're stored as unsalted SHA-256. A leaked database can't be
replayed. Plain values are shown once and never logged.

**Cookies.** `HttpOnly`, `SameSite=Lax`, HMAC-signed, `Secure` with the
`__Host-` prefix in production. Sessions renew once past half their lifetime,
so active users stay signed in without a write on every request.

**API tokens can't escalate.** A bearer token reaches only the paste routes,
`GET /api/me` and `/raw`. Anything else returns 403, and account routes also
require a cookie session (`requireSession`), as a second guard.

**Private pastes 404** for everyone but the owner, so you can't probe whether
one exists.

**Burn after reading** pastes come back sealed (`content: null`) on GET. Only
`POST /api/pastes/:id/open` reveals one, reading and deleting it in one
transaction, so two readers can't both get it and link unfurlers can't burn it.

**End-to-end encryption.** The browser (or CLI) encrypts `{title, content,
language}` with AES-256-GCM under a fresh random key and uploads
`v1.<base64url(iv ‖ ciphertext)>`. The key goes only in the link's `#fragment`.
The server checks the format and refuses a plaintext title or language on an
encrypted paste. Trust still depends on the JavaScript the server serves; the
strict CSP and the lack of third-party scripts keep that surface small.

**`/raw` is inert.** It's `text/plain` with `nosniff` and a `sandbox` CSP, so a
paste of HTML can never run as a page on the nokey origin.

## Frontend notes

- Shiki loads lazily, along with only the grammar a paste needs.
- `src/lib/ceremony-log.ts` keeps the last 10 passkey ceremonies in memory for
  the inspector. They're never stored or sent anywhere.
- The CSP allows no inline scripts. The theme bootstrap lives in
  `public/theme-init.js`, and Base UI's one injected style is allowed by hash.
