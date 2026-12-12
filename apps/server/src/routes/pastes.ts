import {
  CreatePasteRequest,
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
  createPaste,
  deletePaste,
  getPasteById,
  incrementViews,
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
function readablePaste(c: Context<AppEnv>, id: string) {
  const { db } = c.get("deps");
  const user = c.get("user");
  const paste = getPasteById(db, id);
  if (!paste || (paste.visibility === "private" && !isOwner(paste, user))) {
    throw new HTTPException(404, { message: "Paste not found" });
  }
  return { paste, user, db };
}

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
    (c) => {
      const body = c.req.valid("json");
      const user = c.get("user");
      if (body.visibility === "private" && !user) {
        throw new HTTPException(401, { message: "Sign in to create private pastes" });
      }
      const paste = createPaste(c.get("deps").db, {
        userId: user?.id ?? null,
        title: body.title || null,
        content: body.content,
        language: body.language,
        visibility: body.visibility,
      });
      return c.json<PasteResponse>(
        { ...toSummary(paste), content: paste.content, isOwner: !!user },
        201,
      );
    },
  )
  .get("/:id", (c) => {
    const { paste, user, db } = readablePaste(c, c.req.param("id"));
    incrementViews(db, paste.id);
    return c.json<PasteResponse>({
      ...toSummary({ ...paste, views: paste.views + 1 }),
      content: paste.content,
      isOwner: isOwner(paste, user),
    });
  })
  .delete("/:id", requireAuth, (c) => {
    const { paste, user, db } = readablePaste(c, c.req.param("id"));
    if (!isOwner(paste, user)) {
      throw new HTTPException(403, { message: "Only the owner can delete this paste" });
    }
    deletePaste(db, paste.id);
    return c.json<OkResponse>({ ok: true });
  });

export const myPastes = new Hono<AppEnv>().get("/", requireAuth, (c) => {
  // biome-ignore lint/style/noNonNullAssertion: guaranteed by requireAuth
  const user = c.get("user")!;
  const rows = listPastesByUser(c.get("deps").db, user.id);
  return c.json<MyPastesResponse>({ pastes: rows.map(toSummary) });
});

/** Plain-text body. nosniff + a sandbox CSP so a browser never renders it as HTML. */
export const raw = new Hono<AppEnv>().get("/:id", (c) => {
  const { paste, db } = readablePaste(c, c.req.param("id"));
  incrementViews(db, paste.id);
  c.header("Content-Type", "text/plain; charset=utf-8");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Content-Security-Policy", "default-src 'none'; sandbox");
  c.header("Cache-Control", "private, no-store");
  return c.body(paste.content);
});
