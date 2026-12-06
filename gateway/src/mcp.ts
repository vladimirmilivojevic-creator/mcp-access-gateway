// The gateway's own MCP server: the single endpoint AI clients (coding agents, GitHub Copilot)
// connect to. It offers three tools whose descriptions are written here and in the registry,
// never copied from a source, so a source cannot inject instructions into the client.
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { Denied, type CallContext, type Composer } from './composer.js';
import { canInvoke } from './policy.js';
import type { Registry } from './registry.js';

export function createMcpEndpoint(composer: Composer, registry: Registry) {
  return createMcpHandler(({ authInfo }) =>
    buildServer(composer, registry, authInfo?.extra?.ctx as CallContext),
  );
}

function buildServer(composer: Composer, registry: Registry, ctx: CallContext): McpServer {
  const server = new McpServer(
    { name: 'mcp-access-gateway', version: '0.1.0' },
    {
      instructions:
        'Governed access to company knowledge. Use `search` first, then `fetch` with a result id. ' +
        'Use `invoke` only for the actions listed in its description. Every call is audited.',
    },
  );

  server.registerTool(
    'search',
    {
      title: 'Search company knowledge',
      description:
        'Semantic and keyword search across every source you may use (skills and experience, official ' +
        'documents). Returns ids, titles and short snippets; confidential items show the title only.',
      inputSchema: z.object({
        query: z.string().min(2).max(500).describe('What you are looking for, in plain language.'),
        sources: z.array(z.string()).optional().describe('Limit to these source ids.'),
        limit: z.number().int().min(1).max(20).optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    (input) => respond(() => composer.search(ctx, input)),
  );

  server.registerTool(
    'fetch',
    {
      title: 'Fetch one item',
      description: 'Full content of one item by the id that search returned, read from its source.',
      inputSchema: z.object({ id: z.string().describe('An id such as "documents:keycloak-realm-guide".') }),
      annotations: { readOnlyHint: true },
    },
    (input) => respond(() => composer.fetch(ctx, input)),
  );

  server.registerTool(
    'invoke',
    {
      title: 'Run a registered action',
      description: invokeDescription(registry, ctx),
      inputSchema: z.object({
        source: z.string(),
        action: z.string(),
        arguments: z.record(z.string(), z.unknown()).optional(),
      }),
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    (input) => respond(() => composer.invoke(ctx, input)),
  );

  return server;
}

/** The action catalogue for this person, built from reviewed registry text. */
function invokeDescription(registry: Registry, ctx: CallContext): string {
  const lines = registry.sources.flatMap((source) =>
    source.actions
      .filter((action) => canInvoke(ctx.person, source, action.name).allow)
      .map((action) => `- source "${source.id}", action "${action.name}": ${action.description}`),
  );
  return lines.length
    ? `Run an action on a source. Actions available to you:\n${lines.join('\n')}`
    : 'Run an action on a source. No actions are available to you.';
}

async function respond(work: () => Promise<Record<string, unknown>>) {
  try {
    const result = await work();
    return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], structuredContent: result };
  } catch (error) {
    const text =
      error instanceof Denied
        ? `denied (${error.reason}): ${error.message}`
        : 'error: the call failed, see the audit log';
    return { isError: true, content: [{ type: 'text' as const, text }] };
  }
}
