// Indexing and semantic search over pgvector.
// Indexing: pull items from each source that has an `index` entry, split them into chunks,
// embed each chunk and store it with the source's ACL. Search: hybrid ranking of vector
// similarity and keyword match (reciprocal rank fusion), filtered by the person's groups.
import { z } from 'zod';
import type { Broker, PersonClaims } from './broker.js';
import { toVector, type Db } from './db.js';
import { embed } from './embeddings.js';
import { canSee, type Classification } from './policy.js';
import type { Source } from './registry.js';
import { callSourceTool, resultText, type FetchLike } from './sourceClient.js';

const ItemsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      text: z.string(),
      aclGroups: z.array(z.string()),
      classification: z.enum(['public', 'internal', 'confidential']),
    }),
  ),
});

const CHUNK_WORDS = 120;
const RRF_K = 60;

export interface IndexDeps {
  db: Db;
  broker: Broker;
  fetch: FetchLike;
}

/** Re-indexes one source from scratch. Returns the number of items indexed. */
export async function indexSource({ db, broker, fetch }: IndexDeps, source: Source): Promise<number> {
  if (!source.index || !source.scopes.index) return 0;
  const token = await broker.issueServiceToken(source.audience, [source.scopes.index], 'indexer');
  const result = await callSourceTool(source.url, token, source.index.tool, {}, fetch);
  if (result.isError) throw new Error(`indexing ${source.id} failed: ${resultText(result)}`);
  const { items } = ItemsSchema.parse(result.structuredContent);

  const rows = items.flatMap((item) =>
    chunkText(item.text).flatMap((chunk, chunkNo) => {
      const vector = embed(`${item.title}\n${chunk}`);
      return vector ? [{ item, chunk, chunkNo, vector }] : [];
    }),
  );
  await db.transaction(async (tx) => {
    await tx.query('DELETE FROM chunks WHERE source_id = $1', [source.id]);
    await tx.query(
      `INSERT INTO chunks (source_id, item_id, chunk_no, title, content, acl_groups, classification, embedding)
       SELECT $1, item_id, chunk_no, title, content, string_to_array(acl, '|'), classification, embedding::vector
         FROM unnest($2::text[], $3::int[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[])
           AS u(item_id, chunk_no, title, content, acl, classification, embedding)`,
      [
        source.id,
        rows.map((r) => r.item.id),
        rows.map((r) => r.chunkNo),
        rows.map((r) => r.item.title),
        rows.map((r) => r.chunk),
        rows.map((r) => r.item.aclGroups.join('|')),
        rows.map((r) => r.item.classification),
        rows.map((r) => toVector(r.vector)),
      ],
    );
  });
  return items.length;
}

/** Splits text at paragraph boundaries into chunks of roughly CHUNK_WORDS words. */
export function chunkText(text: string): string[] {
  const chunks: string[] = [];
  let current: string[] = [];
  let words = 0;
  for (const paragraph of text.split(/\n\s*\n/).map((p) => p.trim())) {
    if (!paragraph) continue;
    const count = paragraph.split(/\s+/).length;
    if (words > 0 && words + count > CHUNK_WORDS) {
      chunks.push(current.join('\n\n'));
      current = [];
      words = 0;
    }
    current.push(paragraph);
    words += count;
  }
  if (current.length) chunks.push(current.join('\n\n'));
  return chunks;
}

export interface SearchHit {
  id: string;
  source: string;
  itemId: string;
  title: string;
  snippet: string | null;
  classification: Classification;
  score: number;
  semanticRank: number | null;
  keywordRank: number | null;
}

/**
 * Hybrid search. Visibility is filtered inside the query (public, or ACL shares a group
 * with the person) and checked again on every hit before it is returned.
 * Confidential hits show the title only; reading them takes a fetch through the source.
 */
export async function search(
  db: Db,
  person: Pick<PersonClaims, 'sub' | 'groups' | 'scope'>,
  query: string,
  sourceIds: string[],
  limit: number,
): Promise<SearchHit[]> {
  const vector = embed(query);
  const rows = await db.query<{
    source_id: string;
    item_id: string;
    title: string;
    content: string;
    acl_groups: string[];
    classification: Classification;
    semantic_rank: number | null;
    keyword_rank: number | null;
  }>(
    `WITH visible AS (
       SELECT * FROM chunks
        WHERE source_id = ANY($2::text[]) AND (classification = 'public' OR acl_groups && $3::text[])
     ), semantic AS (
       SELECT id, row_number() OVER (ORDER BY embedding <=> $1::vector) AS rank
         FROM visible WHERE $1::vector IS NOT NULL
        ORDER BY embedding <=> $1::vector LIMIT 20
     ), keyword AS (
       -- any query word may match (OR), ranked by how well the chunk matches
       SELECT id, row_number() OVER (ORDER BY ts_rank(tsv, q) DESC) AS rank
         FROM visible, (SELECT replace(plainto_tsquery('english', $4)::text, '&', '|')::tsquery AS q) AS keywords
        WHERE tsv @@ q
        ORDER BY ts_rank(tsv, q) DESC LIMIT 20
     )
     SELECT v.source_id, v.item_id, v.title, v.content, v.acl_groups, v.classification,
            s.rank::int AS semantic_rank, k.rank::int AS keyword_rank
       FROM visible v
       LEFT JOIN semantic s ON s.id = v.id
       LEFT JOIN keyword k ON k.id = v.id
      WHERE s.id IS NOT NULL OR k.id IS NOT NULL`,
    [vector ? toVector(vector) : null, sourceIds, person.groups, query],
  );

  const best = new Map<string, SearchHit>();
  for (const row of rows) {
    if (!canSee(person, { aclGroups: row.acl_groups, classification: row.classification })) continue;
    const score = rrf(row.semantic_rank) + rrf(row.keyword_rank);
    const id = `${row.source_id}:${row.item_id}`;
    if ((best.get(id)?.score ?? -1) >= score) continue;
    best.set(id, {
      id,
      source: row.source_id,
      itemId: row.item_id,
      title: row.title,
      snippet: row.classification === 'confidential' ? null : snippet(row.content),
      classification: row.classification,
      score: Number(score.toFixed(5)),
      semanticRank: row.semantic_rank,
      keywordRank: row.keyword_rank,
    });
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Reciprocal rank fusion: 1 / (k + rank), 0 when the list did not contain the chunk. */
function rrf(rank: number | null): number {
  return rank === null ? 0 : 1 / (RRF_K + rank);
}

function snippet(content: string): string {
  const flat = content.replace(/\s+/g, ' ').trim();
  return flat.length <= 240 ? flat : `${flat.slice(0, 237)}...`;
}
