import {
  type ApiTokenInfo,
  type ApiTokensResponse,
  CreateApiTokenRequest,
  type CreateApiTokenResponse,
  type OkResponse,
} from "@nokey/shared";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../context";
import {
  countApiTokens,
  createApiToken,
  listApiTokens,
  MAX_TOKENS_PER_USER,
  revokeApiToken,
} from "../db/repos/api-tokens";
import type { ApiToken } from "../db/schema";
import { validate } from "../lib/validate";
import { requireSession } from "../middleware/session";

const toInfo = (t: ApiToken): ApiTokenInfo => ({
  id: t.id,
  name: t.name,
  prefix: t.prefix,
  createdAt: t.createdAt.toISOString(),
  lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
});

// biome-ignore lint/style/noNonNullAssertion: every route runs after requireSession
const userId = (c: { get(k: "user"): { id: string } | null }) => c.get("user")!.id;

export const apiTokensRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get("/", async (c) => {
    const rows = await listApiTokens(c.get("deps").db, userId(c));
    return c.json<ApiTokensResponse>({ tokens: rows.map(toInfo) });
  })
  .post("/", validate("json", CreateApiTokenRequest), async (c) => {
    const { db } = c.get("deps");
    if ((await countApiTokens(db, userId(c))) >= MAX_TOKENS_PER_USER) {
      throw new HTTPException(409, {
        message: `You can have up to ${MAX_TOKENS_PER_USER} tokens. Revoke one first.`,
      });
    }
    const { token, row } = await createApiToken(db, userId(c), c.req.valid("json").name);
    c.header("Cache-Control", "no-store");
    return c.json<CreateApiTokenResponse>({ token, info: toInfo(row) }, 201);
  })
  .delete("/:id", async (c) => {
    if (!(await revokeApiToken(c.get("deps").db, userId(c), c.req.param("id")))) {
      throw new HTTPException(404, { message: "Token not found" });
    }
    return c.json<OkResponse>({ ok: true });
  });
