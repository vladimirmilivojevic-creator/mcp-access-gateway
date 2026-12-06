"use client";
import { useState } from "react";
import { AuditRow } from "@/components/AuditFeed";
import { Card } from "@/components/ui";
import { useAudit } from "@/lib/hooks";
import { useSession } from "@/lib/session";

export default function AuditView() {
  const { claims } = useSession();
  const canReadAll = claims?.scope.split(" ").includes("audit:read") ?? false;
  const [scope, setScope] = useState<"mine" | "all">(canReadAll ? "all" : "mine");
  const [decision, setDecision] = useState("any");
  const audit = useAudit(scope, 200);
  const lines = (audit.data?.lines ?? []).filter(
    (l) => decision === "any" || l.decision === decision,
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Audit log</h1>
        <p className="mt-1 text-sm text-slate-600">
          One append-only line per call: person, AI client, tool, source, decision and reason. Rate
          limits, token budgets and the cross-source flow rule are computed from these lines.
        </p>
      </div>
      <Card
        title={audit.data?.scope === "all" ? "Everyone (auditor view)" : "Your calls"}
        subtitle={
          canReadAll ? "You hold audit:read." : "Only auditors (Lena) can see other people's lines."
        }
        action={
          <div className="flex gap-2 text-xs">
            {canReadAll && (
              <select
                aria-label="Whose lines"
                value={scope}
                onChange={(e) => setScope(e.target.value as "mine" | "all")}
                className="rounded-md border border-slate-300 px-2 py-1"
              >
                <option value="all">everyone</option>
                <option value="mine">mine</option>
              </select>
            )}
            <select
              aria-label="Decision"
              value={decision}
              onChange={(e) => setDecision(e.target.value)}
              className="rounded-md border border-slate-300 px-2 py-1"
            >
              <option value="any">any decision</option>
              <option value="allow">allow</option>
              <option value="deny">deny</option>
              <option value="error">error</option>
            </select>
          </div>
        }
      >
        <ul className="divide-y divide-slate-100">
          {lines.map((line) => (
            <AuditRow key={line.id} line={line} showPerson />
          ))}
          {lines.length === 0 && <li className="py-2 text-xs text-slate-500">No lines.</li>}
        </ul>
      </Card>
    </div>
  );
}
