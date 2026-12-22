import { Hono } from "hono";
import { logger } from "hono/logger";
import type { AppDeps, AppEnv } from "./context";
import { sweepExpiredPastes } from "./db/repos/pastes";
import { serveWebApp } from "./lib/static";
import { csrf } from "./middleware/csrf";
import { errorHandler, notFoundHandler } from "./middleware/error";
import { createRateLimiter, type RateLimitConfig } from "./middleware/rate-limit";
import { securityHeaders } from "./middleware/security-headers";
import { sessionMiddleware } from "./middleware/session";
import { deleteAccount, recoveryCodes, sessionsRoutes } from "./routes/account";
import { apiTokensRoutes } from "./routes/api-tokens";
import { auth } from "./routes/auth";
import { health } from "./routes/health";
import { me } from "./routes/me";
import { passkeys } from "./routes/passkeys";
import { myPastes, pastes, raw } from "./routes/pastes";

/** 20 back to back, then one every 3s per IP. Plenty for humans, slow for scripts. */
export const DEFAULT_AUTH_RATE_LIMIT: RateLimitConfig = { capacity: 20, refillPerMinute: 20 };

export type CreateAppOptions = {
  log?: boolean;
  /** Token bucket for /api/auth/*; false disables it. */
  authRateLimit?: RateLimitConfig | false;
  /** How often to delete expired pastes; false disables the sweep (reads still check expiry). */
  sweepIntervalMs?: number | false;
  /** Send HSTS and upgrade-insecure-requests. On in production (HTTPS). */
  hsts?: boolean;
  /** Built web app to serve (apps/web/dist). Unset in dev, where Vite serves it. */
  webDist?: string;
};

export function createApp(
  deps: AppDeps,
  {
    log = true,
    authRateLimit = DEFAULT_AUTH_RATE_LIMIT,
    sweepIntervalMs = 60_000,
    hsts = false,
    webDist,
  }: CreateAppOptions = {},
) {
  const app = new Hono<AppEnv>();
  const authLimiter = authRateLimit ? createRateLimiter(authRateLimit) : null;
  if (log) app.use(logger());
  app.use(securityHeaders({ hsts }));
  app.use(async (c, next) => {
    c.set("deps", deps);
    await next();
  });
  if (authLimiter) {
    app.use("/api/auth/*", authLimiter.middleware);
    setInterval(authLimiter.sweep, 5 * 60_000).unref();
  }
  if (sweepIntervalMs) {
    setInterval(() => sweepExpiredPastes(deps.db).catch(console.error), sweepIntervalMs).unref();
  }
  app.use("/api/*", csrf, sessionMiddleware);
  app.use("/raw/*", sessionMiddleware);
  app.route("/api/health", health);
  app.route("/api/auth", auth);
  app.route("/api/me/pastes", myPastes);
  app.route("/api/me/passkeys", passkeys);
  app.route("/api/me/recovery-codes", recoveryCodes);
  app.route("/api/me/sessions", sessionsRoutes);
  app.route("/api/me/tokens", apiTokensRoutes);
  app.route("/api/me", me);
  app.route("/api/me", deleteAccount);
  app.route("/api/pastes", pastes);
  app.route("/raw", raw);
  if (webDist) app.use(serveWebApp(webDist));
  app.onError(errorHandler);
  app.notFound(notFoundHandler);
  return app;
}

export type App = ReturnType<typeof createApp>;
