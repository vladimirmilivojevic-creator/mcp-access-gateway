"use client";
import type { Step } from "@/lib/scenarios";
import { Button, Card } from "./ui";

export default function GuidedDemo({
  name,
  steps,
  onRun,
  busy,
}: {
  name: string;
  steps: Step[];
  onRun: (step: Step, number: number) => void;
  busy: boolean;
}) {
  return (
    <Card
      title={`Guided demo for ${name}`}
      subtitle="Each step shows one rule. Results appear below; the audit feed on the right updates live."
      testId="guided-demo"
    >
      <ol className="grid gap-2 md:grid-cols-2">
        {steps.map((step, index) => (
          <li key={step.label} className="flex gap-3 rounded-lg border border-slate-200 p-3">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-indigo-600 text-xs font-semibold text-white">
              {index + 1}
            </span>
            <div className="flex-1">
              <p className="text-sm font-medium">{step.label}</p>
              <p className="mt-0.5 text-xs text-slate-500">{step.explain}</p>
              <Button
                variant="secondary"
                className="mt-2"
                disabled={busy}
                onClick={() => onRun(step, index + 1)}
                data-testid={`step-${index + 1}`}
              >
                Run step {index + 1}
              </Button>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}
