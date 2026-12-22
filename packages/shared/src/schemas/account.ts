import { z } from "zod";

export const RecoveryCodesStatus = z.object({
  total: z.number(),
  remaining: z.number(),
  createdAt: z.string().nullable(),
});
export type RecoveryCodesStatus = z.infer<typeof RecoveryCodesStatus>;

/** The plain codes. Returned once, when generated; the server keeps only hashes. */
export const RecoveryCodesResponse = z.object({ codes: z.array(z.string()) });
export type RecoveryCodesResponse = z.infer<typeof RecoveryCodesResponse>;

export const RecoverRequest = z.object({ code: z.string().trim().min(1).max(32) });
export type RecoverRequest = z.infer<typeof RecoverRequest>;

export const SessionInfo = z.object({
  id: z.string(),
  userAgent: z.string().nullable(),
  via: z.enum(["passkey", "recovery"]),
  createdAt: z.string(),
  lastSeenAt: z.string().nullable(),
  /** The session making this request. */
  current: z.boolean(),
});
export type SessionInfo = z.infer<typeof SessionInfo>;

export const SessionsResponse = z.object({ sessions: z.array(SessionInfo) });
export type SessionsResponse = z.infer<typeof SessionsResponse>;

export const RevokeOthersResponse = z.object({ revoked: z.number() });
export type RevokeOthersResponse = z.infer<typeof RevokeOthersResponse>;

/** An explicit flag so a stray DELETE can't wipe an account. */
export const DeleteAccountRequest = z.object({ confirm: z.literal(true) });
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequest>;
