# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub:
**Security → Report a vulnerability** on
[the repository](https://github.com/aaryaparadkar/nokey/security/advisories/new).
Don't open a public issue or pull request for it.

Include what you found, how to reproduce it, and what an attacker could do
with it. You should hear back within a week. Once a fix ships, you'll be
credited in the advisory unless you'd rather not be.

## Supported versions

Only the latest commit on `master` is supported.

## What's in scope

Anything that lets someone:

- sign in as another user, or keep access after a session, token or passkey
  is revoked;
- read a private paste, an encrypted paste's plaintext, or a burn-after-reading
  paste more than once;
- use an API token beyond the paste endpoints;
- run script in the nokey origin (XSS, CSP bypass);
- forge state-changing requests from another site (CSRF).

## The security model, briefly

- **Accounts are passkeys.** The server stores public keys only. Origin and RP
  ID are checked on every ceremony, so a lookalike domain can't use your
  passkey.
- **Sessions** are random tokens stored hashed, in a signed `HttpOnly`,
  `SameSite=Lax` cookie (`__Host-` prefixed in production). State-changing
  requests must come from an allowed `Origin`.
- **Recovery codes and API tokens** are stored as SHA-256 hashes and shown
  once. Tokens are limited to paste endpoints.
- **End-to-end encrypted pastes** are AES-256-GCM, and the key lives only in
  the URL fragment. The server still serves the JavaScript that encrypts, so a
  compromised server could ship code that leaks keys. This is the known limit
  of encryption in a web app.
- **Headers:** strict CSP with no inline scripts and no third-party origins,
  `nosniff`, `frame-ancestors 'none'`, and HSTS in production. `/raw` is served
  as sandboxed `text/plain`.

More detail is in [docs/architecture.md](docs/architecture.md).
