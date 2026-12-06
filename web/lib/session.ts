"use client";
// The person token lives in localStorage. useSyncExternalStore keeps every component in step
// and renders "no session" on the server, so there is no hydration mismatch.
import { useSyncExternalStore } from "react";

const KEY = "mcp-gateway-token";
const EVENT = "mcp-gateway-session";

export interface SessionClaims {
  sub: string;
  name: string;
  email: string;
  azp: string;
  scope: string;
  groups: string[];
  exp: number;
  jti: string;
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

export function saveSession(token: string) {
  localStorage.setItem(KEY, token);
  window.dispatchEvent(new Event(EVENT));
}

export function clearSession() {
  localStorage.removeItem(KEY);
  window.dispatchEvent(new Event(EVENT));
}

/** Reads a JWT payload for display only; the gateway is what verifies tokens. */
export function decodeClaims(token: string): SessionClaims | null {
  try {
    const payload = token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const json = new TextDecoder().decode(Uint8Array.from(atob(payload), (c) => c.charCodeAt(0)));
    return JSON.parse(json) as SessionClaims;
  } catch {
    return null;
  }
}

const noop = () => () => {};

/** False during server rendering and hydration, true afterwards. */
export function useIsClient() {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

/** The stored token, or null when it is missing or expired. */
function readToken(): string | null {
  const token = localStorage.getItem(KEY);
  const claims = token ? decodeClaims(token) : null;
  return claims && claims.exp * 1000 > Date.now() ? token : null;
}

export function useSession() {
  const token = useSyncExternalStore(subscribe, readToken, () => null);
  return { token, claims: token ? decodeClaims(token) : null };
}
