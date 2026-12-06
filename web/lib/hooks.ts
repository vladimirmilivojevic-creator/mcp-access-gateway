"use client";
// Data hooks (TanStack Query). A 401 from the gateway ends the session.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "./api";
import { clearSession, useSession } from "./session";
import type {
  AuditLine,
  FetchResult,
  Inspection,
  InvokeResult,
  Person,
  RegistryView,
  SearchResult,
} from "./types";

function useAuthedApi() {
  const { token } = useSession();
  return {
    token,
    call: async <T>(path: string, body?: unknown) => {
      try {
        return await api<T>(path, { token, body });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) clearSession();
        throw error;
      }
    },
  };
}

export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: () => api<{ status: string; indexedChunks: number }>("/health"),
    retry: 6,
    retryDelay: 3000,
    refetchInterval: 30_000,
  });
}

export function usePeople() {
  return useQuery({
    queryKey: ["people"],
    queryFn: () =>
      api<{ people: Person[]; clients: { id: string; name: string }[] }>("/broker/people"),
    retry: 6,
    retryDelay: 3000,
  });
}

export function useInspect() {
  const { token, call } = useAuthedApi();
  return useQuery({
    queryKey: ["inspect", token],
    queryFn: () => call<Inspection>("/api/inspect"),
    enabled: Boolean(token),
  });
}

export function useAudit(scope: "mine" | "all", limit = 15) {
  const { token, call } = useAuthedApi();
  return useQuery({
    queryKey: ["audit", token, scope, limit],
    queryFn: () =>
      call<{ lines: AuditLine[]; scope: "mine" | "all" }>(
        `/api/audit?limit=${limit}&scope=${scope}`,
      ),
    enabled: Boolean(token),
    refetchInterval: 2000,
  });
}

export function useRegistry() {
  const { token, call } = useAuthedApi();
  return useQuery({
    queryKey: ["registry", token],
    queryFn: () => call<RegistryView>("/api/registry"),
    enabled: Boolean(token),
  });
}

/** search, fetch, invoke and admin calls; each refreshes the audit feed. */
export function useGatewayCalls() {
  const { call } = useAuthedApi();
  const queryClient = useQueryClient();
  const settled = () => queryClient.invalidateQueries({ queryKey: ["audit"] });
  return {
    search: useMutation({
      mutationFn: (query: string) => call<SearchResult>("/api/search", { query }),
      onSettled: settled,
    }),
    fetchItem: useMutation({
      mutationFn: (id: string) => call<FetchResult>("/api/fetch", { id }),
      onSettled: settled,
    }),
    invoke: useMutation({
      mutationFn: (input: { source: string; action: string; arguments: Record<string, unknown> }) =>
        call<InvokeResult>("/api/invoke", input),
      onSettled: settled,
    }),
    rugPull: useMutation({
      mutationFn: (on: boolean) => call<{ rugPull: boolean }>("/api/admin/rug-pull", { on }),
      onSettled: () => {
        settled();
        queryClient.invalidateQueries({ queryKey: ["registry"] });
      },
    }),
    reindex: useMutation({
      mutationFn: () => call<{ indexed: Record<string, number> }>("/api/admin/reindex", {}),
      onSettled: settled,
    }),
  };
}

export async function login(person: string, client = "web-console") {
  return api<{ access_token: string }>("/broker/login", { body: { person, client } });
}
