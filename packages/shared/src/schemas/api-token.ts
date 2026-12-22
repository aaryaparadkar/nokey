import { z } from "zod";

export const ApiTokenInfo = z.object({
  id: z.string(),
  name: z.string(),
  /** First characters of the token, e.g. "nk_AbCd", to tell tokens apart. */
  prefix: z.string(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
});
export type ApiTokenInfo = z.infer<typeof ApiTokenInfo>;

export const CreateApiTokenRequest = z.object({
  name: z.string().trim().min(1, "Give the token a name").max(60),
});
export type CreateApiTokenRequest = z.input<typeof CreateApiTokenRequest>;

/** `token` is shown once; the server keeps only its hash. */
export const CreateApiTokenResponse = z.object({ token: z.string(), info: ApiTokenInfo });
export type CreateApiTokenResponse = z.infer<typeof CreateApiTokenResponse>;

export const ApiTokensResponse = z.object({ tokens: z.array(ApiTokenInfo) });
export type ApiTokensResponse = z.infer<typeof ApiTokensResponse>;
