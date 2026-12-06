"use client";
import { ApiError } from "@/lib/api";
import type { InvokeResult, SourceView } from "@/lib/types";
import { Button, Card, DecisionNote, Denial } from "./ui";

export interface InvokeForm {
  source: string;
  action: string;
  args: string;
}

export default function InvokePanel({
  sources,
  form,
  onFormChange,
  onRun,
  pending,
  result,
  error,
}: {
  sources: SourceView[];
  form: InvokeForm;
  onFormChange: (form: InvokeForm) => void;
  onRun: () => void;
  pending: boolean;
  result?: InvokeResult;
  error: Error | null;
}) {
  const options = sources.flatMap((s) => s.actions.map((a) => ({ source: s, action: a })));
  const selected = options.find(
    (o) => o.source.id === form.source && o.action.name === form.action,
  );
  let argsValid = true;
  try {
    JSON.parse(form.args);
  } catch {
    argsValid = false;
  }
  return (
    <Card
      title="invoke"
      subtitle="Only actions listed in the registry, checked against policy and pins."
    >
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Action"
          className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
          value={`${form.source}/${form.action}`}
          onChange={(event) => {
            const [source, action] = event.target.value.split("/");
            onFormChange({ ...form, source: source!, action: action! });
          }}
        >
          {options.map(({ source, action }) => (
            <option key={`${source.id}/${action.name}`} value={`${source.id}/${action.name}`}>
              {source.id} · {action.name}
            </option>
          ))}
        </select>
        {selected && <DecisionNote decision={selected.action.decision} />}
      </div>
      {selected && <p className="mt-2 text-xs text-slate-500">{selected.action.description}</p>}
      <textarea
        aria-label="Arguments (JSON)"
        value={form.args}
        onChange={(event) => onFormChange({ ...form, args: event.target.value })}
        rows={3}
        className={`mt-2 w-full rounded-lg border px-3 py-2 font-mono text-xs ${
          argsValid ? "border-slate-300" : "border-rose-400"
        }`}
      />
      <div className="mt-2 flex items-center gap-3">
        <Button onClick={onRun} disabled={pending || !argsValid || !selected}>
          {pending ? "Running…" : "Run action"}
        </Button>
      </div>
      <div className="mt-3">
        {!pending && error instanceof ApiError && (
          <Denial reason={error.reason} message={error.message} />
        )}
        {!pending && result && (
          <pre
            className="overflow-x-auto rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
            data-testid="invoke-result"
          >
            {JSON.stringify(result.result, null, 2)}
          </pre>
        )}
      </div>
    </Card>
  );
}
