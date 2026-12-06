// Sample source 1: Skills & Experience, an MCP server over colleagues' profiles.
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { Db } from '../db.js';
import seedProfiles from './data/profiles.json' with { type: 'json' };
import { forbidden, json, missingScope, notFound, type SourceClaims } from './shared.js';

type Profile = (typeof seedProfiles)[number];

export async function seedSkills(db: Db): Promise<void> {
  for (const profile of seedProfiles) {
    await db.query(
      'INSERT INTO sample_skill_profiles (id, profile) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING',
      [profile.id, JSON.stringify(profile)],
    );
  }
}

export function profileText(p: Profile): string {
  const experience = p.experience.map((e) => `${e.project} (${e.industry}, ${e.role}): ${e.summary}`);
  return [
    `${p.name}, ${p.title}, ${p.office} office.`,
    `Skills: ${p.skills.join(', ')}.`,
    p.certifications.length ? `Certifications: ${p.certifications.join(', ')}.` : '',
    ...experience,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function createSkillsServer(db: Db, claims: SourceClaims): McpServer {
  const server = new McpServer({ name: 'sample-skills', version: '0.1.0' });
  const load = async (id: string) =>
    (await db.query<{ profile: Profile }>('SELECT profile FROM sample_skill_profiles WHERE id = $1', [id]))[0]
      ?.profile;

  server.registerTool(
    'export_profiles',
    { description: 'All profiles with their access metadata, for the search index.' },
    async () => {
      const denied = missingScope(claims, 'skills:index');
      if (denied) return denied;
      const rows = await db.query<{ profile: Profile }>(
        'SELECT profile FROM sample_skill_profiles ORDER BY id',
      );
      const items = rows.map(({ profile }) => ({
        id: profile.id,
        title: `${profile.name}, ${profile.title} (${profile.office})`,
        text: profileText(profile),
        aclGroups: ['employees'],
        classification: 'internal',
      }));
      return json({ items });
    },
  );

  server.registerTool(
    'get_profile',
    {
      description: 'One colleague profile by id.',
      inputSchema: z.object({ id: z.string() }),
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => {
      const denied = missingScope(claims, 'skills:read');
      if (denied) return denied;
      const profile = await load(id);
      if (!profile) return notFound(`no profile ${id}`);
      return json({
        id,
        title: `${profile.name}, ${profile.title} (${profile.office})`,
        text: profileText(profile),
        classification: 'internal',
      });
    },
  );

  server.registerTool(
    'update_my_skills',
    {
      description: "Add skills to the caller's own profile.",
      inputSchema: z.object({ add: z.array(z.string().trim().min(1).max(40)).min(1).max(10) }),
    },
    async ({ add }) => {
      const denied = missingScope(claims, 'skills:write');
      if (denied) return denied;
      // The source decides whose profile changes: always the token's subject.
      const profile = await load(String(claims.sub));
      if (!profile) return forbidden('only people with a profile can update it');
      const skills = [...new Set([...profile.skills, ...add])];
      await db.query('UPDATE sample_skill_profiles SET profile = $2 WHERE id = $1', [
        profile.id,
        JSON.stringify({ ...profile, skills }),
      ]);
      return json({ id: profile.id, skills });
    },
  );

  return server;
}
