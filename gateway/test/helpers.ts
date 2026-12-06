// Test harness: a full gateway in-process. Locally it runs on PGlite; in CI
// TEST_DATABASE_URL points at a PostgreSQL + pgvector service and every test file
// gets its own fresh database.
import { randomUUID } from 'node:crypto';
import { createGateway, type GatewayOptions } from '../src/gateway.js';
import { loadConfig } from '../src/config.js';
import { connect, type Db } from '../src/db.js';

process.env.AUDIT_STDOUT = 'false';

export const PUBLIC_URL = 'http://gateway.test';

export async function freshDb(): Promise<{ db: Db; drop: () => Promise<void> }> {
  const adminUrl = process.env.TEST_DATABASE_URL;
  if (!adminUrl) {
    const db = await connect('memory://');
    return { db, drop: () => db.close() };
  }
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const admin = await connect(adminUrl);
  await admin.exec(`CREATE DATABASE ${name}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const db = await connect(url.toString());
  return {
    db,
    drop: async () => {
      await db.close();
      await admin.exec(`DROP DATABASE ${name} WITH (FORCE)`);
      await admin.close();
    },
  };
}

export async function startGateway(
  options: Omit<GatewayOptions, 'db'> = {},
  onCreate?: (gateway: ReturnType<typeof createGateway>) => void,
) {
  const { db, drop } = await freshDb();
  const config = loadConfig({ PUBLIC_URL, DATABASE_URL: 'unused://', GATEWAY_CLIENT_SECRET: 'test-secret' });
  const gateway = createGateway(config, { ...options, db: Promise.resolve(db) });
  onCreate?.(gateway);
  const deps = await gateway.ready();

  async function call(method: string, path: string, body?: unknown, token?: string) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    const response = await gateway.app.fetch(
      new Request(`${PUBLIC_URL}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }),
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: response.status, headers: response.headers, body: (await response.json()) as any };
  }

  async function login(person: string, client = 'web-console'): Promise<string> {
    const { body } = await call('POST', '/broker/login', { person, client });
    return body.access_token;
  }

  return { ...gateway, ...deps, call, login, close: drop };
}

export type TestGateway = Awaited<ReturnType<typeof startGateway>>;
