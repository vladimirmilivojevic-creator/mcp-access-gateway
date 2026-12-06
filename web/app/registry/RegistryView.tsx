"use client";
import { Badge, Button, Card, DecisionNote } from "@/components/ui";
import { useGatewayCalls, useRegistry } from "@/lib/hooks";
import { useSession } from "@/lib/session";

const NEW_SOURCE = `  - id: handbook
    name: Engineering handbook
    description: How we work, written by the engineering community.
    url: https://handbook.example.com/mcp
    audience: https://handbook.example.com
    groups: [engineering]
    claims: []
    scopes: { read: handbook:read, index: handbook:index }
    index: { tool: export_pages }
    fetch: { tool: read_page, idArgument: slug }`;

export default function RegistryView() {
  const registry = useRegistry();
  const calls = useGatewayCalls();
  const { claims } = useSession();
  const isAdmin = claims?.scope.split(" ").includes("platform:admin") ?? false;
  const data = registry.data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Registry</h1>
        <p className="mt-1 text-sm text-slate-600">
          The only place where sources and AI clients are described (<code>registry.yaml</code>).
          The gateway reads it at start-up; there is no source-specific code in the platform.
        </p>
      </div>
      {registry.isLoading && <p className="text-sm text-slate-500">Loading and checking pins…</p>}
      {data && (
        <>
          <div className="grid gap-6 md:grid-cols-2">
            {data.sources.map((source) => (
              <Card key={source.id} title={source.name} subtitle={source.description}>
                <dl className="grid grid-cols-[7rem_1fr] gap-y-1.5 text-xs">
                  <dt className="text-slate-500">id</dt>
                  <dd className="font-mono">{source.id}</dd>
                  <dt className="text-slate-500">audience</dt>
                  <dd className="break-all font-mono">{source.audience}</dd>
                  <dt className="text-slate-500">groups</dt>
                  <dd>{source.groups.join(", ")}</dd>
                  <dt className="text-slate-500">claims sent</dt>
                  <dd>sub{source.claims.length ? `, ${source.claims.join(", ")}` : " only"}</dd>
                  <dt className="text-slate-500">scopes</dt>
                  <dd className="font-mono">{Object.values(source.scopes).join(" ")}</dd>
                  <dt className="text-slate-500">indexed via</dt>
                  <dd className="font-mono">{source.index?.tool ?? "not indexed"}</dd>
                  <dt className="text-slate-500">fetch via</dt>
                  <dd className="font-mono">{source.fetch.tool}</dd>
                </dl>
                <h3 className="mt-4 text-xs font-semibold text-slate-700">Actions (invoke)</h3>
                {source.actions.map((action) => {
                  const pin = data.pins.find(
                    (p) => p.source === source.id && p.action === action.name,
                  );
                  return (
                    <div
                      key={action.name}
                      className="mt-2 rounded-lg border border-slate-200 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold">{action.name}</span>
                        <Badge>{action.effect}</Badge>
                        <span className="text-slate-500">for {action.groups.join(", ")}</span>
                      </div>
                      <p className="mt-1 text-slate-600">{action.description}</p>
                      <p className="mt-2 break-all font-mono text-[11px] text-slate-500">
                        pinned {action.pin.slice(0, 23)}…
                      </p>
                      <div className="mt-1" data-testid={`pin-${action.name}`}>
                        {pin && <DecisionNote decision={pin.decision} />}
                      </div>
                    </div>
                  );
                })}
              </Card>
            ))}
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <Card
              title="Connecting a new source"
              subtitle="One entry like this, reviewed in a merge request. No platform code."
            >
              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">
                {NEW_SOURCE}
              </pre>
            </Card>
            <Card title="AI clients" subtitle="Per-client limits that control token cost.">
              <table className="w-full text-left text-xs">
                <thead className="text-slate-500">
                  <tr>
                    <th className="pb-2 font-medium">client</th>
                    <th className="pb-2 font-medium">calls/min</th>
                    <th className="pb-2 font-medium">tokens/day</th>
                    <th className="pb-2 font-medium">max per result</th>
                  </tr>
                </thead>
                <tbody>
                  {data.clients.map((client) => (
                    <tr key={client.id} className="border-t border-slate-100">
                      <td className="py-1.5">{client.name}</td>
                      <td>{client.rateLimitPerMinute}</td>
                      <td>{client.dailyTokenBudget.toLocaleString("en")}</td>
                      <td>{client.maxResultTokens.toLocaleString("en")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>

          <Card
            title="Demo controls"
            subtitle={
              isAdmin
                ? "Platform admin"
                : "Only platform admins (Lena) can use these; try it to see the denial."
            }
          >
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="secondary"
                onClick={() => calls.rugPull.mutate(!data.rugPull)}
                disabled={calls.rugPull.isPending}
              >
                {data.rugPull ? "Restore the reviewed tool" : "Simulate a rug pull in documents"}
              </Button>
              <Button
                variant="secondary"
                onClick={() => calls.reindex.mutate()}
                disabled={calls.reindex.isPending}
              >
                {calls.reindex.isPending ? "Re-indexing…" : "Re-index all sources"}
              </Button>
              {calls.rugPull.error && (
                <span className="text-xs text-rose-700">{calls.rugPull.error.message}</span>
              )}
              {calls.reindex.error && (
                <span className="text-xs text-rose-700">{calls.reindex.error.message}</span>
              )}
              {calls.reindex.data && (
                <span className="text-xs text-emerald-700">
                  Indexed{" "}
                  {Object.entries(calls.reindex.data.indexed)
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(", ")}
                </span>
              )}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
