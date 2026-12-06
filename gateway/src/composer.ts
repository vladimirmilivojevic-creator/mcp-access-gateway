// The MCP composer: search, fetch and invoke across every source in the registry.
// Each call follows the same steps: check policy, narrow the token for one source,
// call the source over MCP, write one audit line. Nothing here is source-specific.
import { randomUUID } from 'node:crypto';
import { decodeJwt } from 'jose';
import { confidentialReads, usageFor, writeAudit, type AuditLine } from './audit.js';
import { OAuthProblem, type Broker, type PersonClaims } from './broker.js';
import type { Db } from './db.js';
import { indexSource, search, type SearchHit } from './indexer.js';
import {
  canInvoke,
  canUseSource,
  checkFlow,
  checkLimits,
  checkPin,
  estimateTokens,
  pinOf,
  scopeFor,
  type Decision,
} from './policy.js';
import { findClient, findSource, type Registry, type Source } from './registry.js';
import {
  callSourceTool,
  listSourceTools,
  resultText,
  type FetchLike,
  type ToolResult,
} from './sourceClient.js';

/** A policy decision that stops a call. Its reason goes to the audit line and back to the client. */
export class Denied extends Error {
  constructor(
    readonly reason: string,
    message: string,
  ) {
    super(message);
  }
}

export interface CallContext {
  person: PersonClaims;
  /** The person token; the subject token of every exchange. */
  token: string;
}

export interface ComposerDeps {
  db: Db;
  broker: Broker;
  registry: Registry;
  fetch: FetchLike;
}

type Effect = 'read' | 'write';

function enforce(decision: Decision): void {
  if (!decision.allow) throw new Denied(decision.reason, decision.message);
}

export class Composer {
  constructor(private readonly deps: ComposerDeps) {}

  /** search: semantic + keyword search over the index of every source the person may use. */
  search(ctx: CallContext, input: { query: string; sources?: string[]; limit?: number }) {
    return this.audited(ctx, { tool: 'search', detail: input.query }, async (line) => {
      await this.checkLimits(ctx);
      const sources = this.deps.registry.sources.filter(
        (s) =>
          s.index && canUseSource(ctx.person, s).allow && (!input.sources || input.sources.includes(s.id)),
      );
      if (sources.length === 0)
        throw new Denied('no_sources', 'none of the requested sources is available to you');
      const results = await search(
        this.deps.db,
        ctx.person,
        input.query,
        sources.map((s) => s.id),
        input.limit ?? 8,
      );
      const output = { results, searched: sources.map((s) => s.id) };
      line.source = sources.map((s) => s.id).join(',');
      line.resultCount = results.length;
      line.resultTokens = estimateTokens(JSON.stringify(output));
      return output;
    });
  }

  /** fetch: one item by id ("source:item"), read from the source with a narrowed token. */
  fetch(ctx: CallContext, input: { id: string }) {
    return this.audited(ctx, { tool: 'fetch', detail: input.id }, async (line) => {
      const [sourceId, ...rest] = input.id.split(':');
      const itemId = rest.join(':');
      const source = findSource(this.deps.registry, sourceId ?? '');
      if (!source || !itemId) throw new Denied('unknown_item', `"${input.id}" is not a known source:item id`);
      line.source = source.id;
      enforce(canUseSource(ctx.person, source));
      await this.checkLimits(ctx);

      const narrowed = await this.narrow(ctx, source, 'read', line);
      const result = await this.callSource(source, narrowed, source.fetch.tool, {
        [source.fetch.idArgument]: itemId,
      });
      const item = result.structuredContent as
        { title?: string; text?: string; classification?: string } | undefined;

      const maxChars = this.client(ctx).maxResultTokens * 4;
      const text = item?.text ?? resultText(result);
      const output = {
        id: input.id,
        title: item?.title ?? input.id,
        text:
          text.length > maxChars
            ? `${text.slice(0, maxChars)}\n[truncated to the client's result budget]`
            : text,
        classification: item?.classification ?? 'internal',
        metadata: { ...item, text: undefined },
        narrowedToken: summarize(narrowed),
      };
      line.classification = output.classification;
      line.resultCount = 1;
      line.resultTokens = estimateTokens(output.text);
      return output;
    });
  }

  /** invoke: run an action that the registry lists for a source. */
  invoke(ctx: CallContext, input: { source: string; action: string; arguments?: Record<string, unknown> }) {
    return this.audited(ctx, { tool: 'invoke', source: input.source, action: input.action }, async (line) => {
      const source = findSource(this.deps.registry, input.source);
      if (!source) throw new Denied('unknown_source', `no source "${input.source}" in the registry`);
      enforce(canUseSource(ctx.person, source));
      enforce(canInvoke(ctx.person, source, input.action));
      const action = source.actions.find((a) => a.name === input.action)!;
      await this.checkLimits(ctx);
      enforce(checkFlow(await confidentialReads(this.deps.db, ctx.person.jti), source, action));

      const narrowed = await this.narrow(ctx, source, action.effect, line);
      const tools = await listSourceTools(source.url, narrowed, this.deps.fetch);
      enforce(
        checkPin(
          tools.find((tool) => tool.name === action.tool),
          action,
        ),
      );

      const result = await this.callSource(source, narrowed, action.tool, input.arguments ?? {});
      // Keep search in step with writes; the registry says which sources are indexed.
      if (action.effect === 'write' && source.index) await indexSource(this.deps, source);
      const output = {
        source: source.id,
        action: action.name,
        result: result.structuredContent ?? resultText(result),
      };
      line.resultCount = 1;
      line.resultTokens = estimateTokens(JSON.stringify(output));
      return output;
    });
  }

  /** What each source would receive for this person: the narrowed token's claims, side by side. */
  inspect(ctx: CallContext) {
    return this.audited(ctx, { tool: 'inspect' }, async (line) => {
      const sources = await Promise.all(
        this.deps.registry.sources.map(async (source) => {
          const access = canUseSource(ctx.person, source);
          const actions = source.actions.map((action) => ({
            name: action.name,
            description: action.description,
            effect: action.effect,
            decision: canInvoke(ctx.person, source, action.name),
          }));
          const base = { id: source.id, name: source.name, description: source.description, access, actions };
          if (!access.allow) return { ...base, narrowedToken: null };
          const scope = scopeFor(ctx.person, source, 'read');
          if (typeof scope !== 'string') return { ...base, narrowedToken: null };
          const { access_token } = await this.deps.broker.exchange(ctx.token, source.audience, [scope]);
          return { ...base, narrowedToken: summarize(access_token) };
        }),
      );
      line.resultCount = sources.length;
      return { personToken: summarize(ctx.token), sources };
    });
  }

  /** Live check of every action's pinned hash against what the source offers now. */
  async pinStatus() {
    const checks = this.deps.registry.sources.flatMap((source) =>
      source.actions.map((action) => ({ source, action })),
    );
    return Promise.all(
      checks.map(async ({ source, action }) => {
        const token = await this.deps.broker.issueServiceToken(source.audience, [], 'pin-check');
        const tool = (await listSourceTools(source.url, token, this.deps.fetch)).find(
          (t) => t.name === action.tool,
        );
        const current = tool ? pinOf(tool) : null;
        const decision = checkPin(tool, action);
        return { source: source.id, action: action.name, pinned: action.pin, current, decision };
      }),
    );
  }

  /** Admin-only operations, also audited. */
  admin(ctx: CallContext, name: string, work: () => Promise<unknown>) {
    return this.audited(ctx, { tool: 'admin', action: name }, async () => {
      if (!ctx.person.scope.split(' ').includes('platform:admin')) {
        throw new Denied('missing_scope', 'this needs platform:admin');
      }
      return work();
    });
  }

  private client(ctx: CallContext) {
    const client = findClient(this.deps.registry, ctx.person.azp);
    if (!client) throw new Denied('unknown_client', `client "${ctx.person.azp}" is not registered`);
    return client;
  }

  private async checkLimits(ctx: CallContext) {
    const client = this.client(ctx);
    enforce(checkLimits(await usageFor(this.deps.db, ctx.person.sub, client.id), client));
  }

  /** RFC 8693 exchange for exactly one scope on exactly one source. */
  private async narrow(ctx: CallContext, source: Source, effect: Effect, line: Partial<AuditLine>) {
    const scope = scopeFor(ctx.person, source, effect);
    if (typeof scope !== 'string') return enforce(scope) as never;
    try {
      const exchanged = await this.deps.broker.exchange(ctx.token, source.audience, [scope]);
      line.scopes = exchanged.scope;
      return exchanged.access_token;
    } catch (error) {
      if (error instanceof OAuthProblem) throw new Denied(error.code, error.message);
      throw error;
    }
  }

  private async callSource(source: Source, token: string, tool: string, args: Record<string, unknown>) {
    const result: ToolResult = await callSourceTool(source.url, token, tool, args, this.deps.fetch);
    if (result.isError) {
      const text = resultText(result);
      const reason = text.startsWith('not_found') ? 'not_found' : 'source_denied';
      throw new Denied(reason, `${source.name}: ${text}`);
    }
    return result;
  }

  /** Runs one call and writes its audit line, whatever the outcome. */
  private async audited<T>(
    ctx: CallContext,
    base: Pick<AuditLine, 'tool'> & Partial<AuditLine>,
    work: (line: Partial<AuditLine>) => Promise<T>,
  ): Promise<T> {
    const started = Date.now();
    const line: Partial<AuditLine> = { ...base };
    const write = (decision: AuditLine['decision'], reason?: string) =>
      writeAudit(this.deps.db, {
        ...line,
        tool: base.tool,
        requestId: randomUUID(),
        sessionId: ctx.person.jti,
        person: ctx.person.sub,
        client: ctx.person.azp,
        decision,
        reason,
        latencyMs: Date.now() - started,
      });
    try {
      const result = await work(line);
      await write('allow');
      return result;
    } catch (error) {
      if (error instanceof Denied) await write('deny', error.reason);
      else await write('error', error instanceof Error ? error.message.slice(0, 120) : 'unknown error');
      throw error;
    }
  }
}

/** Claims worth showing for a token (never the token itself). */
function summarize(token: string) {
  const claims = decodeJwt(token);
  return {
    aud: claims.aud,
    sub: claims.sub,
    azp: claims.azp,
    scope: claims.scope,
    act: claims.act,
    groups: claims.groups,
    expiresIn: (claims.exp ?? 0) - Math.floor(Date.now() / 1000),
    claimNames: Object.keys(claims).sort(),
  };
}

export type { SearchHit };
