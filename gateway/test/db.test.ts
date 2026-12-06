import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Broker } from '../src/broker.js';
import { loadConfig } from '../src/config.js';
import { connect, migrate, normalizeDatabaseUrl, type Db } from '../src/db.js';
import { chunkText } from '../src/indexer.js';
import { loadRegistry } from '../src/registry.js';
import { freshDb, PUBLIC_URL } from './helpers.js';

describe('database URL', () => {
  it('turns libpq-only parameters into driver options', () => {
    const { url, channelBinding } = normalizeDatabaseUrl(
      'postgresql://u:p@ep-x.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
    );
    expect(url).toBe('postgresql://u:p@ep-x.eu-central-1.aws.neon.tech/neondb?sslmode=require');
    expect(channelBinding).toBe(true);
    expect(normalizeDatabaseUrl('postgres://localhost/db').channelBinding).toBe(false);
  });
});

describe('config', () => {
  it('uses sensible defaults and the Vercel production URL', () => {
    expect(loadConfig({})).toMatchObject({ publicUrl: 'http://localhost:8080', databaseUrl: 'memory://' });
    const config = loadConfig({
      VERCEL_PROJECT_PRODUCTION_URL: 'gw.vercel.app',
      CONSOLE_ORIGINS: 'https://a.app/, https://b.app',
    });
    expect(config.publicUrl).toBe('https://gw.vercel.app');
    expect(config.consoleOrigins).toEqual(['https://a.app', 'https://b.app']);
  });
});

describe('chunking', () => {
  it('keeps paragraphs together up to about 120 words', () => {
    const paragraph = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');
    expect(chunkText(`${paragraph(50)}\n\n${paragraph(50)}`)).toHaveLength(1);
    expect(chunkText(`${paragraph(100)}\n\n${paragraph(50)}\n\n\n${paragraph(10)}`)).toHaveLength(2);
    expect(chunkText('  \n\n ')).toEqual([]);
  });
});

describe('migrations and keys', () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    ({ db, drop } = await freshDb());
  });
  afterAll(() => drop());

  it('can run twice', async () => {
    await migrate(db);
    await migrate(db);
    const rows = await db.query<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name');
    expect(rows.map((r) => r.name)).toEqual(['001_gateway.sql', '002_sample_sources.sql']);
  });

  it('rolls back a failed transaction', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.query("INSERT INTO sample_source_settings (key, value) VALUES ('t', '1')");
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.query("SELECT 1 FROM sample_source_settings WHERE key = 't'")).toEqual([]);
  });

  // Found by CI on PostgreSQL: the server closing an idle pooled connection crashed the process.
  it.skipIf(!process.env.TEST_DATABASE_URL)('survives the server closing idle connections', async () => {
    const [row] = await db.query<{ name: string }>('SELECT current_database() AS name');
    const admin = await connect(process.env.TEST_DATABASE_URL!);
    await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1', [
      row!.name,
    ]);
    await admin.close();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await db.query('SELECT 1 AS ok')).toEqual([{ ok: 1 }]);
  });

  // Real concurrency needs a real server; PGlite is single-connection.
  it.skipIf(!process.env.TEST_DATABASE_URL)(
    'agrees on one signing key under concurrent cold starts',
    async () => {
      const registry = loadRegistry(PUBLIC_URL);
      const brokers = Array.from({ length: 5 }, () => new Broker(db, PUBLIC_URL, registry));
      await Promise.all(brokers.map((b) => b.issuePersonToken('ana.petrovic', 'web-console')));
      const keys = await db.query('SELECT kid FROM signing_keys');
      expect(keys).toHaveLength(1);
    },
  );
});
