-- Tables owned by the two sample sources, not by the gateway. In a real deployment
-- each source is its own system with its own storage; the demo shares one database.

-- Skills & Experience: profiles are seeded from JSON; people can add skills to their own profile.
CREATE TABLE sample_skill_profiles (
  id      text PRIMARY KEY,
  profile jsonb NOT NULL
);

-- Official documents: "flag as outdated" requests raised through the invoke action.
CREATE TABLE sample_document_flags (
  id          bigserial PRIMARY KEY,
  document_id text NOT NULL,
  flagged_by  text NOT NULL,
  note        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Demo switch: when on, the documents source changes one tool description
-- (a "rug pull"), so the gateway's pinned hash no longer matches.
CREATE TABLE sample_source_settings (
  key   text PRIMARY KEY,
  value text NOT NULL
);
