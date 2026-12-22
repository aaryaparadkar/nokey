import type { Db } from "./db/client";
import type { ApiToken, Session, User } from "./db/schema";
import type { RelyingParty } from "./webauthn/config";

export type AppDeps = {
  db: Db;
  rp: RelyingParty;
  /** Set Secure (and the __Host- prefix) on cookies. True in production (HTTPS). */
  secureCookies: boolean;
  /** HMAC key for signed cookies. */
  sessionSecret: string;
  /** Read the client IP from X-Forwarded-For (only behind a trusted reverse proxy). */
  trustProxy: boolean;
};

export type AppEnv = {
  Variables: {
    deps: AppDeps;
    user: User | null;
    session: Session | null;
    /** Set when the request authenticated with an API token rather than a cookie. */
    apiToken: ApiToken | null;
  };
};
