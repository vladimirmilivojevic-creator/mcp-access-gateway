// Small presentational pieces shared by the pages.
import type { Decision } from "@/lib/types";

export function Card({
  title,
  subtitle,
  children,
  action,
  testId,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  testId?: string;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm" data-testid={testId}>
      <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
        {action}
      </header>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

const CLASSIFICATION: Record<string, string> = {
  public: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  internal: "bg-sky-50 text-sky-700 ring-sky-200",
  confidential: "bg-rose-50 text-rose-700 ring-rose-200",
};

export function Badge({ children, tone = "slate" }: { children: React.ReactNode; tone?: string }) {
  const colors =
    CLASSIFICATION[tone] ??
    {
      slate: "bg-slate-100 text-slate-700 ring-slate-200",
      indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200",
      allow: "bg-emerald-50 text-emerald-700 ring-emerald-200",
      deny: "bg-rose-50 text-rose-700 ring-rose-200",
      error: "bg-amber-50 text-amber-800 ring-amber-200",
    }[tone] ??
    "bg-slate-100 text-slate-700 ring-slate-200";
  return (
    <span
      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${colors}`}
    >
      {children}
    </span>
  );
}

export function DecisionNote({ decision }: { decision: Decision }) {
  if (decision.allow) return <Badge tone="allow">allowed</Badge>;
  return (
    <span className="text-xs text-rose-700">
      <Badge tone="deny">{decision.reason}</Badge> {decision.message}
    </span>
  );
}

export function Denial({ reason, message }: { reason: string; message: string }) {
  return (
    <div
      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
      data-testid="denial"
    >
      <span className="font-mono text-xs font-semibold">{reason}</span>
      <span className="mx-2 text-rose-300">|</span>
      {message}
    </div>
  );
}

export function Button({
  children,
  variant = "primary",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
}) {
  const styles = {
    primary: "bg-indigo-600 text-white hover:bg-indigo-500 disabled:bg-indigo-300",
    secondary:
      "bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:text-slate-400",
    ghost: "text-indigo-700 hover:bg-indigo-50",
  }[variant];
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${styles} ${props.className ?? ""}`}
    >
      {children}
    </button>
  );
}
