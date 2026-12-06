// The audit line: one row per call, written to PostgreSQL and printed as one JSON line
// on stdout (where a log shipper such as Application Insights would pick it up).
import type { Db } from './db.js';

export interface AuditLine {
  requestId: string;
  sessionId?: string;
  person: string;
  client: string;
  tool: 'login' | 'search' | 'fetch' | 'invoke' | 'inspect' | 'admin';
  source?: string;
  action?: string;
  decision: 'allow' | 'deny' | 'error';
  reason?: string;
  scopes?: string;
  classification?: string;
  detail?: string;
  resultCount?: number;
  resultTokens?: number;
  latencyMs?: number;
}

export interface AuditRow extends AuditLine {
  id: number;
  at: string;
}

export async function writeAudit(db: Db, line: AuditLine): Promise<void> {
  const detail = line.detail?.slice(0, 200);
  await db.query(
    `INSERT INTO audit_log (request_id, session_id, person, client, tool, source, action, decision, reason,
       scopes, classification, detail, result_count, result_tokens, latency_ms)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [
      line.requestId,
      line.sessionId ?? null,
      line.person,
      line.client,
      line.tool,
      line.source ?? null,
      line.action ?? null,
      line.decision,
      line.reason ?? null,
      line.scopes ?? null,
      line.classification ?? null,
      detail ?? null,
      line.resultCount ?? 0,
      line.resultTokens ?? 0,
      line.latencyMs ?? 0,
    ],
  );
  if (process.env.AUDIT_STDOUT !== 'false') {
    console.log(JSON.stringify({ type: 'audit', at: new Date().toISOString(), ...line, detail }));
  }
}

export async function listAudit(
  db: Db,
  filter: { person?: string; limit?: number; afterId?: number },
): Promise<AuditRow[]> {
  return db.query<AuditRow>(
    `SELECT id::int, at, request_id AS "requestId", session_id AS "sessionId", person, client, tool, source,
            action, decision, reason, scopes, classification, detail, result_count AS "resultCount",
            result_tokens AS "resultTokens", latency_ms AS "latencyMs"
       FROM audit_log
      WHERE ($1::text IS NULL OR person = $1) AND id > $2
      ORDER BY id DESC
      LIMIT $3`,
    [filter.person ?? null, filter.afterId ?? 0, Math.min(filter.limit ?? 50, 500)],
  );
}

/** Usage for rate limits and token budgets, computed from the audit log itself. */
export async function usageFor(db: Db, person: string, client: string) {
  const [row] = await db.query<{ calls: number; tokens: number }>(
    `SELECT count(*) FILTER (WHERE at > now() - interval '1 minute')::int AS calls,
            coalesce(sum(result_tokens) FILTER (WHERE at >= date_trunc('day', now())), 0)::int AS tokens
       FROM audit_log
      WHERE person = $1 AND client = $2 AND at >= least(date_trunc('day', now()), now() - interval '1 minute')`,
    [person, client],
  );
  return { callsLastMinute: row?.calls ?? 0, tokensToday: row?.tokens ?? 0 };
}

/** Sources this session has read confidential data from (input for the flow rule). */
export async function confidentialReads(db: Db, sessionId: string): Promise<string[]> {
  const rows = await db.query<{ source: string }>(
    `SELECT DISTINCT source FROM audit_log
      WHERE session_id = $1 AND decision = 'allow' AND classification = 'confidential' AND source IS NOT NULL`,
    [sessionId],
  );
  return rows.map((row) => row.source);
}
