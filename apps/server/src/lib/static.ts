import { resolve, sep } from "node:path";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../context";

/**
 * Serves the built web app: real files from `dir`, and index.html for any
 * other GET so client-side routes (/p/:id, /me) load. Paths are resolved and
 * must stay inside `dir`. Hashed /assets/* are cached forever; index.html never.
 */
export function serveWebApp(dir: string): MiddlewareHandler<AppEnv> {
  const root = resolve(dir);
  const index = resolve(root, "index.html");
  return async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") return next();
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(c.req.url).pathname);
    } catch {
      return next();
    }
    const path = resolve(root, `.${pathname}`);
    if (path.startsWith(root + sep)) {
      const file = Bun.file(path);
      if (await file.exists()) {
        const immutable = pathname.startsWith("/assets/");
        c.header("Cache-Control", immutable ? "public, max-age=31536000, immutable" : "no-cache");
        c.header("Content-Type", file.type);
        return c.body(file.stream());
      }
    }
    // Unknown file-looking paths 404; everything else is a client route.
    if (/\.[a-z0-9]+$/i.test(pathname)) return next();
    c.header("Cache-Control", "no-cache");
    c.header("Content-Type", "text/html; charset=utf-8");
    return c.body(Bun.file(index).stream());
  };
}
