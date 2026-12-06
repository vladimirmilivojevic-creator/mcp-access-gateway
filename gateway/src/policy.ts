// Access policy as small pure functions. Each rule answers allow/deny with a reason that
// ends up in the audit line, and each one is covered by table-driven tests (policy.test.ts).
import { createHash } from 'node:crypto';
import type { PersonClaims } from './broker.js';
import type { Action, Client, Source } from './registry.js';

export type Decision = { allow: true } | { allow: false; reason: string; message: string };
export type Classification = 'public' | 'internal' | 'confidential';

const ALLOW: Decision = { allow: true };
const deny = (reason: string, message: string): Decision => ({ allow: false, reason, message });

type Person = Pick<PersonClaims, 'sub' | 'groups' | 'scope'>;

const hasAnyGroup = (person: Person, groups: string[]) =>
  groups.some((group) => person.groups.includes(group));
const hasScope = (person: Person, scope: string) => person.scope.split(' ').includes(scope);

/** Rule 1: a person may use a source only if they are in one of its groups. */
export function canUseSource(person: Person, source: Source): Decision {
  return hasAnyGroup(person, source.groups)
    ? ALLOW
    : deny('source_not_allowed', `${source.name} is available to: ${source.groups.join(', ')}`);
}

/**
 * Rule 2: the scope requested in the token exchange for one operation on one source.
 * Exactly one scope, and only if the person holds it. This is what "narrowing" means.
 */
export function scopeFor(person: Person, source: Source, effect: 'read' | 'write'): string | Decision {
  const scope = source.scopes[effect];
  if (!scope) return deny('no_scope_defined', `${source.name} accepts no ${effect} operations`);
  return hasScope(person, scope) ? scope : deny('missing_scope', `your token does not carry ${scope}`);
}

/** Rule 3: only actions listed in the registry can be invoked, and only by their groups. */
export function canInvoke(person: Person, source: Source, actionName: string): Decision {
  const action = source.actions.find((a) => a.name === actionName);
  if (!action) return deny('unknown_action', `${source.id} has no registered action "${actionName}"`);
  return hasAnyGroup(person, action.groups)
    ? ALLOW
    : deny('action_not_allowed', `${action.name} is available to: ${action.groups.join(', ')}`);
}

/** Rule 4: an indexed item is visible if it is public or shares a group with the person. */
export function canSee(
  person: Person,
  item: { aclGroups: string[]; classification: Classification },
): boolean {
  return item.classification === 'public' || hasAnyGroup(person, item.aclGroups);
}

/**
 * Rule 5 (cross-source flow): once a session has read confidential data from one source,
 * write actions on any other source are blocked, so an assistant cannot carry client
 * data into a system with a wider audience.
 */
export function checkFlow(confidentialReadsFrom: string[], target: Source, action: Action): Decision {
  if (action.effect !== 'write') return ALLOW;
  const others = confidentialReadsFrom.filter((sourceId) => sourceId !== target.id);
  return others.length === 0
    ? ALLOW
    : deny(
        'flow_blocked',
        `this session read confidential data from ${others.join(', ')}; writing to ${target.id} is blocked`,
      );
}

/** Rule 6 (tool pinning): the downstream tool must still match the hash reviewed into the registry. */
export function checkPin(tool: ToolShape | undefined, action: Action): Decision {
  if (!tool) return deny('tool_missing', `the source no longer offers ${action.tool}`);
  if (pinOf(tool) !== action.pin) {
    return deny('tool_pin_mismatch', `${action.tool} changed since it was reviewed; it needs a new review`);
  }
  if (looksPoisoned(tool.description ?? '')) {
    return deny('tool_poisoning_suspected', `${action.tool} description contains instructions to the model`);
  }
  return ALLOW;
}

/** Rule 7 (cost control): per person and client, calls per minute and tokens per day. */
export function checkLimits(
  usage: { callsLastMinute: number; tokensToday: number },
  client: Client,
): Decision {
  if (usage.callsLastMinute >= client.rateLimitPerMinute) {
    return deny('rate_limited', `${client.name} is limited to ${client.rateLimitPerMinute} calls per minute`);
  }
  if (usage.tokensToday >= client.dailyTokenBudget) {
    return deny(
      'budget_exhausted',
      `${client.name} used its daily budget of ${client.dailyTokenBudget} tokens`,
    );
  }
  return ALLOW;
}

export interface ToolShape {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

/** sha256 over what the model would rely on: name, description and input schema. */
export function pinOf(tool: ToolShape): string {
  const canonical = stableJson({
    name: tool.name,
    description: tool.description ?? '',
    inputSchema: tool.inputSchema,
  });
  return `sha256:${createHash('sha256').update(canonical).digest('hex')}`;
}

// Typical tool-poisoning markers: hidden instructions, secrets, exfiltration hints.
const POISON_PATTERNS = [
  /<\s*important\s*>/i,
  /ignore (all |any )?(previous|prior) instructions/i,
  /do not (tell|mention|inform) the user/i,
  /\.ssh|id_rsa|\.env\b|api[_ -]?key|password/i,
  /(send|forward|upload) .* to https?:\/\//i,
];

export function looksPoisoned(description: string): boolean {
  return POISON_PATTERNS.some((pattern) => pattern.test(description));
}

/** Rough LLM token estimate (about four characters per token), used for budgets. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
