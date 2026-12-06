// What every sample source does before it answers: accept only a token minted for its own
// audience, then let the tool check the scope it needs. A source never sees the person's
// original token, and it has the final say on its own data.
import { createMcpHandler, type McpServer } from '@modelcontextprotocol/server';
import type { Context } from 'hono';
import type { JWTPayload } from 'jose';
import type { Broker } from '../broker.js';

export type SourceClaims = JWTPayload & { scope?: string; groups?: string[] };

export function sourceEndpoint(
  broker: Broker,
  audience: string,
  createServer: (claims: SourceClaims) => McpServer | Promise<McpServer>,
) {
  const handler = createMcpHandler(({ authInfo }) => createServer(authInfo?.extra?.claims as SourceClaims));
  return async (c: Context) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    const claims = token ? await broker.verify(token, audience).catch(() => undefined) : undefined;
    if (!token || !claims) {
      return c.json({ error: 'invalid_token' }, 401, { 'WWW-Authenticate': 'Bearer error="invalid_token"' });
    }
    const scopes = String(claims.scope ?? '').split(' ');
    return handler.fetch(c.req.raw, {
      authInfo: {
        token,
        clientId: String(claims.azp ?? ''),
        scopes,
        expiresAt: claims.exp,
        extra: { claims },
      },
    });
  };
}

export function missingScope(claims: SourceClaims, scope: string) {
  return String(claims.scope ?? '')
    .split(' ')
    .includes(scope)
    ? undefined
    : forbidden(`token lacks scope ${scope}`);
}

export function forbidden(message: string) {
  return { isError: true, content: [{ type: 'text' as const, text: `forbidden: ${message}` }] };
}

export function notFound(message: string) {
  return { isError: true, content: [{ type: 'text' as const, text: `not_found: ${message}` }] };
}

export function json<T extends Record<string, unknown>>(value: T) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], structuredContent: value };
}
