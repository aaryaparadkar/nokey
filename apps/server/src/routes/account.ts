import {
  DeleteAccountRequest,
  type OkResponse,
  type RecoveryCodesResponse,
  type RecoveryCodesStatus,
  type RevokeOthersResponse,
  type SessionInfo,
  type SessionsResponse,
} from "@nokey/shared";
import { eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../context";
import { recoveryCodeStatus, regenerateRecoveryCodes } from "../db/repos/recovery-codes";
import { listSessionsForUser, revokeOtherSessions, revokeSessionById } from "../db/repos/sessions";
import { type Session, users } from "../db/schema";
import { clearSessionCookie } from "../lib/session-cookie";
import { validate } from "../lib/validate";
import { requireSession } from "../middleware/session";

const auth = (c: Context<AppEnv>) => {
  const user = c.get("user");
  const session = c.get("session");
  if (!user || !session) throw new HTTPException(401, { message: "Sign in required" });
  return { user, session, db: c.get("deps").db };
};

const toSessionInfo = (s: Session, currentId: string): SessionInfo => ({
  id: s.id,
  userAgent: s.userAgent,
  via: s.via,
  createdAt: s.createdAt.toISOString(),
  lastSeenAt: s.lastSeenAt?.toISOString() ?? null,
  current: s.id === currentId,
});

export const recoveryCodes = new Hono<AppEnv>()
  .use(requireSession)
  .get("/", (c) => {
    const { user, db } = auth(c);
    const s = recoveryCodeStatus(db, user.id);
    return c.json<RecoveryCodesStatus>({ ...s, createdAt: s.createdAt?.toISOString() ?? null });
  })
  /** Generate a new set; any old codes stop working. */
  .post("/", (c) => {
    const { user, db } = auth(c);
    c.header("Cache-Control", "no-store");
    return c.json<RecoveryCodesResponse>({ codes: regenerateRecoveryCodes(db, user.id) }, 201);
  });

export const sessionsRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get("/", (c) => {
    const { user, session, db } = auth(c);
    const rows = listSessionsForUser(db, user.id);
    return c.json<SessionsResponse>({ sessions: rows.map((s) => toSessionInfo(s, session.id)) });
  })
  .post("/revoke-others", (c) => {
    const { user, session, db } = auth(c);
    return c.json<RevokeOthersResponse>({ revoked: revokeOtherSessions(db, user.id, session.id) });
  })
  .delete("/:id", (c) => {
    const { user, session, db } = auth(c);
    const id = c.req.param("id");
    if (!revokeSessionById(db, user.id, id)) {
      throw new HTTPException(404, { message: "Session not found" });
    }
    if (id === session.id) clearSessionCookie(c);
    return c.json<OkResponse>({ ok: true });
  });

/** Delete the account. Passkeys, sessions, recovery codes and pastes cascade with it. */
export const deleteAccount = new Hono<AppEnv>().delete(
  "/",
  requireSession,
  validate("json", DeleteAccountRequest),
  (c) => {
    const { user, db } = auth(c);
    db.delete(users).where(eq(users.id, user.id)).run();
    clearSessionCookie(c);
    return c.json<OkResponse>({ ok: true });
  },
);
