"use client";
import { useAudit } from "@/lib/hooks";
import type { AuditLine } from "@/lib/types";
import { Badge } from "./ui";

export function AuditRow({ line, showPerson }: { line: AuditLine; showPerson?: boolean }) {
  const target = [line.source, line.action].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-col gap-0.5 py-2 text-xs" data-testid="audit-line">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={line.decision}>{line.decision}</Badge>
        <span className="font-mono font-semibold text-slate-800">{line.tool}</span>
        {target && <span className="text-slate-600">{target}</span>}
        {line.reason && <span className="font-mono text-rose-700">{line.reason}</span>}
        {line.classification === "confidential" && <Badge tone="confidential">confidential</Badge>}
        <span className="ml-auto text-slate-400">{new Date(line.at).toLocaleTimeString()}</span>
      </div>
      <div className="flex flex-wrap gap-x-3 text-slate-500">
        {showPerson && <span>{line.person}</span>}
        <span>via {line.client}</span>
        {line.scopes && <span className="font-mono">scope: {line.scopes}</span>}
        {line.detail && <span className="truncate">“{line.detail}”</span>}
        <span>{line.latencyMs} ms</span>
      </div>
    </li>
  );
}

export default function AuditFeed() {
  const audit = useAudit("mine", 12);
  return (
    <ul className="divide-y divide-slate-100" data-testid="audit-feed">
      {audit.data?.lines.map((line) => (
        <AuditRow key={line.id} line={line} />
      ))}
      {audit.data?.lines.length === 0 && (
        <li className="py-2 text-xs text-slate-500">No calls yet.</li>
      )}
    </ul>
  );
}
