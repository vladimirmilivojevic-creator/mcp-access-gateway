"use client";
import { useState } from "react";
import AuditFeed from "@/components/AuditFeed";
import GuidedDemo from "@/components/GuidedDemo";
import InvokePanel, { type InvokeForm } from "@/components/InvokePanel";
import ItemPanel from "@/components/ItemPanel";
import SearchPanel from "@/components/SearchPanel";
import TokenPanel from "@/components/TokenPanel";
import { Card } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useGatewayCalls, useInspect } from "@/lib/hooks";
import { SCENARIOS, type Step } from "@/lib/scenarios";
import { useSession } from "@/lib/session";

const DEFAULT_FORM: InvokeForm = {
  source: "skills",
  action: "update_my_skills",
  args: JSON.stringify({ add: ["Model Context Protocol"] }),
};

export default function ConsoleView() {
  const { claims } = useSession();
  const calls = useGatewayCalls();
  const inspect = useInspect();
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<InvokeForm>(DEFAULT_FORM);
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string } | null>(null);

  const search = (text: string) => calls.search.mutate(text);
  const open = (id: string) => calls.fetchItem.mutate(id);
  const runInvoke = (next: InvokeForm) =>
    calls.invoke.mutate({
      source: next.source,
      action: next.action,
      arguments: JSON.parse(next.args),
    });

  /** Runs one guided step and shows its outcome right below the steps. */
  function runStep(step: Step, number: number) {
    const done = (text: string) => setOutcome({ ok: true, text: `Step ${number}: ${text}` });
    const failed = (error: Error) =>
      setOutcome({
        ok: false,
        text:
          error instanceof ApiError
            ? `Step ${number}: denied (${error.reason}) | ${error.message}`
            : `Step ${number}: ${error.message}`,
      });
    setOutcome(null);
    if (step.kind === "search") {
      setQuery(step.query);
      calls.search.mutate(step.query, {
        onSuccess: (r) => done(`${r.results.length} results from ${r.searched.join(" and ")}.`),
        onError: failed,
      });
    } else if (step.kind === "fetch") {
      calls.fetchItem.mutate(step.id, {
        onSuccess: (r) =>
          done(
            `read "${r.title}" with a token for ${r.narrowedToken.aud} (scope ${r.narrowedToken.scope}).`,
          ),
        onError: failed,
      });
    } else if (step.kind === "invoke") {
      const next = { source: step.source, action: step.action, args: JSON.stringify(step.args) };
      setForm(next);
      calls.invoke.mutate(
        { source: next.source, action: next.action, arguments: step.args },
        { onSuccess: (r) => done(`${r.action} ran on ${r.source}.`), onError: failed },
      );
    } else {
      calls.rugPull.mutate(step.on, {
        onSuccess: () =>
          done(
            step.on
              ? "the documents source now ships a changed flag_outdated description."
              : "the documents source is back to the reviewed tool.",
          ),
        onError: failed,
      });
    }
  }

  const busy = [calls.search, calls.fetchItem, calls.invoke, calls.rugPull].some(
    (m) => m.isPending,
  );

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <GuidedDemo
          name={claims?.name ?? ""}
          steps={SCENARIOS[claims?.sub ?? ""] ?? []}
          onRun={runStep}
          busy={busy}
        />
        {outcome && (
          <p
            className={`rounded-lg px-3 py-2 text-sm ${
              outcome.ok ? "bg-emerald-50 text-emerald-900" : "bg-rose-50 text-rose-900"
            }`}
            data-testid="outcome"
          >
            {outcome.text}
          </p>
        )}
        <SearchPanel
          query={query}
          onQueryChange={setQuery}
          onSearch={() => search(query)}
          onOpen={open}
          pending={calls.search.isPending}
          result={calls.search.data}
          error={calls.search.error}
        />
        <ItemPanel
          result={calls.fetchItem.data}
          error={calls.fetchItem.error}
          pending={calls.fetchItem.isPending}
        />
        <InvokePanel
          sources={inspect.data?.sources ?? []}
          form={form}
          onFormChange={setForm}
          onRun={() => runInvoke(form)}
          pending={calls.invoke.isPending}
          result={calls.invoke.data}
          error={calls.invoke.error}
        />
      </div>
      <div className="space-y-6">
        <Card title="Your audit lines" subtitle="Live: refreshed every 2 seconds.">
          <AuditFeed />
        </Card>
        <TokenPanel />
      </div>
    </div>
  );
}
