// Identity broker: one token per person, RFC 8693 exchange that only ever narrows.
import { decodeJwt } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCESS_TOKEN_TYPE, Broker, OAuthProblem, TOKEN_EXCHANGE_GRANT } from '../src/broker.js';
import { PUBLIC_URL, startGateway, type TestGateway } from './helpers.js';

let gw: TestGateway;
const SKILLS = `${PUBLIC_URL}/sources/skills`;
const DOCUMENTS = `${PUBLIC_URL}/sources/documents`;

beforeAll(async () => {
  gw = await startGateway();
});
afterAll(() => gw.close());

describe('person token', () => {
  it('carries the person, the client and the union of group scopes', async () => {
    const { token, claims } = await gw.broker.issuePersonToken('lena.gruber', 'coding-agent');
    expect(claims).toMatchObject({ sub: 'lena.gruber', azp: 'coding-agent', aud: `${PUBLIC_URL}/mcp` });
    expect(claims.scope.split(' ')).toEqual(
      expect.arrayContaining(['audit:read', 'platform:admin', 'skills:read']),
    );
    expect(await gw.broker.verifyPersonToken(token)).toMatchObject({ sub: 'lena.gruber' });
  });

  it('rejects unknown people and clients', async () => {
    await expect(gw.broker.issuePersonToken('nobody', 'web-console')).rejects.toThrow(OAuthProblem);
    await expect(gw.broker.issuePersonToken('ana.petrovic', 'some-bot')).rejects.toThrow(/unknown client/);
  });

  it('is not accepted where a narrowed token is expected, and vice versa', async () => {
    const { token } = await gw.broker.issuePersonToken('ana.petrovic', 'web-console');
    await expect(gw.broker.verify(token, SKILLS)).rejects.toThrow();
    const narrowed = await gw.broker.exchange(token, SKILLS, ['skills:read']);
    await expect(gw.broker.verifyPersonToken(narrowed.access_token)).rejects.toThrow();
  });
});

describe('token exchange (RFC 8693)', () => {
  it('narrows to one audience, the requested scope, and the claims the source needs', async () => {
    const { token } = await gw.broker.issuePersonToken('ana.petrovic', 'web-console');

    const forSkills = decodeJwt((await gw.broker.exchange(token, SKILLS, ['skills:read'])).access_token);
    expect(forSkills).toMatchObject({
      aud: SKILLS,
      sub: 'ana.petrovic',
      scope: 'skills:read',
      act: { sub: 'mcp-gateway' },
    });
    expect(forSkills.groups).toBeUndefined(); // skills needs no groups
    expect(forSkills.email).toBeUndefined();

    const forDocuments = decodeJwt(
      (await gw.broker.exchange(token, DOCUMENTS, ['documents:read'])).access_token,
    );
    expect(forDocuments).toMatchObject({
      aud: DOCUMENTS,
      scope: 'documents:read',
      groups: ['employees', 'engineering'],
    });
    expect((forDocuments.exp ?? 0) - (forDocuments.iat ?? 0)).toBe(300);
  });

  it('never widens: scopes the person does not hold are dropped, none left is an error', async () => {
    const { token } = await gw.broker.issuePersonToken('jonas.keller', 'web-console');
    const result = await gw.broker.exchange(token, DOCUMENTS, ['documents:read', 'documents:write']);
    expect(result.scope).toBe('documents:read');
    await expect(gw.broker.exchange(token, DOCUMENTS, ['documents:write'])).rejects.toMatchObject({
      code: 'invalid_scope',
    });
  });

  it('rejects unknown audiences and invalid subject tokens', async () => {
    const { token } = await gw.broker.issuePersonToken('ana.petrovic', 'web-console');
    await expect(gw.broker.exchange(token, 'https://elsewhere', ['skills:read'])).rejects.toMatchObject({
      code: 'invalid_target',
    });
    await expect(gw.broker.exchange('not-a-token', SKILLS, ['skills:read'])).rejects.toMatchObject({
      code: 'invalid_grant',
    });
  });

  it('a token for one source is rejected by another', async () => {
    const { token } = await gw.broker.issuePersonToken('ana.petrovic', 'web-console');
    const { access_token } = await gw.broker.exchange(token, SKILLS, ['skills:read']);
    await expect(gw.broker.verify(access_token, DOCUMENTS)).rejects.toThrow();
    const sourceResponse = await gw.app.fetch(
      new Request(`${DOCUMENTS}/mcp`, {
        method: 'POST',
        headers: { authorization: `Bearer ${access_token}`, 'content-type': 'application/json' },
        body: '{}',
      }),
    );
    expect(sourceResponse.status).toBe(401);
  });
});

describe('HTTP endpoints', () => {
  const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
  const basic = (secret: string) => `Basic ${Buffer.from(`mcp-gateway:${secret}`).toString('base64')}`;

  async function tokenRequest(fields: Record<string, string>, secret = 'test-secret') {
    const response = await gw.app.fetch(
      new Request(`${PUBLIC_URL}/oauth/token`, {
        method: 'POST',
        headers: { authorization: basic(secret), 'content-type': 'application/x-www-form-urlencoded' },
        body: form(fields),
      }),
    );
    return { status: response.status, body: (await response.json()) as Record<string, string> };
  }

  it('exchanges a token over /oauth/token for an authenticated client', async () => {
    const subject = await gw.login('ana.petrovic');
    const { status, body } = await tokenRequest({
      grant_type: TOKEN_EXCHANGE_GRANT,
      subject_token: subject,
      subject_token_type: ACCESS_TOKEN_TYPE,
      audience: SKILLS,
      scope: 'skills:read skills:write',
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({
      issued_token_type: ACCESS_TOKEN_TYPE,
      token_type: 'Bearer',
      scope: 'skills:read skills:write',
    });
    expect(body.claims).toBeUndefined();
  });

  it.each([
    [{ grant_type: 'client_credentials' }, 'test-secret', 400, 'unsupported_grant_type'],
    [
      { grant_type: TOKEN_EXCHANGE_GRANT, subject_token_type: 'urn:x' },
      'test-secret',
      400,
      'invalid_request',
    ],
    [
      { grant_type: TOKEN_EXCHANGE_GRANT, subject_token_type: ACCESS_TOKEN_TYPE },
      'wrong',
      401,
      'invalid_client',
    ],
    [
      {
        grant_type: TOKEN_EXCHANGE_GRANT,
        subject_token_type: ACCESS_TOKEN_TYPE,
        subject_token: 'x',
        audience: SKILLS,
      },
      'test-secret',
      400,
      'invalid_grant',
    ],
  ])('%j -> %i %s', async (fields, secret, status, error) => {
    const response = await tokenRequest(fields as Record<string, string>, secret);
    expect(response.status).toBe(status);
    expect(response.body.error).toBe(error);
  });

  it('publishes discovery documents and the JWKS', async () => {
    const metadata = await gw.call('GET', '/.well-known/oauth-authorization-server');
    expect(metadata.body.grant_types_supported).toEqual([TOKEN_EXCHANGE_GRANT]);
    const resource = await gw.call('GET', '/.well-known/oauth-protected-resource/mcp');
    expect(resource.body).toMatchObject({
      resource: `${PUBLIC_URL}/mcp`,
      authorization_servers: [PUBLIC_URL],
    });
    const jwks = await gw.call('GET', '/.well-known/jwks.json');
    expect(jwks.body.keys[0]).toMatchObject({ kty: 'EC', crv: 'P-256', alg: 'ES256' });
    expect(jwks.body.keys[0].d).toBeUndefined(); // never the private part
  });

  it('lists the demo people and rejects unknown logins', async () => {
    const people = await gw.call('GET', '/broker/people');
    expect(people.body.people.map((p: { id: string }) => p.id)).toContain('marko.ilic');
    const bad = await gw.call('POST', '/broker/login', { person: 'nobody' });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('invalid_grant');
  });
});

describe('signing key', () => {
  it('is shared by every broker instance on the same database', async () => {
    const other = new Broker(gw.db, PUBLIC_URL, gw.registry);
    const { token } = await other.issuePersonToken('ana.petrovic', 'web-console');
    await expect(gw.broker.verifyPersonToken(token)).resolves.toMatchObject({ sub: 'ana.petrovic' });
  });
});
