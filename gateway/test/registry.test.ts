// The registry drives everything: a new source is one entry, limits are one line.
import { readFileSync } from 'node:fs';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import { findClient, loadRegistry, parseRegistry } from '../src/registry.js';
import { PUBLIC_URL, startGateway, type TestGateway } from './helpers.js';

const baseYaml = readFileSync(new URL('../registry.yaml', import.meta.url), 'utf8');

describe('parsing', () => {
  it('fills in the public URL', () => {
    const registry = parseRegistry(baseYaml, 'https://gw.example');
    expect(registry.sources[0]!.url).toBe('https://gw.example/sources/skills/mcp');
  });

  it.each([
    ['a duplicate source id', baseYaml.replace('id: documents', 'id: skills'), /unique/],
    ['a pin that is not a sha256', baseYaml.replace(/pin: sha256:[0-9a-f]{64}/, 'pin: md5:abc'), /pin/],
    ['an unknown claim', baseYaml.replace('claims: [groups]', 'claims: [salary]'), /claims/],
  ])('rejects %s', (_label, yaml, message) => {
    expect(() => parseRegistry(yaml, PUBLIC_URL)).toThrow(message);
  });

  it('loads the file shipped with the gateway', () => {
    const registry = loadRegistry(PUBLIC_URL);
    expect(registry.sources.map((s) => s.id)).toEqual(['skills', 'documents']);
    expect(findClient(registry, 'coding-agent')?.rateLimitPerMinute).toBe(60);
  });
});

// A third source built by "another team": its own MCP server, its own audience.
const HANDBOOK_URL = 'http://handbook.test/mcp';
const HANDBOOK_AUDIENCE = 'urn:example:handbook';
const handbookEntry = `
  - id: handbook
    name: Engineering handbook
    description: How we work, written by the engineering community.
    url: ${HANDBOOK_URL}
    audience: ${HANDBOOK_AUDIENCE}
    groups: [engineering]
    scopes: { read: skills:read, index: handbook:index }
    index: { tool: export_pages }
    fetch: { tool: read_page, idArgument: slug }
`;

describe('adding a source is one registry entry', () => {
  let gw: TestGateway;
  let gatewayApp: { fetch: (request: Request) => Response | Promise<Response> } | undefined;
  const pages = [
    {
      slug: 'code-review',
      title: 'Code review etiquette',
      text: 'Review within one working day. Be kind, be specific.',
    },
    {
      slug: 'on-call',
      title: 'On-call rotation',
      text: 'Each team runs a weekly on-call rotation with a handover.',
    },
  ];

  beforeAll(async () => {
    const handler = createMcpHandler(({ authInfo }) => {
      const server = new McpServer({ name: 'handbook', version: '1.0.0' });
      const scope = String(authInfo?.extra?.scope ?? '');
      server.registerTool('export_pages', {}, async () => {
        const items = pages.map((p) => ({
          id: p.slug,
          title: p.title,
          text: p.text,
          aclGroups: ['engineering'],
          classification: 'internal',
        }));
        return { content: [{ type: 'text', text: 'ok' }], structuredContent: { items } };
      });
      server.registerTool('read_page', { inputSchema: z.object({ slug: z.string() }) }, async ({ slug }) => {
        const page = pages.find((p) => p.slug === slug)!;
        return {
          content: [{ type: 'text', text: page.text }],
          structuredContent: { ...page, classification: 'internal', receivedScope: scope },
        };
      });
      return server;
    });
    // The handbook verifies tokens itself, like any external service: with the broker's
    // published JWKS, and only for its own audience.
    const handbookFetch = async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      const token = request.headers.get('authorization')?.slice('Bearer '.length) ?? '';
      const jwks = (await (
        await gatewayApp!.fetch(new Request(`${PUBLIC_URL}/.well-known/jwks.json`))
      ).json()) as JSONWebKeySet;
      const verified = await jwtVerify(token, createLocalJWKSet(jwks), {
        issuer: PUBLIC_URL,
        audience: HANDBOOK_AUDIENCE,
      }).catch(() => undefined);
      if (!verified) return new Response('unauthorized', { status: 401 });
      const extra = { scope: verified.payload.scope };
      return handler.fetch(request, { authInfo: { token, clientId: 'gateway', scopes: [], extra } });
    };

    const registry = parseRegistry(baseYaml + handbookEntry, PUBLIC_URL);
    gw = await startGateway({ registry, fetch: handbookFetch }, (created) => (gatewayApp = created.app));
  });
  afterAll(() => gw.close());

  it('makes the new source searchable and fetchable with a token narrowed to it', async () => {
    const ana = await gw.login('ana.petrovic');
    const search = await gw.call('POST', '/api/search', { query: 'weekly on-call rotation handover' }, ana);
    expect(search.body.searched).toContain('handbook');
    expect(search.body.results[0].id).toBe('handbook:on-call');

    const fetched = await gw.call('POST', '/api/fetch', { id: 'handbook:code-review' }, ana);
    expect(fetched.body.narrowedToken).toMatchObject({ aud: HANDBOOK_AUDIENCE, scope: 'skills:read' });
    expect(fetched.body.metadata.receivedScope).toBe('skills:read');
  });

  it("applies the entry's groups", async () => {
    const lena = await gw.login('lena.gruber'); // not in engineering
    const denied = await gw.call('POST', '/api/fetch', { id: 'handbook:on-call' }, lena);
    expect(denied.body.error).toBe('source_not_allowed');
  });
});

describe('client limits come from the registry', () => {
  let gw: TestGateway;

  beforeAll(async () => {
    const registry = parseRegistry(baseYaml, PUBLIC_URL);
    registry.clients = registry.clients.map((client) =>
      client.id === 'web-console'
        ? { ...client, rateLimitPerMinute: 3 }
        : client.id === 'coding-agent'
          ? { ...client, dailyTokenBudget: 50, maxResultTokens: 20 }
          : client,
    );
    gw = await startGateway({ registry });
  });
  afterAll(() => gw.close());

  it('rate-limits per person and client', async () => {
    const token = await gw.login('ana.petrovic'); // the login line counts as call 1
    expect((await gw.call('POST', '/api/search', { query: 'travel policy' }, token)).status).toBe(200);
    expect((await gw.call('POST', '/api/search', { query: 'travel policy' }, token)).status).toBe(200);
    const limited = await gw.call('POST', '/api/search', { query: 'travel policy' }, token);
    expect(limited.status).toBe(403);
    expect(limited.body.error).toBe('rate_limited');
    // another person has their own allowance
    const marko = await gw.login('marko.ilic');
    expect((await gw.call('POST', '/api/search', { query: 'travel policy' }, marko)).status).toBe(200);
  });

  it('truncates results to the client budget and stops at the daily token budget', async () => {
    const token = await gw.login('ana.petrovic', 'coding-agent');
    const first = await gw.call('POST', '/api/fetch', { id: 'documents:secure-development' }, token);
    expect(first.status).toBe(200);
    expect(first.body.text).toContain("[truncated to the client's result budget]");
    const second = await gw.call('POST', '/api/search', { query: 'secure development' }, token);
    expect(second.status).toBe(200);
    const third = await gw.call('POST', '/api/search', { query: 'secure development' }, token);
    expect(third.body.error).toBe('budget_exhausted');
  });
});
