# Embedding model

`embeddings.bin` and `vocab.txt` are [minishlab/potion-base-8M](https://huggingface.co/minishlab/potion-base-8M)
(MIT licence), a static Model2Vec model distilled from `BAAI/bge-base-en-v1.5`.

- `vocab.txt`: the WordPiece vocabulary, one token per line; the line number is the token id.
- `embeddings.bin`: the 29,528 x 256 embedding matrix, quantized to int8 with one float32 scale per row
  (cosine similarity to the float32 original stays above 0.9999).

Layout of `embeddings.bin` (little-endian):

| bytes            | content                    |
| ---------------- | -------------------------- |
| 4                | magic `P8M1`               |
| 4 + 4            | rows, dims (uint32)        |
| rows x 4         | per-row scale (float32)    |
| rows x dims      | quantized weights (int8)   |
