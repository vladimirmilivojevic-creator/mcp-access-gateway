// The gateway as an MCP client of one source: connect with the narrowed token,
// do one thing, disconnect. Sources are stateless, so no connection is kept.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface ToolResult {
  isError?: boolean;
  content?: unknown[];
  structuredContent?: Record<string, unknown>;
}

async function withSource<T>(
  url: string,
  token: string,
  fetchImpl: FetchLike,
  use: (client: Client) => Promise<T>,
) {
  const client = new Client({ name: 'mcp-access-gateway', version: '0.1.0' });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: fetchImpl,
  });
  await client.connect(transport);
  try {
    return await use(client);
  } finally {
    await client.close();
  }
}

export function callSourceTool(
  url: string,
  token: string,
  tool: string,
  args: Record<string, unknown>,
  fetchImpl: FetchLike,
): Promise<ToolResult> {
  return withSource(url, token, fetchImpl, async (client) => {
    return (await client.callTool({ name: tool, arguments: args })) as ToolResult;
  });
}

export function listSourceTools(url: string, token: string, fetchImpl: FetchLike) {
  return withSource(url, token, fetchImpl, async (client) => (await client.listTools()).tools);
}

/** The text of a tool result, for error messages and plain-text content. */
export function resultText(result: ToolResult): string {
  return (result.content ?? [])
    .map((block) => (block as { type?: string; text?: string }).text ?? '')
    .join('\n')
    .trim();
}
