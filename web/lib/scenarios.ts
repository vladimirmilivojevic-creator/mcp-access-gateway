// Guided demo steps per person: each one shows a different rule of the gateway.

export type Step =
  | { kind: "search"; query: string; label: string; explain: string }
  | { kind: "fetch"; id: string; label: string; explain: string }
  | {
      kind: "invoke";
      source: string;
      action: string;
      args: Record<string, unknown>;
      label: string;
      explain: string;
    }
  | { kind: "rugPull"; on: boolean; label: string; explain: string };

export const SCENARIOS: Record<string, Step[]> = {
  "ana.petrovic": [
    {
      kind: "search",
      query: "How should I review code that an AI assistant wrote?",
      label: "Ask a question in plain language",
      explain: "Semantic + keyword search over both sources, filtered by Ana's groups.",
    },
    {
      kind: "fetch",
      id: "skills:lena.gruber",
      label: "Open a colleague's profile",
      explain: "The token sent to the skills source has scope skills:read and no group claims.",
    },
    {
      kind: "fetch",
      id: "documents:medtech-insulin-pump",
      label: "Guess the id of a confidential project",
      explain: "Search never showed it, and the documents source refuses it too.",
    },
    {
      kind: "invoke",
      source: "skills",
      action: "update_my_skills",
      args: { add: ["Model Context Protocol"] },
      label: "Add a skill to her own profile",
      explain: "A registered write action; the source only ever changes the caller's profile.",
    },
  ],
  "marko.ilic": [
    {
      kind: "search",
      query: "insulin pump companion app project reference",
      label: "Find his project's reference",
      explain: "He is on the MedTech project: the confidential item shows with its title only.",
    },
    {
      kind: "fetch",
      id: "documents:medtech-insulin-pump",
      label: "Read the confidential document",
      explain: "Allowed, and the audit line records a confidential read for this session.",
    },
    {
      kind: "invoke",
      source: "skills",
      action: "update_my_skills",
      args: { add: ["Insulin pump firmware for the client"] },
      label: "Copy project details into the skills directory",
      explain: "Blocked: after a confidential read, writes to another source are not allowed.",
    },
    {
      kind: "invoke",
      source: "documents",
      action: "flag_outdated",
      args: { id: "medtech-insulin-pump", note: "CGM integration has shipped" },
      label: "Flag the same document as outdated",
      explain: "Allowed: writing back to the same source does not move data anywhere.",
    },
  ],
  "lena.gruber": [
    {
      kind: "search",
      query: "Who has Kubernetes and Argo CD experience?",
      label: "Find platform engineers",
      explain: "People search over the skills source, ranked by meaning and keywords.",
    },
    {
      kind: "rugPull",
      on: true,
      label: "Simulate a rug pull in the documents source",
      explain: "The source silently changes a tool description to include hidden instructions.",
    },
    {
      kind: "invoke",
      source: "documents",
      action: "flag_outdated",
      args: { id: "travel-expenses-serbia", note: "Allowances changed in 2026" },
      label: "Call the changed tool",
      explain: "Blocked: the tool no longer matches the hash pinned in the registry.",
    },
    {
      kind: "rugPull",
      on: false,
      label: "Restore the original tool",
      explain: "The pin matches again, so the action works. See every line on the Audit page.",
    },
  ],
  "jonas.keller": [
    {
      kind: "search",
      query: "onboarding checklist for a new engineer",
      label: "Search as a contractor",
      explain: "Only the documents source is searched; the skills directory is for employees.",
    },
    {
      kind: "fetch",
      id: "skills:ana.petrovic",
      label: "Try to open a colleague's profile",
      explain: "Denied by the gateway before any token is minted for the skills source.",
    },
    {
      kind: "invoke",
      source: "documents",
      action: "flag_outdated",
      args: { id: "adr-template", note: "Add a section on AI use" },
      label: "Try a write action",
      explain: "Denied: the registry lists this action for employees only.",
    },
  ],
};
