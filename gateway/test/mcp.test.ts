// The gateway as seen by an AI client: a real MCP client over Streamable HTTP.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PUBLIC_URL, startGateway, type TestGateway } from './helpers.js';

let gw: TestGateway;

beforeAll(async () => {
  gw = await startGateway();
});
afterAll(() => gw.close());

async function connectAs(person: string, client = 'coding-agent') {
  const token = await gw.login(person, client);
  const mcp = new Client({ name: 'test-client', version: '1.0.0' });
  await mcp.connect(
    new StreamableHTTPClientTransport(new URL(`${PUBLIC_URL}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      fetch: async (input, init) => gw.app.fetch(new Request(input, init)),
    }),
  );
  return mcp;
}

const text = (result: { content?: unknown }) => (result.content as { text: string }[])[0]!.text;

describe('MCP endpoint', () => {
  it('offers exactly search, fetch and invoke', async () => {
    const mcp = await connectAs('ana.petrovic');
    const { tools } = await mcp.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['fetch', 'invoke', 'search']);
    await mcp.close();
  });

  it('describes only the actions this person may run, using registry text', async () => {
    const ana = await connectAs('ana.petrovic');
    const anaInvoke = (await ana.listTools()).tools.find((t) => t.name === 'invoke')!;
    expect(anaInvoke.description).toContain('update_my_skills');
    expect(anaInvoke.description).toContain('flag_outdated');
    await ana.close();

    const jonas = await connectAs('jonas.keller', 'github-copilot');
    const jonasInvoke = (await jonas.listTools()).tools.find((t) => t.name === 'invoke')!;
    expect(jonasInvoke.description).toContain('No actions are available to you');
    await jonas.close();
  });

  it('searches and fetches through the same policy as the REST API', async () => {
    const mcp = await connectAs('ana.petrovic');
    const search = await mcp.callTool({
      name: 'search',
      arguments: { query: 'EU AI Act human oversight logging' },
    });
    const results = (search.structuredContent as { results: { id: string }[] }).results;
    expect(results.slice(0, 3).map((r) => r.id)).toContain('documents:eu-ai-act-checklist');

    const fetched = await mcp.callTool({ name: 'fetch', arguments: { id: 'documents:eu-ai-act-checklist' } });
    expect((fetched.structuredContent as { text: string }).text).toMatch(/human oversight/i);
    await mcp.close();
  });

  it('returns denials as tool errors with the reason', async () => {
    const mcp = await connectAs('jonas.keller', 'github-copilot');
    const denied = await mcp.callTool({ name: 'fetch', arguments: { id: 'skills:ana.petrovic' } });
    expect(denied.isError).toBe(true);
    expect(text(denied)).toContain('denied (source_not_allowed)');
    const invoke = await mcp.callTool({
      name: 'invoke',
      arguments: { source: 'skills', action: 'update_my_skills', arguments: { add: ['x'] } },
    });
    expect(invoke.isError).toBe(true);
    await mcp.close();
  });

  it('audits MCP calls under the AI client that made them', async () => {
    const { body } = await gw.call('GET', '/api/audit?limit=100', undefined, await gw.login('jonas.keller'));
    const viaCopilot = body.lines.filter(
      (l: { client: string; tool: string }) => l.client === 'github-copilot' && l.tool === 'fetch',
    );
    expect(viaCopilot[0]).toMatchObject({ decision: 'deny', reason: 'source_not_allowed' });
  });

  it('answers 401 with a pointer to the protected resource metadata', async () => {
    const response = await gw.app.fetch(new Request(`${PUBLIC_URL}/mcp`, { method: 'POST', body: '{}' }));
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain(
      `resource_metadata="${PUBLIC_URL}/.well-known/oauth-protected-resource/mcp"`,
    );
  });
});
