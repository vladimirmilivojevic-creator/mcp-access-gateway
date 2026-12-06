"use client";
import { ApiError } from "@/lib/api";
import type { SearchResult } from "@/lib/types";
import { Badge, Button, Card, Denial } from "./ui";

export default function SearchPanel({
  query,
  onQueryChange,
  onSearch,
  onOpen,
  pending,
  result,
  error,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  onSearch: () => void;
  onOpen: (id: string) => void;
  pending: boolean;
  result?: SearchResult;
  error: Error | null;
}) {
  return (
    <Card
      title="search"
      subtitle="Across every source you may use: pgvector similarity + keyword rank."
    >
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          onSearch();
        }}
      >
        <input
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="e.g. Who knows Keycloak and token exchange?"
          className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
          aria-label="Search query"
        />
        <Button type="submit" disabled={pending || query.trim().length < 2}>
          {pending ? "Searching…" : "Search"}
        </Button>
      </form>
      {error instanceof ApiError && (
        <div className="mt-3">
          <Denial reason={error.reason} message={error.message} />
        </div>
      )}
      {result && (
        <div className="mt-3">
          <p className="mb-2 text-xs text-slate-500">
            Searched: {result.searched.join(", ")} · {result.results.length} results
          </p>
          <ol className="space-y-2" data-testid="search-results">
            {result.results.map((hit) => (
              <li key={hit.id} className="rounded-lg border border-slate-200 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    className="text-left text-sm font-medium text-indigo-700 hover:underline"
                    onClick={() => onOpen(hit.id)}
                  >
                    {hit.title}
                  </button>
                  <Badge tone="indigo">{hit.source}</Badge>
                  <Badge tone={hit.classification}>{hit.classification}</Badge>
                  <span className="ml-auto font-mono text-[11px] text-slate-400">
                    semantic #{hit.semanticRank ?? "-"} · keyword #{hit.keywordRank ?? "-"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {hit.snippet ??
                    "Confidential: title only. Fetch it to read it through the source."}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Card>
  );
}
