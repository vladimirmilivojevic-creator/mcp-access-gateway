// End-to-end through the REST API: search, fetch, invoke, every rule, every audit line.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startGateway, type TestGateway } from './helpers.js';

let gw: TestGateway;
let ana: string;
let marko: string;
let lena: string;
let jonas: string;

beforeAll(async () => {
  gw = await startGateway();
  ana = await gw.login('ana.petrovic');
  marko = await gw.login('marko.ilic');
  lena = await gw.login('lena.gruber');
  jonas = await gw.login('jonas.keller');
});
afterAll(() => gw.close());

const ids = (results: { id: string }[]) => results.map((r) => r.id);

describe('health and authentication', () => {
  it('reports a filled index', async () => {
    const { status, body } = await gw.call('GET', '/health');
    expect(status).toBe(200);
    expect(body.indexedChunks).toBeGreaterThan(20);
  });

  it('rejects calls without a valid person token and points to the resource metadata', async () => {
    const missing = await gw.call('POST', '/api/search', { query: 'travel' });
    expect(missing.status).toBe(401);
    expect(missing.headers.get('www-authenticate')).toContain('oauth-protected-resource');
    const forged = await gw.call('POST', '/api/search', { query: 'travel' }, `${ana}x`);
    expect(forged.status).toBe(401);
  });

  it('validates input', async () => {
    expect((await gw.call('POST', '/api/search', { query: 'x' }, ana)).status).toBe(400);
    const notJson = await gw.app.fetch(
      new Request('http://gateway.test/api/fetch', {
        method: 'POST',
        headers: { authorization: `Bearer ${ana}`, 'content-type': 'application/json' },
        body: '{',
      }),
    );
    expect(notJson.status).toBe(400);
  });
});

describe('search', () => {
  it('finds the right document for a plain-language question', async () => {
    const { body } = await gw.call(
      'POST',
      '/api/search',
      { query: 'How should I review code an AI assistant wrote?' },
      ana,
    );
    expect(body.results[0].id).toBe('documents:ai-coding-assistants');
    expect(body.searched).toEqual(['skills', 'documents']);
  });

  it('finds people by skill across sources', async () => {
    const { body } = await gw.call('POST', '/api/search', { query: 'Keycloak token exchange expert' }, ana);
    expect(ids(body.results).slice(0, 3)).toContain('skills:lena.gruber');
  });

  it('hides confidential items from people outside the project, and shows titles only to members', async () => {
    const query = { query: 'insulin pump companion app project reference' };
    const asAna = await gw.call('POST', '/api/search', query, ana);
    expect(ids(asAna.body.results)).not.toContain('documents:medtech-insulin-pump');
    const asMarko = await gw.call('POST', '/api/search', query, marko);
    const hit = asMarko.body.results.find((r: { id: string }) => r.id === 'documents:medtech-insulin-pump');
    expect(hit).toMatchObject({ classification: 'confidential', snippet: null });
  });

  it('only searches sources the person may use', async () => {
    const { body } = await gw.call('POST', '/api/search', { query: 'Kubernetes engineer' }, jonas);
    expect(body.searched).toEqual(['documents']);
    expect(ids(body.results).every((id: string) => id.startsWith('documents:'))).toBe(true);
    const onlySkills = await gw.call(
      'POST',
      '/api/search',
      { query: 'Kubernetes', sources: ['skills'] },
      jonas,
    );
    expect(onlySkills.status).toBe(403);
    expect(onlySkills.body.error).toBe('no_sources');
  });
});

describe('fetch', () => {
  it('reads from the source with a token narrowed to that source', async () => {
    const { status, body } = await gw.call('POST', '/api/fetch', { id: 'skills:lena.gruber' }, ana);
    expect(status).toBe(200);
    expect(body.text).toContain('Keycloak');
    expect(body.narrowedToken).toMatchObject({
      aud: 'http://gateway.test/sources/skills',
      scope: 'skills:read',
    });
    expect(body.narrowedToken.claimNames).not.toContain('groups');
  });

  it('lets the source have the final say on confidential documents', async () => {
    const denied = await gw.call('POST', '/api/fetch', { id: 'documents:medtech-insulin-pump' }, ana);
    expect(denied.status).toBe(403);
    expect(denied.body.error).toBe('source_denied');
    const allowed = await gw.call('POST', '/api/fetch', { id: 'documents:medtech-insulin-pump' }, marko);
    expect(allowed.body.classification).toBe('confidential');
  });

  it.each([
    ['skills:lena.gruber', 'jonas', 'source_not_allowed'],
    ['skills:nobody', 'ana', 'not_found'],
    ['wiki:page-1', 'ana', 'unknown_item'],
    ['documents', 'ana', 'unknown_item'],
  ])('%s as %s -> %s', async (id, who, error) => {
    const token = who === 'ana' ? ana : jonas;
    const { status, body } = await gw.call('POST', '/api/fetch', { id }, token);
    expect(status).toBe(403);
    expect(body.error).toBe(error);
  });
});

describe('invoke', () => {
  it('runs a registered action and keeps the index in step', async () => {
    const { status, body } = await gw.call(
      'POST',
      '/api/invoke',
      { source: 'skills', action: 'update_my_skills', arguments: { add: ['Model Context Protocol'] } },
      ana,
    );
    expect(status).toBe(200);
    expect(body.result.skills).toContain('Model Context Protocol');
    const search = await gw.call(
      'POST',
      '/api/search',
      { query: 'Model Context Protocol', sources: ['skills'] },
      lena,
    );
    expect(search.body.results[0].id).toBe('skills:ana.petrovic');
  });

  it.each([
    [
      { source: 'skills', action: 'update_my_skills', arguments: { add: ['Spark'] } },
      'jonas',
      'source_not_allowed',
    ],
    [{ source: 'skills', action: 'drop_tables' }, 'ana', 'unknown_action'],
    [{ source: 'hr', action: 'raise_salary' }, 'ana', 'unknown_source'],
    [
      { source: 'documents', action: 'flag_outdated', arguments: { id: 'adr-template', note: 'x' } },
      'jonas',
      'action_not_allowed',
    ],
  ])('%j as %s -> %s', async (input, who, error) => {
    const { status, body } = await gw.call('POST', '/api/invoke', input, who === 'ana' ? ana : jonas);
    expect(status).toBe(403);
    expect(body.error).toBe(error);
  });

  it('reports a source-side rejection (invalid arguments)', async () => {
    const { status, body } = await gw.call(
      'POST',
      '/api/invoke',
      { source: 'documents', action: 'flag_outdated', arguments: { id: 'adr-template' } },
      ana,
    );
    expect(status).toBe(403);
    expect(body.error).toBe('source_denied');
  });

  it('blocks a write to another source after a confidential read (cross-source flow)', async () => {
    const fresh = await gw.login('marko.ilic'); // new session
    const before = await gw.call(
      'POST',
      '/api/invoke',
      { source: 'skills', action: 'update_my_skills', arguments: { add: ['IEC 62366'] } },
      fresh,
    );
    expect(before.status).toBe(200);
    await gw.call('POST', '/api/fetch', { id: 'documents:medtech-insulin-pump' }, fresh);
    const after = await gw.call(
      'POST',
      '/api/invoke',
      { source: 'skills', action: 'update_my_skills', arguments: { add: ['Insulin pumps'] } },
      fresh,
    );
    expect(after.status).toBe(403);
    expect(after.body.error).toBe('flow_blocked');
    // Writing back to the same source is fine: the data does not move.
    const sameSource = await gw.call(
      'POST',
      '/api/invoke',
      {
        source: 'documents',
        action: 'flag_outdated',
        arguments: { id: 'medtech-insulin-pump', note: 'CGM integration is live' },
      },
      fresh,
    );
    expect(sameSource.status).toBe(200);
  });

  it('blocks an action whose tool changed after review (rug pull), until it is reviewed again', async () => {
    const flag = {
      source: 'documents',
      action: 'flag_outdated',
      arguments: { id: 'travel-expenses-serbia', note: 'new allowances' },
    };
    expect((await gw.call('POST', '/api/admin/rug-pull', { on: true }, ana)).status).toBe(403); // admins only
    expect((await gw.call('POST', '/api/admin/rug-pull', { on: true }, lena)).status).toBe(200);
    const blocked = await gw.call('POST', '/api/invoke', flag, ana);
    expect(blocked.body.error).toBe('tool_pin_mismatch');
    const registry = await gw.call('GET', '/api/registry', undefined, ana);
    expect(registry.body.rugPull).toBe(true);
    expect(
      registry.body.pins.find((p: { action: string }) => p.action === 'flag_outdated').decision.reason,
    ).toBe('tool_pin_mismatch');
    await gw.call('POST', '/api/admin/rug-pull', { on: false }, lena);
    expect((await gw.call('POST', '/api/invoke', flag, ana)).status).toBe(200);
  });
});

describe('token inspector', () => {
  it('shows what each source would receive', async () => {
    const { body } = await gw.call('GET', '/api/inspect', undefined, jonas);
    expect(body.personToken.scope).toBe('documents:read');
    const [skills, documents] = body.sources;
    expect(skills).toMatchObject({ id: 'skills', access: { allow: false }, narrowedToken: null });
    expect(documents.narrowedToken).toMatchObject({ scope: 'documents:read', groups: ['contractors'] });
  });
});

describe('audit', () => {
  it('writes one line per call with the decision and reason', async () => {
    const { body } = await gw.call('GET', '/api/audit?limit=200', undefined, jonas);
    expect(body.scope).toBe('mine');
    expect(body.lines.every((line: { person: string }) => line.person === 'jonas.keller')).toBe(true);
    const denied = body.lines.find((line: { reason: string }) => line.reason === 'source_not_allowed');
    expect(denied).toMatchObject({ decision: 'deny', client: 'web-console' });
    expect(body.lines.find((line: { tool: string }) => line.tool === 'login')).toBeDefined();
  });

  it('records narrowed scopes and classification for reads', async () => {
    const { body } = await gw.call('GET', '/api/audit?limit=200', undefined, marko);
    const read = body.lines.find(
      (line: { tool: string; decision: string }) => line.tool === 'fetch' && line.decision === 'allow',
    );
    expect(read).toMatchObject({
      source: 'documents',
      scopes: 'documents:read',
      classification: 'confidential',
    });
  });

  it('lets auditors read everyone, others only themselves', async () => {
    const all = await gw.call('GET', '/api/audit?scope=all&limit=500', undefined, lena);
    expect(all.body.scope).toBe('all');
    expect(new Set(all.body.lines.map((l: { person: string }) => l.person)).size).toBeGreaterThan(2);
    const mine = await gw.call('GET', '/api/audit?scope=all', undefined, ana);
    expect(mine.body.scope).toBe('mine');
  });

  it('is append-only in the database', async () => {
    await expect(gw.db.query('UPDATE audit_log SET decision = $1', ['allow'])).rejects.toThrow(/append-only/);
    await expect(gw.db.query('DELETE FROM audit_log')).rejects.toThrow(/append-only/);
  });
});

describe('admin', () => {
  it('re-indexes all sources for platform admins only', async () => {
    expect((await gw.call('POST', '/api/admin/reindex', {}, ana)).body.error).toBe('missing_scope');
    const { body } = await gw.call('POST', '/api/admin/reindex', {}, lena);
    expect(body.indexed).toEqual({ skills: 12, documents: 14 });
  });

  it('returns who is calling', async () => {
    const { body } = await gw.call('GET', '/api/me', undefined, ana);
    expect(body).toMatchObject({ sub: 'ana.petrovic', azp: 'web-console' });
  });
});
