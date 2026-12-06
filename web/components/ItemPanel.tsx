"use client";
import { ApiError } from "@/lib/api";
import type { FetchResult } from "@/lib/types";
import { Badge, Card, Denial } from "./ui";

export default function ItemPanel({
  result,
  error,
  pending,
}: {
  result?: FetchResult;
  error: Error | null;
  pending: boolean;
}) {
  return (
    <Card
      title="fetch"
      subtitle="Read from the source itself, with a token narrowed to that source."
    >
      {pending && (
        <p className="text-xs text-slate-500">Exchanging the token and calling the source…</p>
      )}
      {!pending && error instanceof ApiError && (
        <Denial reason={error.reason} message={error.message} />
      )}
      {!pending && !error && !result && (
        <p className="text-xs text-slate-500">Open a search result to fetch it.</p>
      )}
      {!pending && result && (
        <div className="space-y-3" data-testid="fetched-item">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{result.title}</h3>
            <Badge tone={result.classification}>{result.classification}</Badge>
            <span className="font-mono text-[11px] text-slate-400">{result.id}</span>
          </div>
          <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">
            {result.text}
          </p>
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-700">Token the source received: </span>
            aud <span className="font-mono">{String(result.narrowedToken.aud)}</span>, scope{" "}
            <span className="font-mono">{result.narrowedToken.scope}</span>, claims{" "}
            <span className="font-mono">{result.narrowedToken.claimNames.join(" ")}</span>
          </div>
        </div>
      )}
    </Card>
  );
}
