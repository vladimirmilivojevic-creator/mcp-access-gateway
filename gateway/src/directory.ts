// The demo identity provider: people, their groups, and which scopes each group grants.
// In production people and groups come from Entra ID through Keycloak, and the
// group-to-scope mapping is realm configuration kept in Git. The gateway only sees
// the resulting token, so swapping this file for a real IdP changes no gateway code.

export interface Person {
  id: string;
  name: string;
  email: string;
  title: string;
  office: string;
  groups: string[];
}

export const PEOPLE: Person[] = [
  {
    id: 'ana.petrovic',
    name: 'Ana Petrović',
    email: 'ana.petrovic@example.com',
    title: 'Software Engineer',
    office: 'Belgrade',
    groups: ['employees', 'engineering'],
  },
  {
    id: 'marko.ilic',
    name: 'Marko Ilić',
    email: 'marko.ilic@example.com',
    title: 'Delivery Lead, MedTech',
    office: 'Belgrade',
    groups: ['employees', 'engineering', 'project-medtech'],
  },
  {
    id: 'lena.gruber',
    name: 'Lena Gruber',
    email: 'lena.gruber@example.com',
    title: 'Security & Platform Lead',
    office: 'Vienna',
    groups: ['employees', 'security', 'platform-admins'],
  },
  {
    id: 'jonas.keller',
    name: 'Jonas Keller',
    email: 'jonas.keller@example.com',
    title: 'External contractor',
    office: 'Zurich',
    groups: ['contractors'],
  },
];

/** Scopes each group grants. A person's token carries the union for all their groups. */
export const GROUP_SCOPES: Record<string, string[]> = {
  employees: ['skills:read', 'skills:write', 'documents:read', 'documents:write'],
  contractors: ['documents:read'],
  security: ['audit:read'],
  'platform-admins': ['audit:read', 'platform:admin'],
};

export function findPerson(id: string): Person | undefined {
  return PEOPLE.find((person) => person.id === id);
}

export function scopesForGroups(groups: string[]): string[] {
  return [...new Set(groups.flatMap((group) => GROUP_SCOPES[group] ?? []))].sort();
}
