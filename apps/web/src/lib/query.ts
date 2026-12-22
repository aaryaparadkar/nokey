import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./api";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Don't retry client errors (4xx); retry network/5xx up to twice.
      retry: (count, err) =>
        !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

export const queryKeys = {
  health: ["health"] as const,
  session: ["session"] as const,
  paste: (id: string) => ["paste", id] as const,
  myPastes: ["my-pastes"] as const,
  passkeys: ["passkeys"] as const,
  recoveryCodes: ["recovery-codes"] as const,
  sessions: ["sessions"] as const,
  apiTokens: ["api-tokens"] as const,
};
