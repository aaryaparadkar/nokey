# Self-hosting

nokey is one Bun process and one SQLite database: a local file, or Turso. For the Vercel + Render + Turso setup, see [deploy.md](deploy.md). There's also a `Dockerfile` at the repo root. It needs HTTPS on a real domain,
because passkeys only work in a secure context.

## Configuration

Set these in the environment (`apps/server/.env.example` has them all):

| Variable              | Default                 |                                                                                                                                       |
| --------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`            | `development`           | Set `production`: Secure + `__Host-` cookies, HSTS, required secret.                                                                  |
| `PORT`                | `3000`                  |                                                                                                                                       |
| `RP_ID`               | `localhost`             | Your domain, without scheme or port: `paste.example.com`.                                                                             |
| `RP_NAME`             | `nokey`                 | Shown by the passkey prompt.                                                                                                          |
| `ORIGIN`              | `http://localhost:5173` | Exact origin(s) the site is served from, comma-separated: `https://paste.example.com`. The host must be `RP_ID` or a subdomain of it. |
| `SESSION_SECRET`      | dev value               | **Required in production.** At least 32 characters: `openssl rand -base64 48`.                                                        |
| `DATABASE_URL`        | `file:./data/nokey.db`  | libSQL URL: `file:` for a local SQLite file (on persistent storage), or `libsql://…` for Turso.                                       |
| `DATABASE_AUTH_TOKEN` | unset                   | Required for `libsql://` URLs.                                                                                                        |
| `WEB_DIST`            | unset                   | Path to the built web app, so the server serves it: `../web/dist`.                                                                    |
| `TRUST_PROXY`         | `false`                 | `true` only behind a proxy that sets `X-Forwarded-For`; used for rate limiting.                                                       |

The server checks `RP_ID` against `ORIGIN` at startup and refuses to boot on a
mismatch.

> **Pick `RP_ID` carefully.** Every passkey is bound to it. If you change it
> later, every existing passkey stops working, and users can get back in only
> with recovery codes.

## Run it

```sh
bun install
bun run build                         # builds apps/web/dist
cd apps/server
NODE_ENV=production \
RP_ID=paste.example.com ORIGIN=https://paste.example.com \
SESSION_SECRET="$(openssl rand -base64 48)" \
DATABASE_URL=file:/var/lib/nokey/nokey.db WEB_DIST=../web/dist TRUST_PROXY=true \
bun src/index.ts
```

Keep `SESSION_SECRET` the same across restarts; changing it signs everyone out.
Migrations run automatically on start.

Put a TLS-terminating reverse proxy in front. With Caddy:

```
paste.example.com {
    reverse_proxy localhost:3000
}
```

## Backups

Everything is in the database. For a local file, back it up live with:

```sh
sqlite3 /var/lib/nokey/nokey.db ".backup /backups/nokey-$(date +%F).db"
```

## Upgrading

Pull, then `bun install` and `bun run build`, then restart. New migrations
apply on boot.

On Turso: `turso db shell <db> .dump > backup.sql`.
