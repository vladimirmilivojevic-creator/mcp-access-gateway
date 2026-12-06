// Wires the gateway together: identity broker, MCP endpoint, REST API for the web console,
// and the two sample sources. Everything is plain HTTP routes on one Hono app.
import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { listAudit, writeAudit } from './audit.js';
import {
  ACCESS_TOKEN_TYPE,
  Broker,
  OAuthProblem,
  TOKEN_EXCHANGE_GRANT,
  type PersonClaims,
} from './broker.js';
import { Composer, Denied, type CallContext } from './composer.js';
import type { Config } from './config.js';
import { connect, migrate, type Db } from './db.js';
import { PEOPLE, scopesForGroups } from './directory.js';
import { indexSource } from './indexer.js';
import { createMcpEndpoint } from './mcp.js';
import { loadRegistry, type Registry } from './registry.js';
import type { FetchLike } from './sourceClient.js';
import { createDocumentsServer, isRugPulled, setRugPull } from './sources/documents.js';
import { sourceEndpoint } from './sources/shared.js';
import { createSkillsServer, seedSkills } from './sources/skills.js';

export interface GatewayOptions {
  registry?: Registry;
  /** Used for sources outside this process (tests plug in extra sources here). */
  fetch?: FetchLike;
  db?: Promise<Db>;
}

type Env = { Variables: { ctx: CallContext } };

export function createGateway(config: Config, options: GatewayOptions = {}) {
  const dbPromise = options.db ?? connect(config.databaseUrl);
  const registry = options.registry ?? loadRegistry(config.publicUrl);
  const app = new Hono<Env>();

  // Sample sources live in this process. Calls to them skip the network but still go
  // through the same HTTP handling and token checks as a remote source.
  const externalFetch = options.fetch ?? fetch;
  const routedFetch: FetchLike = async (input, init) => {
    const request = new Request(input, init);
    return request.url.startsWith(`${config.publicUrl}/sources/`)
      ? app.fetch(request)
      : externalFetch(request);
  };

  // Created lazily so that loading the module never touches the network.
  let db!: Db;
  let broker!: Broker;
  let composer!: Composer;
  let started: Promise<void> | undefined; // database migrated, sources can answer
  let indexed: Promise<void> | undefined; // and the search index is filled

  async function start(): Promise<void> {
    db = await dbPromise;
    broker = new Broker(db, config.publicUrl, registry);
    composer = new Composer({ db, broker, registry, fetch: routedFetch });
    await migrate(db);
    await seedSkills(db);
  }

  async function fillIndexIfEmpty(): Promise<void> {
    const [row] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM chunks');
    if (!row?.n)
      for (const source of registry.sources) await indexSource({ db, broker, fetch: routedFetch }, source);
  }

  function ensureReady(withIndex: boolean): Promise<void> {
    // A failed start is retried on the next request (e.g. the database was still waking up).
    started ??= start().catch((error) => {
      started = undefined;
      throw error;
    });
    if (!withIndex) return started;
    indexed ??= started.then(fillIndexIfEmpty).catch((error) => {
      indexed = undefined;
      throw error;
    });
    return indexed;
  }

  app.use('*', async (c, next) => {
    // Only search needs the index. Sources, keys and sign-in must answer while it is being
    // filled, because the indexer itself calls the sources (and they fetch the JWKS).
    const path = c.req.path;
    await ensureReady(path === '/health' || path === '/mcp' || path.startsWith('/api/'));
    await next();
  });

  app.use('/api/*', cors({ origin: config.consoleOrigins, allowHeaders: ['Authorization', 'Content-Type'] }));
  app.use('/broker/*', cors({ origin: config.consoleOrigins, allowHeaders: ['Content-Type'] }));
  // MCP clients and discovery documents carry bearer tokens, never cookies.
  app.use('/mcp', cors({ origin: '*', exposeHeaders: ['WWW-Authenticate', 'Mcp-Session-Id'] }));
  app.use('/.well-known/*', cors({ origin: '*' }));
  app.use('/health', cors({ origin: '*' }));

  app.get('/', (c) =>
    c.json({ name: 'mcp-access-gateway', mcp: `${config.publicUrl}/mcp`, health: '/health' }),
  );

  app.get('/health', async (c) => {
    const [row] = await db.query<{ chunks: number }>('SELECT count(*)::int AS chunks FROM chunks');
    return c.json({ status: 'ok', sources: registry.sources.length, indexedChunks: row?.chunks ?? 0 });
  });

  // ---- Discovery documents (RFC 8414, RFC 9728) ----
  const authServerMetadata = (c: Context) =>
    c.json({
      issuer: config.publicUrl,
      token_endpoint: `${config.publicUrl}/oauth/token`,
      jwks_uri: `${config.publicUrl}/.well-known/jwks.json`,
      grant_types_supported: [TOKEN_EXCHANGE_GRANT],
      token_endpoint_auth_methods_supported: ['client_secret_basic'],
      scopes_supported: scopesForAll(),
    });
  app.get('/.well-known/oauth-authorization-server', authServerMetadata);
  app.get('/.well-known/openid-configuration', authServerMetadata);
  app.get('/.well-known/jwks.json', async (c) => c.json(await broker.jwks()));
  const resourceMetadata = (c: Context) =>
    c.json({
      resource: `${config.publicUrl}/mcp`,
      resource_name: 'MCP Access Gateway',
      authorization_servers: [config.publicUrl],
      bearer_methods_supported: ['header'],
      scopes_supported: scopesForAll(),
    });
  app.get('/.well-known/oauth-protected-resource', resourceMetadata);
  app.get('/.well-known/oauth-protected-resource/mcp', resourceMetadata);

  // ---- Identity broker ----
  app.get('/broker/people', (c) =>
    c.json({
      people: PEOPLE.map((p) => ({ ...p, scopes: scopesForGroups(p.groups) })),
      clients: registry.clients.map(({ id, name }) => ({ id, name })),
    }),
  );

  app.post('/broker/login', async (c) => {
    const body = z
      .object({ person: z.string(), client: z.string().default('web-console') })
      .parse(await c.req.json());
    try {
      const { token, claims } = await broker.issuePersonToken(body.person, body.client);
      await writeAudit(db, {
        requestId: randomUUID(),
        sessionId: claims.jti,
        person: claims.sub,
        client: claims.azp,
        tool: 'login',
        decision: 'allow',
        scopes: claims.scope,
      });
      return c.json({
        access_token: token,
        token_type: 'Bearer',
        expires_in: (claims.exp ?? 0) - (claims.iat ?? 0),
      });
    } catch (error) {
      if (error instanceof OAuthProblem)
        return c.json({ error: error.code, error_description: error.message }, 400);
      throw error;
    }
  });

  // RFC 8693 token exchange, for callers outside this process (the composer calls the broker directly).
  app.post('/oauth/token', async (c) => {
    const form = await c.req.parseBody();
    const basic = c.req.header('authorization')?.match(/^Basic (.+)$/i)?.[1];
    const [clientId, secret] = basic ? Buffer.from(basic, 'base64').toString().split(':') : [];
    const oauthError = (code: string, description: string, status: 400 | 401 = 400) =>
      c.json({ error: code, error_description: description }, status);
    if (!config.gatewayClientSecret || clientId !== 'mcp-gateway' || secret !== config.gatewayClientSecret) {
      return oauthError('invalid_client', 'client authentication failed', 401);
    }
    if (form.grant_type !== TOKEN_EXCHANGE_GRANT)
      return oauthError('unsupported_grant_type', 'only token exchange');
    if (form.subject_token_type !== ACCESS_TOKEN_TYPE)
      return oauthError('invalid_request', 'unsupported token type');
    const audience = String(form.audience ?? form.resource ?? '');
    const scopes = String(form.scope ?? '')
      .split(' ')
      .filter(Boolean);
    try {
      const { claims: _claims, ...response } = await broker.exchange(
        String(form.subject_token ?? ''),
        audience,
        scopes,
      );
      return c.json(response, 200, { 'Cache-Control': 'no-store' });
    } catch (error) {
      if (error instanceof OAuthProblem) return oauthError(error.code, error.message);
      throw error;
    }
  });

  // ---- Person authentication for /mcp and /api ----
  const authenticate = async (c: Context<Env>, next: () => Promise<void>) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    const person = token ? await broker.verifyPersonToken(token).catch(() => undefined) : undefined;
    if (!token || !person) {
      const metadata = `${config.publicUrl}/.well-known/oauth-protected-resource/mcp`;
      return c.json({ error: 'invalid_token' }, 401, {
        'WWW-Authenticate': `Bearer error="invalid_token", resource_metadata="${metadata}"`,
      });
    }
    c.set('ctx', { person: person as PersonClaims, token });
    await next();
  };

  // ---- MCP endpoint for AI clients ----
  let mcpHandler: ReturnType<typeof createMcpEndpoint> | undefined;
  app.all('/mcp', authenticate, (c) => {
    mcpHandler ??= createMcpEndpoint(composer, registry);
    const ctx = c.get('ctx');
    return mcpHandler.fetch(c.req.raw, {
      authInfo: {
        token: ctx.token,
        clientId: ctx.person.azp,
        scopes: ctx.person.scope.split(' '),
        expiresAt: ctx.person.exp,
        extra: { ctx },
      },
    });
  });

  // ---- REST API for the web console (same composer, same policy, same audit) ----
  const api = new Hono<Env>();
  api.use('*', authenticate);
  api.get('/me', (c) => c.json(c.get('ctx').person));
  api.get('/inspect', async (c) => c.json(await composer.inspect(c.get('ctx'))));
  api.post('/search', async (c) => {
    const input = z
      .object({
        query: z.string().min(2).max(500),
        sources: z.array(z.string()).optional(),
        limit: z.number().optional(),
      })
      .parse(await c.req.json());
    return c.json(await composer.search(c.get('ctx'), input));
  });
  api.post('/fetch', async (c) => {
    const input = z.object({ id: z.string().min(3) }).parse(await c.req.json());
    return c.json(await composer.fetch(c.get('ctx'), input));
  });
  api.post('/invoke', async (c) => {
    const input = z
      .object({
        source: z.string(),
        action: z.string(),
        arguments: z.record(z.string(), z.unknown()).optional(),
      })
      .parse(await c.req.json());
    return c.json(await composer.invoke(c.get('ctx'), input));
  });
  api.get('/audit', async (c) => {
    const { person } = c.get('ctx');
    const everyone = person.scope.split(' ').includes('audit:read') && c.req.query('scope') === 'all';
    const lines = await listAudit(db, {
      person: everyone ? undefined : person.sub,
      limit: Number(c.req.query('limit') ?? 50),
      afterId: Number(c.req.query('after') ?? 0),
    });
    return c.json({ lines, scope: everyone ? 'all' : 'mine' });
  });
  api.get('/registry', async (c) =>
    c.json({
      clients: registry.clients,
      sources: registry.sources.map(({ url: _url, ...source }) => source),
      pins: await composer.pinStatus(),
      rugPull: await isRugPulled(db),
    }),
  );
  api.post('/admin/reindex', async (c) =>
    c.json(
      await composer.admin(c.get('ctx'), 'reindex', async () => {
        const indexed: Record<string, number> = {};
        for (const source of registry.sources)
          indexed[source.id] = await indexSource({ db, broker, fetch: routedFetch }, source);
        return { indexed };
      }),
    ),
  );
  api.post('/admin/rug-pull', async (c) => {
    const { on } = z.object({ on: z.boolean() }).parse(await c.req.json());
    const work = async () => {
      await setRugPull(db, on);
      return { rugPull: on };
    };
    return c.json(await composer.admin(c.get('ctx'), on ? 'rug_pull_on' : 'rug_pull_off', work));
  });
  app.route('/api', api);

  // ---- Sample sources (each would be its own service in production) ----
  // The sample sources know their own audience; they do not read the gateway's registry.
  let skills: ReturnType<typeof sourceEndpoint> | undefined;
  let documents: ReturnType<typeof sourceEndpoint> | undefined;
  app.all('/sources/skills/mcp', (c) => {
    skills ??= sourceEndpoint(broker, `${config.publicUrl}/sources/skills`, (claims) =>
      createSkillsServer(db, claims),
    );
    return skills(c);
  });
  app.all('/sources/documents/mcp', (c) => {
    documents ??= sourceEndpoint(broker, `${config.publicUrl}/sources/documents`, (claims) =>
      createDocumentsServer(db, claims),
    );
    return documents(c);
  });

  app.onError((error, c) => {
    if (error instanceof Denied) return c.json({ error: error.reason, message: error.message }, 403);
    if (error instanceof z.ZodError)
      return c.json({ error: 'invalid_request', message: error.issues[0]?.message }, 400);
    if (error instanceof SyntaxError)
      return c.json({ error: 'invalid_request', message: 'invalid JSON body' }, 400);
    if (error instanceof HTTPException) return error.getResponse();
    console.error(error);
    return c.json({ error: 'internal_error' }, 500);
  });

  return {
    app,
    ready: async () => {
      await ensureReady(true);
      return { db, broker, composer, registry };
    },
  };
}

function scopesForAll(): string[] {
  return scopesForGroups(PEOPLE.flatMap((p) => p.groups).concat('platform-admins'));
}
