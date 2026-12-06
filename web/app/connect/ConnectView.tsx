"use client";
import { useState } from "react";
import { Button, Card } from "@/components/ui";
import { API_URL } from "@/lib/api";
import { login } from "@/lib/hooks";
import { useSession } from "@/lib/session";

const CLIENTS = [
  { id: "coding-agent", name: "Coding agent (terminal)" },
  { id: "github-copilot", name: "GitHub Copilot (VS Code)" },
];

export default function ConnectView() {
  const { claims } = useSession();
  const [client, setClient] = useState(CLIENTS[0]!.id);
  const [token, setToken] = useState<string | null>(null);
  const endpoint = `${API_URL}/mcp`;
  const shown = token ?? "<token>";

  // The common "mcpServers" format that most terminal MCP clients read.
  const agentConfig = JSON.stringify(
    {
      mcpServers: {
        "company-knowledge": {
          type: "http",
          url: endpoint,
          headers: { Authorization: `Bearer ${shown}` },
        },
      },
    },
    null,
    2,
  );
  const vscodeConfig = JSON.stringify(
    {
      servers: {
        "company-knowledge": {
          type: "http",
          url: endpoint,
          headers: { Authorization: `Bearer ${shown}` },
        },
      },
    },
    null,
    2,
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Connect an AI client</h1>
        <p className="mt-1 text-sm text-slate-600">
          Every AI client talks to one MCP endpoint with a token for one person. The token says
          which client it was issued to, so limits and audit lines are per person and per client.
        </p>
      </div>
      <Card
        title="1. Issue a token"
        subtitle={`For ${claims?.name}, valid for 8 hours. Treat it like a password.`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="AI client"
            value={client}
            onChange={(event) => {
              setClient(event.target.value);
              setToken(null);
            }}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
          >
            {CLIENTS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <Button onClick={async () => setToken((await login(claims!.sub, client)).access_token)}>
            Issue token for {CLIENTS.find((c) => c.id === client)?.name}
          </Button>
        </div>
      </Card>
      <Card title="2. Add the server" subtitle={`Endpoint: ${endpoint} (Streamable HTTP)`}>
        <p className="mb-2 text-xs font-semibold text-slate-700">
          {client === "coding-agent"
            ? "Coding agent: the client's MCP config file"
            : "VS Code: .vscode/mcp.json"}
        </p>
        <pre
          className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100"
          data-testid="client-config"
        >
          {client === "coding-agent" ? agentConfig : vscodeConfig}
        </pre>
        <p className="mt-3 text-xs text-slate-500">
          To try the endpoint without an assistant, run{" "}
          <code className="font-mono">npx @modelcontextprotocol/inspector</code>, choose Streamable
          HTTP and add the Authorization header.
        </p>
        <p className="mt-2 text-xs text-slate-500">
          Then ask the assistant, for example: “Search company knowledge for who knows Keycloak,
          then open the best profile.” The calls appear in the audit log under this client.
        </p>
      </Card>
    </div>
  );
}
