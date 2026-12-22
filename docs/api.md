# HTTP API

Everything is JSON unless noted. Request and response schemas live in
`packages/shared/src/schemas`. Errors look like:

```json
{ "error": { "code": "not_found", "message": "Paste not found" } }
```

**Auth** is a session cookie (the web app) or `Authorization: Bearer nk_...`
(API tokens). State-changing requests that send cookies must also send an
allowed `Origin` header; browsers do this for you.

The "Token" column says whether an API token can call an endpoint.

## Pastes

| Method   | Path                   | Auth     | Token |                                                                                  |
| -------- | ---------------------- | -------- | ----- | -------------------------------------------------------------------------------- |
| `POST`   | `/api/pastes`          | optional | yes   | Create. Body below. `private` needs auth.                                        |
| `GET`    | `/api/pastes/:id`      | optional | yes   | Read. `content` is `null` for a sealed burn-after-reading paste. Counts a view.  |
| `POST`   | `/api/pastes/:id/open` | optional | yes   | Reveal a burn-after-reading paste, which deletes it.                             |
| `DELETE` | `/api/pastes/:id`      | owner    | yes   | Delete.                                                                          |
| `GET`    | `/api/me/pastes`       | required | yes   | Your pastes, newest first, without content.                                      |
| `GET`    | `/raw/:id`             | optional | yes   | `text/plain` body. 403 for a sealed burn paste; ciphertext for an encrypted one. |

Create body:

```jsonc
{
  "content": "string", // required; ≤ 512 KB of UTF-8
  "title": "string", // optional, ≤ 200 chars
  "language": "typescript", // Shiki id, default "plaintext"
  "visibility": "unlisted", // "public" | "unlisted" | "private"
  "expiresIn": "never", // "10m" | "1h" | "1d" | "1w" | "never"
  "burnAfterRead": false,
  "encrypted": false // true: content is "v1.<ciphertext>", no title, language "plaintext"
}
```

```sh
curl -s localhost:3000/api/pastes -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $NOKEY_TOKEN" \
  -d '{"content":"hello","expiresIn":"1d"}'
```

## Account

These need a browser session. API tokens get 403.

| Method         | Path                                   |                                                                           |
| -------------- | -------------------------------------- | ------------------------------------------------------------------------- |
| `GET`          | `/api/me`                              | Current user (tokens allowed). 401 when signed out.                       |
| `DELETE`       | `/api/me`                              | Delete the account. Body `{ "confirm": true }`.                           |
| `GET`          | `/api/me/passkeys`                     | List passkeys.                                                            |
| `POST`         | `/api/me/passkeys/options` → `/verify` | Add a passkey (a registration ceremony).                                  |
| `PATCH`        | `/api/me/passkeys/:id`                 | Rename: `{ "nickname": "..." }`.                                          |
| `DELETE`       | `/api/me/passkeys/:id`                 | Remove. Refused for the last passkey.                                     |
| `GET` / `POST` | `/api/me/recovery-codes`               | Status / generate a new set (shown once).                                 |
| `GET`          | `/api/me/sessions`                     | List sessions.                                                            |
| `POST`         | `/api/me/sessions/revoke-others`       | Sign out everywhere else.                                                 |
| `DELETE`       | `/api/me/sessions/:id`                 | Sign out one session.                                                     |
| `GET` / `POST` | `/api/me/tokens`                       | List / create an API token: `{ "name": "..." }`. The token is shown once. |
| `DELETE`       | `/api/me/tokens/:id`                   | Revoke a token.                                                           |

## Sign-in

Rate limited per IP. See [how-webauthn-works.md](how-webauthn-works.md) for
what each step carries.

| Method | Path                         |                                                            |
| ------ | ---------------------------- | ---------------------------------------------------------- |
| `POST` | `/api/auth/register/options` | `{ "handle"? }` → creation options.                        |
| `POST` | `/api/auth/register/verify`  | `{ "handle"?, "response" }` → user, plus a session cookie. |
| `POST` | `/api/auth/login/options`    | Request options (usernameless).                            |
| `POST` | `/api/auth/login/verify`     | `{ "response" }` → user, plus a session cookie.            |
| `POST` | `/api/auth/recover`          | `{ "code" }`: sign in with a recovery code.                |
| `POST` | `/api/auth/logout`           | End this session.                                          |

## Other

`GET /api/health` returns `{ "ok": true }`.
