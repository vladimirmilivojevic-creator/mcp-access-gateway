// Shapes returned by the gateway's REST API.

export interface Person {
  id: string;
  name: string;
  email: string;
  title: string;
  office: string;
  groups: string[];
  scopes: string[];
}

export interface Decision {
  allow: boolean;
  reason?: string;
  message?: string;
}

export interface TokenSummary {
  aud: string | string[];
  sub: string;
  azp: string;
  scope: string;
  act?: { sub: string };
  groups?: string[];
  expiresIn: number;
  claimNames: string[];
}

export interface SearchHit {
  id: string;
  source: string;
  itemId: string;
  title: string;
  snippet: string | null;
  classification: "public" | "internal" | "confidential";
  score: number;
  semanticRank: number | null;
  keywordRank: number | null;
}

export interface SearchResult {
  results: SearchHit[];
  searched: string[];
}

export interface FetchResult {
  id: string;
  title: string;
  text: string;
  classification: string;
  narrowedToken: TokenSummary;
}

export interface InvokeResult {
  source: string;
  action: string;
  result: unknown;
}

export interface SourceView {
  id: string;
  name: string;
  description: string;
  access: Decision;
  actions: { name: string; description: string; effect: "read" | "write"; decision: Decision }[];
  narrowedToken: TokenSummary | null;
}

export interface Inspection {
  personToken: TokenSummary;
  sources: SourceView[];
}

export interface AuditLine {
  id: number;
  at: string;
  person: string;
  client: string;
  tool: string;
  source: string | null;
  action: string | null;
  decision: "allow" | "deny" | "error";
  reason: string | null;
  scopes: string | null;
  classification: string | null;
  detail: string | null;
  resultCount: number;
  resultTokens: number;
  latencyMs: number;
}

export interface RegistryView {
  clients: {
    id: string;
    name: string;
    rateLimitPerMinute: number;
    dailyTokenBudget: number;
    maxResultTokens: number;
  }[];
  sources: {
    id: string;
    name: string;
    description: string;
    audience: string;
    groups: string[];
    claims: string[];
    scopes: Record<string, string>;
    index?: { tool: string };
    fetch: { tool: string };
    actions: {
      name: string;
      tool: string;
      description: string;
      effect: string;
      groups: string[];
      pin: string;
    }[];
  }[];
  pins: {
    source: string;
    action: string;
    pinned: string;
    current: string | null;
    decision: Decision;
  }[];
  rugPull: boolean;
}
