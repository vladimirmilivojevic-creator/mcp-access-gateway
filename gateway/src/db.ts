// One small database interface over two drivers:
// node-postgres for PostgreSQL (CI, Docker, Neon) and PGlite (PostgreSQL compiled to WASM)
// for local development and fast tests without a database server.
import { readFileSync } from 'node:fs';
import pg from 'pg';

export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs a script with several statements (migrations). */
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function connect(databaseUrl: string): Promise<Db> {
  if (databaseUrl.startsWith('memory://') || databaseUrl.startsWith('file://')) {
    return connectPglite(databaseUrl);
  }
  return connectPostgres(databaseUrl);
}

/**
 * Hosted Postgres URLs often carry libpq-only parameters. node-postgres does not
 * understand `channel_binding`, so it is turned into the matching driver option.
 */
export function normalizeDatabaseUrl(databaseUrl: string): { url: string; channelBinding: boolean } {
  const url = new URL(databaseUrl);
  const channelBinding = url.searchParams.get('channel_binding') === 'require';
  url.searchParams.delete('channel_binding');
  return { url: url.toString(), channelBinding };
}

function connectPostgres(databaseUrl: string): Db {
  const { url, channelBinding } = normalizeDatabaseUrl(databaseUrl);
  const pool = new pg.Pool({
    connectionString: url,
    enableChannelBinding: channelBinding,
    max: 5,
    idleTimeoutMillis: 10_000,
  });
  // The server may close idle connections at any time (Neon does when it scales to zero).
  // pg re-emits that on the pool, and an 'error' event without a listener ends the process.
  // The pool already drops the broken client and opens a new one on the next query.
  pool.on('error', (error: Error & { code?: string }) => {
    console.warn(JSON.stringify({ level: 'warn', msg: 'idle database connection closed', code: error.code }));
  });
  const wrap = (client: pg.Pool | pg.PoolClient): Db => ({
    async query<T>(sql: string, params: unknown[] = []) {
      const result = await client.query(sql, params);
      return result.rows as T[];
    },
    async exec(sql: string) {
      await client.query(sql);
    },
    transaction: (fn) => transaction(fn),
    close: () => pool.end(),
  });
  async function transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn({ ...wrap(client), transaction: (inner) => inner(wrap(client)) });
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  return wrap(pool);
}

async function connectPglite(databaseUrl: string): Promise<Db> {
  // Loaded lazily: production uses PostgreSQL and never pays for the WASM module.
  const { PGlite } = await import('@electric-sql/pglite');
  const { vector } = await import('@electric-sql/pglite-pgvector');
  const dataDir = databaseUrl.startsWith('file://') ? databaseUrl.slice('file://'.length) : undefined;
  const lite = await PGlite.create({ dataDir, extensions: { vector } });
  type Tx = Pick<typeof lite, 'query' | 'exec'>;
  const wrap = (client: Tx): Db => ({
    async query<T>(sql: string, params: unknown[] = []) {
      const result = await client.query<T>(sql, params);
      return result.rows;
    },
    async exec(sql: string) {
      await client.exec(sql);
    },
    transaction: (fn) =>
      lite.transaction((tx) => fn({ ...wrap(tx), transaction: (inner) => inner(wrap(tx)) })),
    close: () => lite.close(),
  });
  return wrap(lite);
}

const MIGRATIONS = ['001_gateway.sql', '002_sample_sources.sql'];

/** Applies pending SQL migrations in order. Safe to run from several instances at once. */
export async function migrate(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(8693)');
    await tx.exec(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const applied = new Set(
      (await tx.query<{ name: string }>('SELECT name FROM schema_migrations')).map((row) => row.name),
    );
    for (const name of MIGRATIONS) {
      if (applied.has(name)) continue;
      await tx.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
      await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
  });
}

/** pgvector literal for a query parameter: '[0.1,0.2,...]'. */
export function toVector(values: number[]): string {
  return `[${values.join(',')}]`;
}
