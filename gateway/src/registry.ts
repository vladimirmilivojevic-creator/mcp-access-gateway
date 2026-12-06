// Loads and validates registry.yaml: the sources and AI clients the gateway knows.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { z } from 'zod';

const name = z.string().regex(/^[a-z][a-z0-9_-]*$/);

const ActionSchema = z.object({
  name,
  tool: z.string().min(1),
  description: z.string().min(1),
  effect: z.enum(['read', 'write']),
  groups: z.array(z.string()).min(1),
  pin: z.string().regex(/^sha256:[0-9a-f]{64}$/),
});

const SourceSchema = z.object({
  id: name,
  name: z.string().min(1),
  description: z.string().min(1),
  url: z.url(),
  audience: z.string().min(1),
  groups: z.array(z.string()).min(1),
  claims: z.array(z.enum(['groups', 'name', 'email'])).default([]),
  scopes: z.object({ read: z.string(), write: z.string().optional(), index: z.string().optional() }),
  index: z.object({ tool: z.string() }).optional(),
  fetch: z.object({ tool: z.string(), idArgument: z.string().default('id') }),
  actions: z.array(ActionSchema).default([]),
});

const ClientSchema = z.object({
  id: name,
  name: z.string().min(1),
  rateLimitPerMinute: z.number().int().positive(),
  dailyTokenBudget: z.number().int().positive(),
  maxResultTokens: z.number().int().positive(),
});

const RegistrySchema = z
  .object({ clients: z.array(ClientSchema).min(1), sources: z.array(SourceSchema).min(1) })
  .refine((r) => new Set(r.sources.map((s) => s.id)).size === r.sources.length, 'source ids must be unique')
  .refine(
    (r) => new Set(r.sources.map((s) => s.audience)).size === r.sources.length,
    'audiences must be unique',
  );

export type Registry = z.infer<typeof RegistrySchema>;
export type Source = Registry['sources'][number];
export type Action = Source['actions'][number];
export type Client = Registry['clients'][number];

export function parseRegistry(yamlText: string, publicUrl: string): Registry {
  const text = yamlText.replaceAll('${PUBLIC_URL}', publicUrl);
  return RegistrySchema.parse(parse(text));
}

export function loadRegistry(publicUrl: string, file = process.env.REGISTRY_FILE): Registry {
  const path = file ?? new URL('../registry.yaml', import.meta.url);
  return parseRegistry(readFileSync(path, 'utf8'), publicUrl);
}

export function findSource(registry: Registry, id: string): Source | undefined {
  return registry.sources.find((source) => source.id === id);
}

export function findClient(registry: Registry, id: string): Client | undefined {
  return registry.clients.find((client) => client.id === id);
}
