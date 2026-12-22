import {
  type AddPasskeyVerifyRequest,
  ApiErrorBody,
  ApiTokensResponse,
  type CreateApiTokenRequest,
  CreateApiTokenResponse,
  type CreatePasteRequest,
  CreationOptionsJSON,
  type ErrorCode,
  HealthResponse,
  type LoginVerifyRequest,
  LoginVerifyResponse,
  MeResponse,
  MyPastesResponse,
  OkResponse,
  PasskeyResponse,
  PasskeysResponse,
  PasteResponse,
  type RecoverRequest,
  RecoveryCodesResponse,
  RecoveryCodesStatus,
  type RegisterOptionsRequest,
  type RegisterVerifyRequest,
  RegisterVerifyResponse,
  type RenamePasskeyRequest,
  RequestOptionsJSON,
  RevokeOthersResponse,
  SessionsResponse,
} from "@nokey/shared";
import type { z } from "zod";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | "network_error" | "invalid_response",
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type RequestOptions = Omit<RequestInit, "body"> & { body?: unknown };

/** Typed fetch: sends JSON, includes cookies, parses errors, validates the response with zod. */
export async function request<S extends z.ZodType>(
  path: string,
  schema: S,
  { body, headers, ...init }: RequestOptions = {},
): Promise<z.infer<S>> {
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: "include",
      ...init,
      headers: {
        Accept: "application/json",
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(0, "network_error", "Could not reach the server");
  }

  const data: unknown = await res.json().catch(() => undefined);

  if (!res.ok) {
    const err = ApiErrorBody.safeParse(data);
    if (err.success) throw new ApiError(res.status, err.data.error.code, err.data.error.message);
    throw new ApiError(res.status, "error", `Request failed (${res.status})`);
  }

  const parsed = schema.safeParse(data);
  if (!parsed.success)
    throw new ApiError(res.status, "invalid_response", "Unexpected server response");
  return parsed.data;
}

export const api = {
  health: (signal?: AbortSignal) => request("/api/health", HealthResponse, { signal }),
  registerOptions: (body: RegisterOptionsRequest) =>
    request("/api/auth/register/options", CreationOptionsJSON, { method: "POST", body }),
  registerVerify: (body: RegisterVerifyRequest) =>
    request("/api/auth/register/verify", RegisterVerifyResponse, { method: "POST", body }),
  loginOptions: () => request("/api/auth/login/options", RequestOptionsJSON, { method: "POST" }),
  loginVerify: (body: LoginVerifyRequest) =>
    request("/api/auth/login/verify", LoginVerifyResponse, { method: "POST", body }),
  /** Current user, or null when signed out. */
  me: async (signal?: AbortSignal) => {
    try {
      return (await request("/api/me", MeResponse, { signal })).user;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return null;
      throw e;
    }
  },
  logout: () => request("/api/auth/logout", OkResponse, { method: "POST" }),
  createPaste: (body: CreatePasteRequest) =>
    request("/api/pastes", PasteResponse, { method: "POST", body }),
  paste: (id: string, signal?: AbortSignal) =>
    request(`/api/pastes/${encodeURIComponent(id)}`, PasteResponse, { signal }),
  /** Reveals a burn-after-read paste, which deletes it on the server. */
  openPaste: (id: string) =>
    request(`/api/pastes/${encodeURIComponent(id)}/open`, PasteResponse, { method: "POST" }),
  deletePaste: (id: string) =>
    request(`/api/pastes/${encodeURIComponent(id)}`, OkResponse, { method: "DELETE" }),
  recover: (body: RecoverRequest) =>
    request("/api/auth/recover", LoginVerifyResponse, { method: "POST", body }),
  recoveryStatus: (signal?: AbortSignal) =>
    request("/api/me/recovery-codes", RecoveryCodesStatus, { signal }),
  generateRecoveryCodes: () =>
    request("/api/me/recovery-codes", RecoveryCodesResponse, { method: "POST" }),
  sessions: (signal?: AbortSignal) => request("/api/me/sessions", SessionsResponse, { signal }),
  revokeSession: (id: string) =>
    request(`/api/me/sessions/${encodeURIComponent(id)}`, OkResponse, { method: "DELETE" }),
  revokeOtherSessions: () =>
    request("/api/me/sessions/revoke-others", RevokeOthersResponse, { method: "POST" }),
  deleteAccount: () =>
    request("/api/me", OkResponse, { method: "DELETE", body: { confirm: true } }),
  passkeys: (signal?: AbortSignal) => request("/api/me/passkeys", PasskeysResponse, { signal }),
  addPasskeyOptions: () =>
    request("/api/me/passkeys/options", CreationOptionsJSON, { method: "POST" }),
  addPasskeyVerify: (body: AddPasskeyVerifyRequest) =>
    request("/api/me/passkeys/verify", PasskeyResponse, { method: "POST", body }),
  renamePasskey: (id: string, body: RenamePasskeyRequest) =>
    request(`/api/me/passkeys/${encodeURIComponent(id)}`, PasskeyResponse, {
      method: "PATCH",
      body,
    }),
  deletePasskey: (id: string) =>
    request(`/api/me/passkeys/${encodeURIComponent(id)}`, OkResponse, { method: "DELETE" }),
  apiTokens: (signal?: AbortSignal) => request("/api/me/tokens", ApiTokensResponse, { signal }),
  createApiToken: (body: CreateApiTokenRequest) =>
    request("/api/me/tokens", CreateApiTokenResponse, { method: "POST", body }),
  revokeApiToken: (id: string) =>
    request(`/api/me/tokens/${encodeURIComponent(id)}`, OkResponse, { method: "DELETE" }),
  myPastes: (signal?: AbortSignal) => request("/api/me/pastes", MyPastesResponse, { signal }),
};
