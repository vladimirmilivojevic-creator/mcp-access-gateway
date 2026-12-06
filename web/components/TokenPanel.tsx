"use client";
// Side by side: the person's token and what each source would receive after the exchange.
import { useInspect } from "@/lib/hooks";
import type { TokenSummary } from "@/lib/types";
import { Badge, Card, DecisionNote } from "./ui";

function Claims({ token, highlight }: { token: TokenSummary; highlight?: boolean }) {
  const rows: [string, string][] = [
    ["aud", String(token.aud)],
    ["scope", token.scope],
    ["groups", token.groups?.join(", ") ?? "(not sent)"],
    ["act", token.act?.sub ?? "-"],
    ["expires in", `${Math.round(token.expiresIn / 60)} min`],
  ];
  return (
    <dl className={`grid grid-cols-[5.5rem_1fr] gap-x-2 gap-y-1 text-xs ${highlight ? "" : ""}`}>
      {rows.map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="text-slate-500">{key}</dt>
          <dd className="break-all font-mono text-slate-800">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function TokenPanel() {
  const inspect = useInspect();
  return (
    <Card
      title="Token narrowing"
      subtitle="One token per person; each source gets a narrower one (RFC 8693)."
      testId="token-panel"
    >
      {inspect.isLoading && <p className="text-xs text-slate-500">Exchanging tokens…</p>}
      {inspect.data && (
        <div className="space-y-4">
          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-700">
              Person token (sent by the client)
            </p>
            <Claims token={inspect.data.personToken} />
          </div>
          {inspect.data.sources.map((source) => (
            <div key={source.id} className="border-t border-slate-100 pt-3">
              <p className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-slate-700">
                → {source.name} <Badge tone="indigo">{source.id}</Badge>
              </p>
              {source.narrowedToken ? (
                <Claims token={source.narrowedToken} highlight />
              ) : (
                <DecisionNote decision={source.access} />
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
