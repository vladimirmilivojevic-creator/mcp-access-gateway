-- Tables owned by the gateway: signing keys, the search index and the audit log.
CREATE EXTENSION IF NOT EXISTS vector;

-- The identity broker's ES256 signing keys. Public halves are published as JWKS.
-- (In production the private key lives in a key vault, not in a table.)
CREATE TABLE signing_keys (
  kid         text PRIMARY KEY,
  private_jwk jsonb NOT NULL,
  public_jwk  jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- One row per chunk of an indexed item. ACL and classification are copied from the
-- source at index time, so search can filter before anything leaves the gateway.
CREATE TABLE chunks (
  id             bigserial PRIMARY KEY,
  source_id      text NOT NULL,
  item_id        text NOT NULL,
  chunk_no       int NOT NULL,
  title          text NOT NULL,
  content        text NOT NULL,
  acl_groups     text[] NOT NULL,
  classification text NOT NULL CHECK (classification IN ('public', 'internal', 'confidential')),
  embedding      vector(256) NOT NULL,
  tsv            tsvector GENERATED ALWAYS AS (to_tsvector('english', title || ' ' || content)) STORED,
  indexed_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, item_id, chunk_no)
);
CREATE INDEX chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX chunks_tsv_idx ON chunks USING gin (tsv);

-- One line per call through the gateway: who, which client, what, where, and the decision.
-- Rate limits, token budgets and the cross-source flow rule are all computed from it.
CREATE TABLE audit_log (
  id             bigserial PRIMARY KEY,
  at             timestamptz NOT NULL DEFAULT now(),
  request_id     text NOT NULL,
  session_id     text,
  person         text NOT NULL,
  client         text NOT NULL,
  tool           text NOT NULL,
  source         text,
  action         text,
  decision       text NOT NULL CHECK (decision IN ('allow', 'deny', 'error')),
  reason         text,
  scopes         text,
  classification text,
  detail         text,
  result_count   int NOT NULL DEFAULT 0,
  result_tokens  int NOT NULL DEFAULT 0,
  latency_ms     int NOT NULL DEFAULT 0
);
CREATE INDEX audit_person_client_at_idx ON audit_log (person, client, at DESC);
CREATE INDEX audit_session_idx ON audit_log (session_id) WHERE session_id IS NOT NULL;

-- The audit log is append-only: updates and deletes are rejected by the database itself.
CREATE FUNCTION audit_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only';
END;
$$;
CREATE TRIGGER audit_log_no_update_or_delete
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
