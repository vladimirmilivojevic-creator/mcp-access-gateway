"use client";
// Shows whether the gateway answers. A cold serverless function or a sleeping database
// can take a few seconds on the first request.
import { useHealth } from "@/lib/hooks";

export default function ApiStatus() {
  const health = useHealth();
  const state = health.isSuccess ? "online" : health.isError ? "offline" : "waking";
  const label = {
    online: "API online",
    waking: "Waking up the API…",
    offline: "API unreachable, retrying",
  }[state];
  const dot = {
    online: "bg-emerald-500",
    waking: "bg-amber-400 animate-pulse",
    offline: "bg-rose-500",
  }[state];
  return (
    <span
      className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs text-slate-600 ring-1 ring-slate-200"
      data-testid="api-status"
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      {label}
    </span>
  );
}
