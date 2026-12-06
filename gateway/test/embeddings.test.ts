import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EMBEDDING_DIMS, embed, tokenize } from '../src/embeddings.js';

// Expected tokens and vectors produced by the reference Python implementation
// (HF tokenizers + model2vec) for the same quantized model.
const reference = JSON.parse(
  readFileSync(new URL('./embedding-reference.json', import.meta.url), 'utf8'),
) as {
  tokens: Record<string, string[]>;
  vectorsFirst8: Record<string, number[]>;
};

const cosine = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + value * b[i]!, 0);

describe('embeddings', () => {
  it.each(Object.entries(reference.tokens))('tokenizes like the reference: %s', (text, tokens) => {
    expect(tokenize(text)).toEqual(tokens);
  });

  it.each(Object.entries(reference.vectorsFirst8))('embeds like the reference: %s', (text, first8) => {
    const vector = embed(text)!;
    expect(vector).toHaveLength(EMBEDDING_DIMS);
    vector.slice(0, 8).forEach((value, i) => expect(value).toBeCloseTo(first8[i]!, 4));
    expect(Math.hypot(...vector)).toBeCloseTo(1, 6);
  });

  it('puts related sentences closer than unrelated ones', () => {
    const query = embed('who can help with OAuth token exchange in Keycloak?')!;
    const related = embed('Security architect with Keycloak, OpenID Connect and token exchange experience')!;
    const unrelated = embed('Travel is booked through the travel desk ten days in advance')!;
    expect(cosine(query, related)).toBeGreaterThan(cosine(query, unrelated) + 0.2);
  });

  it('returns null when nothing known is left', () => {
    expect(embed('')).toBeNull();
    expect(embed('☃☃☃')).toBeNull();
  });

  it('marks words longer than 100 characters as unknown', () => {
    expect(tokenize('a'.repeat(101))).toEqual(['[UNK]']);
  });
});
