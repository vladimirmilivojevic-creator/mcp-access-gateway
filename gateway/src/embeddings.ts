// Sentence embeddings with a static model (model2vec potion-base-8M, MIT licence).
// A static model is a lookup table: split the text into WordPiece tokens, look up one
// vector per token, average them and normalize. No GPU, no API key, the same vector
// on every machine, and fast enough to embed a query inside a request.
import { readFileSync } from 'node:fs';

export const EMBEDDING_DIMS = 256;
const MAX_TOKENS = 512;
const MAX_WORD_CHARS = 100;
const UNKNOWN = '[UNK]';

interface StaticModel {
  vocab: Map<string, number>;
  unknownId: number;
  scales: Float32Array;
  weights: Int8Array;
}

let model: StaticModel | undefined;

function loadModel(): StaticModel {
  const vocab = new Map<string, number>();
  const lines = readFileSync(new URL('../model/vocab.txt', import.meta.url), 'utf8').split(/\r?\n/);
  lines.forEach((token, id) => {
    if (token) vocab.set(token, id);
  });

  // Layout: "P8M1" | rows u32 | dims u32 | rows x float32 scale | rows x dims int8
  const bin = readFileSync(new URL('../model/embeddings.bin', import.meta.url));
  const rows = bin.readUInt32LE(4);
  const dims = bin.readUInt32LE(8);
  if (bin.toString('ascii', 0, 4) !== 'P8M1' || dims !== EMBEDDING_DIMS || rows !== vocab.size) {
    throw new Error('embedding model files do not match');
  }
  const scalesStart = 12;
  const weightsStart = scalesStart + rows * 4;
  return {
    vocab,
    unknownId: vocab.get(UNKNOWN) ?? -1,
    scales: new Float32Array(bin.buffer.slice(bin.byteOffset + scalesStart, bin.byteOffset + weightsStart)),
    weights: new Int8Array(bin.buffer.slice(bin.byteOffset + weightsStart, bin.byteOffset + bin.length)),
  };
}

/** Embeds a text into a unit-length vector, or returns null when no known token remains. */
export function embed(text: string): number[] | null {
  model ??= loadModel();
  const ids = tokenize(text)
    .map((token) => model!.vocab.get(token) ?? model!.unknownId)
    .filter((id) => id !== model!.unknownId)
    .slice(0, MAX_TOKENS);
  if (ids.length === 0) return null;

  const sum = new Array<number>(EMBEDDING_DIMS).fill(0);
  for (const id of ids) {
    const scale = model.scales[id]!;
    const offset = id * EMBEDDING_DIMS;
    for (let d = 0; d < EMBEDDING_DIMS; d++) sum[d]! += model.weights[offset + d]! * scale;
  }
  const norm = Math.hypot(...sum);
  return norm === 0 ? null : sum.map((value) => value / norm);
}

/** BERT uncased tokenization: normalize, split into words and punctuation, then WordPiece. */
export function tokenize(text: string): string[] {
  model ??= loadModel();
  return splitWords(normalize(text)).flatMap((word) => wordPiece(word, model!.vocab));
}

const CONTROL = /\p{C}/u;
const WHITESPACE = /\s/u;
// Unicode punctuation plus every ASCII symbol, as BERT's pre-tokenizer treats them.
const PUNCTUATION = /[\p{P}!-/:-@[-`{-~]/u;

function normalize(text: string): string {
  let out = '';
  for (const ch of text) {
    if (WHITESPACE.test(ch)) out += ' ';
    else if (CONTROL.test(ch) || ch === '�') continue;
    else if (isCjk(ch.codePointAt(0)!)) out += ` ${ch} `;
    else out += ch;
  }
  // Strip accents (decompose, drop combining marks), then lowercase.
  return out
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase();
}

function splitWords(text: string): string[] {
  const words: string[] = [];
  let current = '';
  const flush = () => {
    if (current) words.push(current);
    current = '';
  };
  for (const ch of text) {
    if (ch === ' ') flush();
    else if (PUNCTUATION.test(ch)) {
      flush();
      words.push(ch);
    } else current += ch;
  }
  flush();
  return words;
}

/** Greedy longest-match-first WordPiece; a word that cannot be split becomes [UNK]. */
function wordPiece(word: string, vocab: Map<string, number>): string[] {
  const chars = [...word];
  if (chars.length > MAX_WORD_CHARS) return [UNKNOWN];
  const pieces: string[] = [];
  let start = 0;
  while (start < chars.length) {
    let end = chars.length;
    let piece: string | undefined;
    while (start < end) {
      const candidate = (start > 0 ? '##' : '') + chars.slice(start, end).join('');
      if (vocab.has(candidate)) {
        piece = candidate;
        break;
      }
      end--;
    }
    if (!piece) return [UNKNOWN];
    pieces.push(piece);
    start = end;
  }
  return pieces;
}

function isCjk(cp: number): boolean {
  return (
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x20000 && cp <= 0x2a6df) ||
    (cp >= 0x2a700 && cp <= 0x2ceaf) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x2f800 && cp <= 0x2fa1f)
  );
}
