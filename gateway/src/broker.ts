// Identity broker: issues one token per person, and exchanges it (RFC 8693) for
// short-lived tokens narrowed to a single source. Tokens are ES256 JWTs; sources
// verify them with the published JWKS and never see the person's original token.
import { randomUUID } from 'node:crypto';
import {
  SignJWT,
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  importJWK,
  jwtVerify,
  type JSONWebKeySet,
  type JWK,
  type JWTPayload,
} from 'jose';
import type { Db } from './db.js';
import { findPerson, scopesForGroups } from './directory.js';
import { findClient, type Registry } from './registry.js';

export const TOKEN_EXCHANGE_GRANT = 'urn:ietf:params:oauth:grant-type:token-exchange';
export const ACCESS_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:access_token';
export const GATEWAY_ACTOR = 'mcp-gateway';
const PERSON_TOKEN_TTL = 8 * 60 * 60;
const NARROWED_TOKEN_TTL = 5 * 60;

/** Claims of a person token (the token AI clients send to the gateway). */
export interface PersonClaims extends JWTPayload {
  sub: string;
  azp: string;
  scope: string;
  groups: string[];
  name: string;
  email: string;
  jti: string;
}

/** Error codes from RFC 6749 / RFC 8693, returned as-is by /oauth/token. */
export class OAuthProblem extends Error {
  constructor(
    readonly code:
      'invalid_request' | 'invalid_client' | 'invalid_grant' | 'invalid_scope' | 'invalid_target',
    message: string,
  ) {
    super(message);
  }
}

type PrivateKey = Parameters<SignJWT['sign']>[0];

interface SigningKey {
  kid: string;
  privateKey: PrivateKey;
}

export class Broker {
  private keyPromise?: Promise<SigningKey>;
  private jwksPromise?: Promise<JSONWebKeySet>;

  constructor(
    private readonly db: Db,
    readonly issuer: string,
    private readonly registry: Registry,
  ) {}

  /** The audience of person tokens: the gateway's MCP endpoint (RFC 8707 resource). */
  get gatewayAudience(): string {
    return `${this.issuer}/mcp`;
  }

  /** Demo sign-in. In production this is the end of an OIDC login through Keycloak / Entra ID. */
  async issuePersonToken(
    personId: string,
    clientId: string,
  ): Promise<{ token: string; claims: PersonClaims }> {
    const person = findPerson(personId);
    if (!person) throw new OAuthProblem('invalid_grant', `unknown person ${personId}`);
    if (!findClient(this.registry, clientId))
      throw new OAuthProblem('invalid_client', `unknown client ${clientId}`);
    const now = Math.floor(Date.now() / 1000);
    const claims: PersonClaims = {
      iss: this.issuer,
      sub: person.id,
      aud: this.gatewayAudience,
      azp: clientId,
      scope: scopesForGroups(person.groups).join(' '),
      groups: person.groups,
      name: person.name,
      email: person.email,
      jti: randomUUID(),
      iat: now,
      exp: now + PERSON_TOKEN_TTL,
    };
    return { token: await this.sign(claims), claims };
  }

  async verifyPersonToken(token: string): Promise<PersonClaims> {
    return (await this.verify(token, this.gatewayAudience)) as PersonClaims;
  }

  /**
   * RFC 8693 token exchange. The result is valid for one source (audience), carries only
   * the requested scopes the person already has, and only the claims the registry says
   * that source needs. It can never be wider than the subject token.
   */
  async exchange(subjectToken: string, audience: string, requestedScopes: string[]) {
    const subject = await this.verifyPersonToken(subjectToken).catch(() => {
      throw new OAuthProblem('invalid_grant', 'subject token is invalid or expired');
    });
    const source = this.registry.sources.find((s) => s.audience === audience);
    if (!source) throw new OAuthProblem('invalid_target', `unknown audience ${audience}`);

    const held = new Set(subject.scope.split(' '));
    const granted = requestedScopes.filter((scope) => held.has(scope));
    if (granted.length === 0) throw new OAuthProblem('invalid_scope', 'none of the requested scopes is held');

    const now = Math.floor(Date.now() / 1000);
    const claims: JWTPayload = {
      iss: this.issuer,
      sub: subject.sub,
      aud: audience,
      azp: subject.azp,
      scope: granted.join(' '),
      act: { sub: GATEWAY_ACTOR },
      jti: randomUUID(),
      iat: now,
      exp: Math.min(now + NARROWED_TOKEN_TTL, subject.exp ?? now),
    };
    for (const claim of source.claims) claims[claim] = subject[claim];

    return {
      access_token: await this.sign(claims),
      issued_token_type: ACCESS_TOKEN_TYPE,
      token_type: 'Bearer' as const,
      expires_in: (claims.exp as number) - now,
      scope: granted.join(' '),
      claims,
    };
  }

  /** Token for the gateway's own background work (indexing, pin checks), not tied to a person. */
  async issueServiceToken(audience: string, scopes: string[], service: string): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return this.sign({
      iss: this.issuer,
      sub: `svc:${service}`,
      aud: audience,
      azp: GATEWAY_ACTOR,
      scope: scopes.join(' '),
      jti: randomUUID(),
      iat: now,
      exp: now + NARROWED_TOKEN_TTL,
    });
  }

  /** What a source does with an incoming token: check signature, issuer, audience and expiry. */
  async verify(token: string, audience: string): Promise<JWTPayload> {
    const { payload } = await jwtVerify(token, createLocalJWKSet(await this.jwks()), {
      issuer: this.issuer,
      audience,
      typ: 'at+jwt',
      algorithms: ['ES256'],
    });
    return payload;
  }

  /** Public signing keys, served at /.well-known/jwks.json. */
  jwks(): Promise<JSONWebKeySet> {
    this.jwksPromise ??= this.signingKey().then(async () => {
      const rows = await this.db.query<{ public_jwk: JWK }>(
        'SELECT public_jwk FROM signing_keys ORDER BY created_at',
      );
      return { keys: rows.map((row) => row.public_jwk) };
    });
    this.jwksPromise.catch(() => (this.jwksPromise = undefined));
    return this.jwksPromise;
  }

  private async sign(claims: JWTPayload): Promise<string> {
    const key = await this.signingKey();
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'ES256', kid: key.kid, typ: 'at+jwt' })
      .sign(key.privateKey);
  }

  /**
   * The newest key in the database, created on first use. Every instance (and every
   * serverless cold start) signs with the same key, so tokens stay valid across them.
   */
  private signingKey(): Promise<SigningKey> {
    this.keyPromise ??= this.db.transaction(async (tx) => {
      // The lock makes concurrent cold starts agree on a single key.
      await tx.query('SELECT pg_advisory_xact_lock(9068)');
      let [row] = await tx.query<{ kid: string; private_jwk: JWK }>(
        'SELECT kid, private_jwk FROM signing_keys ORDER BY created_at DESC LIMIT 1',
      );
      if (!row) {
        const kid = randomUUID();
        const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
        const privateJwk = await exportJWK(privateKey);
        const publicJwk = { ...(await exportJWK(publicKey)), kid, alg: 'ES256', use: 'sig' };
        await tx.query('INSERT INTO signing_keys (kid, private_jwk, public_jwk) VALUES ($1, $2, $3)', [
          kid,
          JSON.stringify(privateJwk),
          JSON.stringify(publicJwk),
        ]);
        row = { kid, private_jwk: privateJwk };
      }
      return { kid: row.kid, privateKey: (await importJWK(row.private_jwk, 'ES256')) as PrivateKey };
    });
    // A failed attempt (database not reachable yet) must not be cached.
    this.keyPromise.catch(() => (this.keyPromise = undefined));
    return this.keyPromise;
  }
}
