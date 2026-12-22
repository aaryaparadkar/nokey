import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../context";

/**
 * CSP for the app's HTML. Everything is same-origin: scripts, styles and fonts
 * are built and self-hosted, and the theme bootstrap is a file, not inline.
 * Inline style *attributes* are allowed because Shiki colours tokens with
 * them and Base UI positions popups with them; inline <style>/<script> are not,
 * except the one <style> Base UI injects to hide scrollbars, pinned by hash.
 * If a Base UI upgrade changes it, the browser console names the new hash.
 *
 * KEEP IN SYNC with apps/web/vercel.json, which sends these headers for the
 * web app when it is hosted on Vercel.
 */
const BASE_UI_SCROLLBAR_STYLE = "'sha256-kLmvWqfziFavKtqHqRsb90f006UAK2Dmd0It5Iz2KFA='";

const APP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  `style-src 'self' ${BASE_UI_SCROLLBAR_STYLE}`,
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
];

/** JSON and other non-HTML responses never need to load anything. */
const API_CSP = "default-src 'none'; frame-ancestors 'none'";

const PERMISSIONS_POLICY = [
  "publickey-credentials-get=(self)",
  "publickey-credentials-create=(self)",
  "camera=()",
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "usb=()",
  "interest-cohort=()",
].join(", ");

export function securityHeaders({ hsts }: { hsts: boolean }) {
  const appCsp = [...APP_CSP, ...(hsts ? ["upgrade-insecure-requests"] : [])].join("; ");
  return createMiddleware<AppEnv>(async (c, next) => {
    await next();
    const h = c.res.headers;
    // Routes may set a stricter CSP of their own (see /raw); keep it.
    if (!h.has("Content-Security-Policy")) {
      const html = h.get("Content-Type")?.startsWith("text/html");
      h.set("Content-Security-Policy", html ? appCsp : API_CSP);
    }
    h.set("X-Content-Type-Options", "nosniff");
    h.set("X-Frame-Options", "DENY");
    h.set("Referrer-Policy", "strict-origin-when-cross-origin");
    h.set("Permissions-Policy", PERMISSIONS_POLICY);
    h.set("Cross-Origin-Opener-Policy", "same-origin");
    h.set("Cross-Origin-Resource-Policy", "same-origin");
    if (hsts) h.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  });
}
