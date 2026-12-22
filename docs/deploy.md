# Deploying: Vercel (web) + Render (API) + Turso (database)

```
browser ──▶ https://paste.example.com  (Vercel: static app)
                 │  /api/*, /raw/*  rewritten (proxied) to
                 ▼
            https://nokey-api.onrender.com  (Render: Docker, Bun)
                 │
                 ▼
            libsql://nokey-<org>.turso.io  (Turso: hosted SQLite)
```

Vercel _proxies_ the API, so the browser only ever talks to your domain.
Cookies, CSRF checks and passkeys all see one origin, and need no CORS.

Everything here fits in the free tiers. The one catch: Render's free service
sleeps after about 15 minutes idle, and the next request takes about 50
seconds to wake it.

## 0. Pick the domain first

Passkeys are bound to the domain (`RP_ID`) forever. If you change it later,
every passkey stops working. Use your own domain, for example
`paste.example.com`, and **never sign up on `*.vercel.app` or
`*.onrender.com`**.

## 1. Turso

```sh
curl -sSfL https://get.tur.so/install.sh | bash   # or: brew install tursodatabase/tap/turso
turso auth signup
turso db create nokey
turso db show nokey --url        # → DATABASE_URL (libsql://…)
turso db tokens create nokey     # → DATABASE_AUTH_TOKEN
```

The server runs migrations itself on start, so there's nothing else to do.

## 2. Render (API)

1. Push the repo to GitHub.
2. In Render, choose **New → Blueprint** and pick the repo. It reads
   `render.yaml`.
3. Fill in the variables it asks for:
   - `RP_ID` = `paste.example.com`
   - `ORIGIN` = `https://paste.example.com`
   - `DATABASE_URL` and `DATABASE_AUTH_TOKEN` from step 1
   - `SESSION_SECRET` is generated for you; `NODE_ENV` and `TRUST_PROXY` are
     preset.
4. Deploy, then open `https://<service>.onrender.com/api/health`. It should
   say `{"ok":true}`.

## 3. Point the web app at Render

In `apps/web/vercel.json`, replace both `RENDER_HOST` with your Render host
(for example `nokey-api.onrender.com`). Commit and push.

## 4. Vercel (web)

1. **Add New → Project** and import the repo.
2. Set **Root Directory** to `apps/web`. The install, build and output
   settings come from `vercel.json`.
3. Deploy.

## 5. Domain

In Vercel, under **Project → Settings → Domains**, add `paste.example.com`.
Create the DNS record it shows (a CNAME to `cname.vercel-dns.com`) at your DNS
provider, and wait for the certificate.

## 6. Check it

On `https://paste.example.com`:

- Register, sign out, and sign in again with autofill.
- Create a normal paste and an end-to-end encrypted one.
- `/inspector` shows the origin as `https://paste.example.com`.
- In DevTools, the session cookie is `__Host-nk_session`, there are no CSP
  errors, and `/api/*` requests go to your own domain.

## 7. CLI

Set `DEFAULT_URL` in `apps/cli/src/cli.ts` to `https://paste.example.com`, or
pass `--url` once at login. Then build:

```sh
bun run --filter @nokey/cli build
apps/cli/dist/nokey login --url https://paste.example.com nk_...
```

## Notes

- **Cold starts:** to keep Render awake, point a free uptime monitor at
  `https://paste.example.com/api/health` every 10 minutes. Free-tier hours
  cover one always-on service.
- **Headers:** Vercel sends the web app's security headers from
  `vercel.json`. Keep them in sync with
  `apps/server/src/middleware/security-headers.ts`.
- **Rate limiting** reads the client IP from `X-Forwarded-For`. Anyone who
  calls the `onrender.com` URL directly can forge that header, so treat the
  limit as a speed bump.
- **Backups:** `turso db shell nokey .dump > nokey-$(date +%F).sql`.
