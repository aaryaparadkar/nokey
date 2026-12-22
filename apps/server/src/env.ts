import { z } from "zod";

const DEV_SECRET = "dev-only-insecure-session-secret-change-me";

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(3000),
    RP_ID: z.string().min(1).default("localhost"),
    RP_NAME: z.string().min(1).default("nokey"),
    ORIGIN: z.url().default("http://localhost:5173"),
    SESSION_SECRET: z.string().min(32).default(DEV_SECRET),
    /** libsql://… (Turso), file:./path.db or :memory:. */
    DATABASE_URL: z
      .string()
      .regex(/^(libsql|https?|wss?|file):|^:memory:$/, "Use libsql://…, file:… or :memory:")
      .default("file:./data/nokey.db"),
    DATABASE_AUTH_TOKEN: z.string().min(1).optional(),
    /** Built web app to serve, e.g. ../web/dist. Unset in dev (Vite serves it). */
    WEB_DIST: z.string().min(1).optional(),
    TRUST_PROXY: z
      .enum(["true", "false", "1", "0"])
      .default("false")
      .transform((v) => v === "true" || v === "1"),
  })
  .refine((e) => !e.DATABASE_URL.startsWith("libsql:") || !!e.DATABASE_AUTH_TOKEN, {
    path: ["DATABASE_AUTH_TOKEN"],
    message: "DATABASE_AUTH_TOKEN is required for a libsql:// (Turso) DATABASE_URL",
  })
  .refine((e) => e.NODE_ENV !== "production" || e.SESSION_SECRET !== DEV_SECRET, {
    path: ["SESSION_SECRET"],
    message: "SESSION_SECRET must be set in production",
  });

export type Env = z.infer<typeof schema>;

export function parseEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    console.error(`Invalid environment:\n${z.prettifyError(result.error)}`);
    process.exit(1);
  }
  return result.data;
}

export const env = parseEnv();
