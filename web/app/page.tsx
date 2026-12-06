import ApiStatus from "@/components/ApiStatus";
import LoginCards from "./LoginCards";

const HIGHLIGHTS = [
  ["Identity broker", "One token per person. Each source gets its own narrowed token (RFC 8693)."],
  ["MCP composer", "search, fetch and invoke across every source in the registry."],
  ["Audit line", "Every call is logged with who, which AI client, what, and the decision."],
];

export default function Home() {
  return (
    <main className="mx-auto max-w-6xl px-6 py-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 font-semibold">
          <span className="grid h-8 w-8 place-items-center rounded-md bg-indigo-600 text-xs font-bold text-white">
            MCP
          </span>
          Access Gateway
        </div>
        <ApiStatus />
      </div>
      <h1 className="mt-10 max-w-3xl text-4xl font-semibold tracking-tight text-slate-900">
        One governed access layer between AI clients and company knowledge.
      </h1>
      <p className="mt-4 max-w-3xl text-lg text-slate-600">
        Coding agents, GitHub Copilot or this console connect to a single MCP endpoint. The gateway
        checks policy, narrows the person&apos;s token for each source, and writes an audit line for
        every call. Adding a source is one registry entry.
      </p>
      <div className="mt-8 grid gap-3 sm:grid-cols-3">
        {HIGHLIGHTS.map(([title, text]) => (
          <div key={title} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm font-semibold">{title}</p>
            <p className="mt-1 text-sm text-slate-600">{text}</p>
          </div>
        ))}
      </div>
      <h2 className="mt-12 text-sm font-semibold uppercase tracking-wide text-slate-500">
        Try it: log in as a demo person
      </h2>
      <LoginCards />
      <p className="mt-10 text-xs text-slate-500">
        Demo sign-in without a password. A real deployment signs people in through the company
        identity provider. All people, documents and projects are fictional.
      </p>
    </main>
  );
}
