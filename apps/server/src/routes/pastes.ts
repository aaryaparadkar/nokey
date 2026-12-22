import {
  CreatePasteRequest,
  EXPIRY_OPTIONS,
  MAX_PASTE_BYTES,
  type MyPastesResponse,
  type OkResponse,
  type PasteResponse,
  type PasteSummary,
} from "@nokey/shared";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../context";
import {
  burnPaste,
  createPaste,
  deletePaste,
  getPasteById,
  incrementViews,
  isExpired,
  listPastesByUser,
} from "../db/repos/pastes";
import type { Paste, User } from "../db/schema";
import { validate } from "../lib/validate";
import { requireAuth } from "../middleware/session";

type Summary = Omit<Paste, "content">;

const toSummary = (p: Summary): PasteSummary => ({
  id: p.id,
  title: p.title,
  language: p.language,
  visibility: p.visibility,
  burnAfterRead: p.burnAfterRead,
  encrypted: p.encrypted,
  views: p.views,
  createdAt: p.createdAt.toISOString(),
  expiresAt: p.expiresAt?.toISOString() ?? null,
});

const isOwner = (p: Paste, user: User | null) => !!user && p.userId === user.id;

/**
 * The paste if this viewer may read it. Private pastes 404 for everyone but
 * the owner, so their existence never leaks.
 */
async function readablePaste(c: Context<AppEnv>, id: string) {
  const { db } = c.get("deps");
  const user = c.get("user");
  const paste = await getPasteById(db, id);
  if (paste && isExpired(paste)) await deletePaste(db, paste.id);
  else if (paste && (paste.visibility !== "private" || isOwner(paste, user))) {
    return { paste, user, db };
  }
  throw new HTTPException(404, { message: "Paste not found" });
}

/**
 * Burn-after-read pastes stay sealed for everyone but the owner until opened
 * with POST /:id/open. Link previews and prefetchers only GET, so they can't burn it.
 */
const isSealed = (p: Paste, user: User | null) => p.burnAfterRead && !isOwner(p, user);

const toResponse = (p: Paste, user: User | null, content: string | null): PasteResponse => ({
  ...toSummary(p),
  content,
  isOwner: isOwner(p, user),
});

/** JSON envelope is a little bigger than the content itself. */
const BODY_LIMIT = MAX_PASTE_BYTES * 2 + 16 * 1024;

export const pastes = new Hono<AppEnv>()
  .post(
    "/",
    bodyLimit({
      maxSize: BODY_LIMIT,
      onError: () => {
        throw new HTTPException(413, { message: "Paste is too large" });
      },
    }),
    validate("json", CreatePasteRequest),
    async (c) => {
      const body = c.req.valid("json");
      const user = c.get("user");
      if (body.visibility === "private" && !user) {
        throw new HTTPException(401, { message: "Sign in to create private pastes" });
      }
      const ttl = EXPIRY_OPTIONS[body.expiresIn];
      const paste = await createPaste(c.get("deps").db, {
        userId: user?.id ?? null,
        title: body.title || null,
        content: body.content,
        language: body.language,
        visibility: body.visibility,
        burnAfterRead: body.burnAfterRead,
        encrypted: body.encrypted,
        expiresAt: ttl === null ? null : new Date(Date.now() + ttl),
      });
      return c.json(toResponse(paste, user, paste.content), 201);
    },
  )
  .get("/:id", async (c) => {
    const { paste, user, db } = await readablePaste(c, c.req.param("id"));
    if (isSealed(paste, user)) return c.json(toResponse(paste, user, null));
    await incrementViews(db, paste.id);
    const viewed = { ...paste, views: paste.views + 1 };
    return c.json(toResponse(viewed, user, paste.content));
  })
  .post("/:id/open", async (c) => {
    const { paste, user, db } = await readablePaste(c, c.req.param("id"));
    if (!isSealed(paste, user)) {
      await incrementViews(db, paste.id);
      return c.json(toResponse({ ...paste, views: paste.views + 1 }, user, paste.content));
    }
    const burned = await burnPaste(db, paste.id);
    if (!burned) throw new HTTPException(404, { message: "Paste not found" });
    return c.json(toResponse({ ...burned, views: burned.views + 1 }, user, burned.content));
  })
  .delete("/:id", requireAuth, async (c) => {
    const { paste, user, db } = await readablePaste(c, c.req.param("id"));
    if (!isOwner(paste, user)) {
      throw new HTTPException(403, { message: "Only the owner can delete this paste" });
    }
    await deletePaste(db, paste.id);
    return c.json<OkResponse>({ ok: true });
  });

export const myPastes = new Hono<AppEnv>().get("/", requireAuth, async (c) => {
  // biome-ignore lint/style/noNonNullAssertion: guaranteed by requireAuth
  const user = c.get("user")!;
  const rows = await listPastesByUser(c.get("deps").db, user.id);
  return c.json<MyPastesResponse>({ pastes: rows.map(toSummary) });
});

/** Plain-text body. nosniff + a sandbox CSP so a browser never renders it as HTML. */
export const raw = new Hono<AppEnv>().get("/:id", async (c) => {
  const { paste, user, db } = await readablePaste(c, c.req.param("id"));
  c.header("Content-Type", "text/plain; charset=utf-8");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Content-Security-Policy", "default-src 'none'; sandbox");
  c.header("Cache-Control", "private, no-store");
  if (isSealed(paste, user)) {
    return c.body("This paste self-destructs after reading. Open it in the browser.\n", 403);
  }
  await incrementViews(db, paste.id);
  return c.body(paste.content);
});
