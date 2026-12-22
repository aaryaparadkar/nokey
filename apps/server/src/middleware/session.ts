import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../context";
import { validateApiToken } from "../db/repos/api-tokens";
import { validateSession } from "../db/repos/sessions";
import { readSessionToken, writeSessionCookie } from "../lib/session-cookie";

/** What a personal API token may reach. Everything else needs a browser session. */
const TOKEN_ROUTES: [method: string | null, path: RegExp][] = [
  [null, /^\/api\/pastes(\/|$)/],
  ["GET", /^\/api\/me\/pastes\/?$/],
  ["GET", /^\/api\/me\/?$/],
  ["GET", /^\/raw\//],
];

/**
 * Attaches `user` and `session` (or null) to every request. A request with
 * `Authorization: Bearer nk_...` is authenticated by API token instead: then
 * `session` stays null, and the token may only reach the paste routes, so a
 * leaked token can't mint more tokens, add passkeys or delete the account.
 */
export const sessionMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  c.set("user", null);
  c.set("session", null);
  c.set("apiToken", null);
  const bearer = c.req.header("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (bearer) {
    const found = await validateApiToken(c.get("deps").db, bearer);
    if (!found) throw new HTTPException(401, { message: "Invalid or revoked API token" });
    const allowed = TOKEN_ROUTES.some(
      ([m, re]) => (m === null || m === c.req.method) && re.test(c.req.path),
    );
    if (!allowed) {
      throw new HTTPException(403, { message: "API tokens can't use this endpoint" });
    }
    c.set("user", found.user);
    c.set("apiToken", found.token);
    return next();
  }
  const token = await readSessionToken(c);
  if (token) {
    const result = await validateSession(c.get("deps").db, token);
    if (result) {
      c.set("user", result.user);
      c.set("session", result.session);
      if (result.renewed) await writeSessionCookie(c, token);
    }
  }
  await next();
});

/** 401 unless signed in. Narrow with `c.get("user")!` after this. */
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get("user")) throw new HTTPException(401, { message: "Sign in required" });
  await next();
});

/** 401 unless signed in with a browser session (API tokens don't count). */
export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get("user") || !c.get("session")) {
    throw new HTTPException(401, { message: "Sign in required" });
  }
  await next();
});
