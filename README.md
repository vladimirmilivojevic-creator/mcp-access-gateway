<div align="center">

# MCP Access Gateway

**A governed access layer between AI clients and company knowledge.**<br/>
One token per person, narrowed per source. Search, fetch and invoke across every source in a registry.<br/>
An audit line for every call.

[![CI](https://github.com/vladimirmilivojevic-creator/mcp-access-gateway/actions/workflows/ci.yml/badge.svg)](https://github.com/vladimirmilivojevic-creator/mcp-access-gateway/actions/workflows/ci.yml)
[![Live demo](https://img.shields.io/badge/live%20demo-online-4f46e5?logo=vercel&logoColor=white)](https://mcp-access-gateway.vercel.app)
![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178c6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22-5fa04e?logo=nodedotjs&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-2026--07--28-111827)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17%20%2B%20pgvector-4169e1?logo=postgresql&logoColor=white)
[![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey)](LICENSE)

### [▶ Open the live demo](https://mcp-access-gateway.vercel.app)

<img src="docs/demo.gif" alt="Demo: a delivery lead reads a confidential project and is blocked from copying it into another source; a changed tool is blocked by its pin" width="960"/>

</div>

## Why

AI coding assistants are useful only when they can reach company knowledge: who knows what, which
guidelines apply, what a project already learned. Connecting each assistant to each system directly
gives every client every person's full access, with no record of what was read and no control over
what a tool description tells the model.

This gateway sits in between. AI clients connect to **one MCP endpoint**. The gateway checks policy,
exchanges the person's token for a **narrower token per source**, calls the source, and writes an
**audit line for every call**. A new source is **a registry entry, not platform code**.

## Try it in 30 seconds

Open the [live demo](https://mcp-access-gateway.vercel.app), log in as one of the demo people and
press the guided steps. Every step shows one rule; the audit feed on the right updates live.

| Log in as | Role | What you will see |
| --- | --- | --- |
| **Ana** | Software engineer | Semantic search across both sources; a profile fetched with a token that only says `skills:read`; a confidential project stays hidden; she adds a skill to her own profile. |
| **Marko** | Delivery lead, MedTech | He reads a confidential project document, then the gateway blocks copying it into the skills directory (`flow_blocked`). Writing back to the same source is allowed. |
| **Lena** | Security & platform lead | She simulates a "rug pull": the documents source changes a tool description. The call is blocked (`tool_pin_mismatch`) until the tool matches its pin again. She sees everyone's audit lines. |
| **Jonas** | External contractor | Only the documents source exists for him (`source_not_allowed`), and he cannot run write actions (`action_not_allowed`). |

> [!NOTE]
> The demo runs on free tiers (Vercel functions and a Neon database that scales to zero). The first
> request after a quiet period can take a few seconds while both wake up; the status pill on the
> page shows when the API is online. All people, documents and projects are fictional.

## Highlights

<table>
<tr>
<td width="33%" valign="top">

**Identity broker**<br/>
One ES256 token per person and AI client. For each source the gateway does an RFC 8693 token
exchange: audience = that source, scopes intersected with the person's, only the claims the source
needs, `act: mcp-gateway`, 5 minutes.

</td>
<td width="33%" valign="top">

**Registry-driven MCP composer**<br/>
`search`, `fetch` and `invoke` across every source in `registry.yaml`. Sources are ordinary MCP
servers; a test adds a third source with one entry and no code change.

</td>
<td width="33%" valign="top">

**Semantic search with pgvector**<br/>
Hybrid ranking: HNSW vector similarity fused with PostgreSQL keyword rank (reciprocal rank fusion).
ACL filtering in SQL, confidential items show a title only.

</td>
</tr>
<tr>
<td valign="top">

**Policy as plain functions**<br/>
Seven rules (source access, scope narrowing, registered actions only, visibility, cross-source flow,
tool pinning, rate limits and token budgets), each covered by a table-driven test.

</td>
<td valign="top">

**Audit line for every call**<br/>
Allow, deny or error: person, AI client, tool, source, scopes, reason, latency. Append-only by a
database trigger, and the source of truth for limits and the flow rule.

</td>
<td valign="top">

**Tested like a platform**<br/>
115 tests on real PostgreSQL in CI, 6 Playwright end-to-end tests, a coverage gate, a k6 load test,
Docker images and Kubernetes manifests validated on every push.

</td>
</tr>
</table>

## Architecture

```mermaid
---
config:
  htmlLabels: false
  flowchart:
    htmlLabels: false
---
flowchart LR
  subgraph clients["AI clients"]
    agent["Coding agent"]
    copilot["GitHub Copilot"]
    console["Web console"]
  end

  subgraph gateway["MCP Access Gateway"]
    broker["`Identity broker
    one token per person`"]
    mcp["`MCP endpoint
    search, fetch, invoke`"]
    policy["Policy rules"]
    registry[("registry.yaml")]
    index[("`Index
    pgvector + keyword`")]
    audit[("`Audit log
    append-only`")]
  end

  subgraph sources["Sources (MCP servers)"]
    skills["Skills and experience"]
    docs["Official documents"]
  end

  console -- "sign in" --> broker
  agent -- "person token" --> mcp
  copilot -- "person token" --> mcp
  console -- "person token" --> mcp
  mcp --> policy
  policy --> registry
  mcp -- "token exchange" --> broker
  mcp -- "narrowed token" --> skills
  mcp -- "narrowed token" --> docs
  mcp --> index
  mcp --> audit
```

What happens on an `invoke`:

```mermaid
sequenceDiagram
  autonumber
  participant C as AI client
  participant G as Gateway
  participant B as Identity broker
  participant S as Source (MCP server)
  participant A as Audit log
  C->>G: invoke(source, action, arguments) with the person token
  G->>G: registered action? person's groups? rate limit and token budget?
  G->>A: confidential reads in this session? (flow rule)
  G->>B: RFC 8693 exchange: audience = source, scope = documents:write
  B-->>G: narrowed token, 5 min, act = mcp-gateway
  G->>S: tools/list, compare the tool with its pin
  G->>S: tools/call with the narrowed token
  S-->>G: result
  G->>A: audit line: person, client, tool, source, decision, latency
  G-->>C: result, or "denied (reason)"
```

Adding a source is one entry like this (the registry page of the demo shows the live one):

```yaml
sources:
  - id: handbook
    name: Engineering handbook
    description: How we work, written by the engineering community.
    url: https://handbook.example.com/mcp
    audience: https://handbook.example.com
    groups: [engineering]          # who may use it at all
    claims: []                     # person claims it receives besides `sub`
    scopes: { read: handbook:read, index: handbook:index }
    index: { tool: export_pages }  # how the gateway builds the search index
    fetch: { tool: read_page, idArgument: slug }
```

## Screenshots

<table>
<tr>
<td><img src="docs/screenshots/sign-in.png" alt="Sign-in with four demo people"/></td>
<td><img src="docs/screenshots/console.png" alt="Console with guided demo, audit feed and token narrowing"/></td>
</tr>
<tr>
<td><img src="docs/screenshots/registry.png" alt="Registry with sources, actions, pins and AI client limits"/></td>
<td><img src="docs/screenshots/audit.png" alt="Audit log in the auditor view"/></td>
</tr>
</table>

## Tech stack

| Area | Choice |
| --- | --- |
| Gateway | TypeScript 6, Node.js 22, Hono, MCP TypeScript SDK v2 (Streamable HTTP), zod |
| Identity | jose (ES256, JWKS), RFC 8693 token exchange, RFC 8414 and RFC 9728 discovery documents |
| Data | PostgreSQL 17 with pgvector (HNSW) in production and CI, PGlite (Postgres in WebAssembly) for local runs |
| Embeddings | A static model2vec model (256 dimensions, int8) with a WordPiece tokenizer written in TypeScript: no API key, no GPU, under 1 ms per query |
| Console | Next.js 16, React 19, Tailwind CSS 4, TanStack Query |
| Quality | Vitest with a coverage gate, Playwright, k6, ESLint, Prettier, GitHub Actions |
| Run | Vercel (gateway and console, Frankfurt) with Neon PostgreSQL; Dockerfiles, docker compose and Kubernetes manifests for running it anywhere else |

## API overview

All `/api` and `/mcp` calls take `Authorization: Bearer <person token>`.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/mcp` | MCP endpoint (Streamable HTTP) with the tools `search`, `fetch`, `invoke` |
| `GET` | `/broker/people` | Demo people |
| `POST` | `/broker/login` | Demo sign-in: `{ person, client }` returns a person token |
| `POST` | `/oauth/token` | RFC 8693 token exchange for the confidential client `mcp-gateway` |
| `GET` | `/.well-known/oauth-authorization-server`, `/.well-known/jwks.json`, `/.well-known/oauth-protected-resource/mcp` | Discovery and public keys |
| `POST` | `/api/search` · `/api/fetch` · `/api/invoke` | The same three operations for the web console |
| `GET` | `/api/inspect` | The person token next to the narrowed token each source would receive |
| `GET` | `/api/audit?scope=all` | Audit lines (everyone's needs `audit:read`) |
| `GET` | `/api/registry` | Sources, actions, pin status, client limits |
| `POST` | `/api/admin/reindex` · `/api/admin/rug-pull` | Demo controls (need `platform:admin`) |
| `POST` | `/sources/skills/mcp` · `/sources/documents/mcp` | The two sample sources; each accepts only a token whose audience is itself |
| `GET` | `/health` | Status and number of indexed chunks |

Denials are explicit and machine-readable, for example
`403 { "error": "flow_blocked", "message": "this session read confidential data from documents; writing to skills is blocked" }`.

## CI

```mermaid
---
config:
  htmlLabels: false
  flowchart:
    htmlLabels: false
---
flowchart LR
  push["push or pull request"] --> gw["`**Gateway**
  lint, format, types
  115 tests on PostgreSQL
  coverage gate, pins, k6`"]
  push --> web["`**Console**
  lint, types, format, build`"]
  push --> img["`**Docker images**
  kubeconform`"]
  gw --> e2e["`**Playwright e2e**
  gateway on PostgreSQL`"]
  web --> e2e
```

The k6 run in CI (10 virtual users, 20 s, gateway on the runner's PostgreSQL) gives p95 of 22 ms for
search and 41 ms for fetch, with 0 failed requests out of about 9,000.

<details>
<summary><b>Run locally</b></summary>

Requirements: Node.js 22. No database is needed: without `DATABASE_URL` the gateway uses PGlite in
memory.

```bash
# gateway on http://localhost:8080
cd gateway
npm install
npm run dev

# console on http://localhost:3000 (second terminal)
cd web
npm install
npm run dev
```

Tests:

```bash
cd gateway && npm test              # PGlite; set TEST_DATABASE_URL to run on PostgreSQL
cd web && npm run build && npm run e2e   # starts the gateway and the console itself
```

Full stack with PostgreSQL and pgvector:

```bash
docker compose up --build           # console :3000, gateway :8080, PostgreSQL :5432
```

Connect an AI client: sign in to the console, open **Connect an AI client**, issue a token and paste
the generated MCP configuration (a generic `mcpServers` entry or VS Code `.vscode/mcp.json`). To try
the endpoint without an assistant, run `npx @modelcontextprotocol/inspector`.

</details>

## Design decisions

- **The registry is the integration point.** Sources are plain MCP servers described in YAML: URL,
  audience, groups, claims, scopes, which tool exports items for the index and which tool fetches
  one. The gateway has no code per source, so connecting one is a reviewed change to one file.
- **Narrow, never forward.** The person's token never reaches a source. Every call gets a token for
  that source only, with the intersection of scopes and only the claims the registry lists, so the
  skills source never sees group membership and a token stolen from one source is useless at another.
- **The source still decides.** The gateway filters and narrows, but each source checks its own
  token again (audience, scope, groups). `update_my_skills` changes only the profile of the token's
  subject, whatever the arguments say.
- **Tool descriptions are data, not instructions.** The gateway's own tools have fixed descriptions;
  source tools are pinned by a hash of name, description and schema, and descriptions with injection
  patterns are refused even when pinned.
- **The audit log is the state.** Rate limits, daily token budgets and the cross-source flow rule are
  computed from audit lines, so there is one record of what happened and nothing else to keep in sync.
- **Search without an external API.** A small static embedding model runs inside the function, so
  the demo has no API key, no cost per query and no data leaving the deployment.

**A bug CI caught.** Locally the tests ran on PGlite and passed. The first CI run on real
PostgreSQL failed with `terminating connection due to administrator command`: when the server closes
an idle pooled connection, node-postgres emits an `error` event on the pool, and the pool had no
listener, which ends a Node.js process. Neon closes idle connections every time it scales to zero, so
the deployed gateway would have crashed after quiet periods. The pool now logs the event and opens a
new connection on the next query, and a regression test terminates the database's connections and
queries again ([commit](https://github.com/vladimirmilivojevic-creator/mcp-access-gateway/commit/a0d30e7)).

## Roadmap

- [x] Identity broker with RFC 8693 token exchange and per-source audiences
- [x] Registry-driven MCP composer with search, fetch and invoke
- [x] Hybrid semantic search with pgvector
- [x] Audit line for every call, rate limits and token budgets per AI client
- [x] Tool pinning and a cross-source flow rule
- [x] CI with PostgreSQL, end-to-end tests, load test, Docker and Kubernetes checks
- [ ] Sign-in through an external identity provider (Keycloak with Entra ID) instead of demo sign-in
- [ ] Stream audit lines to a SIEM (OpenTelemetry logs)
- [ ] Incremental indexing from source change events instead of full re-index
- [ ] Per-source circuit breakers and timeouts surfaced in the console
- [ ] Helm chart and Argo CD application for AKS

---

<div align="center">

Built by **Vladimir Milivojevic** · Belgrade · [GitHub](https://github.com/vladimirmilivojevic-creator)

</div>
