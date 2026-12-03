-- Additive migration: old rounds remain serial with automatic handoffs disabled.
ALTER TABLE plugin_boardroom_79f8e138fc.rounds
  ADD COLUMN discussion_mode text NOT NULL DEFAULT 'serial' CHECK (discussion_mode IN ('serial','parallel')),
  ADD COLUMN max_concurrency smallint NOT NULL DEFAULT 1 CHECK (max_concurrency BETWEEN 1 AND 4),
  ADD COLUMN auto_handoff boolean NOT NULL DEFAULT false,
  ADD COLUMN max_handoffs smallint NOT NULL DEFAULT 0 CHECK (max_handoffs BETWEEN 0 AND 3),
  ADD COLUMN initial_agent_count smallint NOT NULL DEFAULT 0,
  ADD COLUMN handoffs_json jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(handoffs_json)='array' AND jsonb_array_length(handoffs_json)<=3),
  ADD COLUMN prompt_snapshot jsonb;
UPDATE plugin_boardroom_79f8e138fc.rounds SET initial_agent_count=cardinality(addressed_agent_ids);
