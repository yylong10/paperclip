CREATE TABLE plugin_boardroom_79f8e138fc.discussion_memory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id),
  room_id uuid NOT NULL,
  source_message_id uuid NOT NULL,
  author_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('model_summary','agent_excerpt','user_excerpt')),
  summary text NOT NULL,
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  disagreements jsonb NOT NULL DEFAULT '[]'::jsonb,
  pinned boolean NOT NULL DEFAULT false,
  resolved boolean NOT NULL DEFAULT false,
  dismissed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id,room_id,source_message_id),
  FOREIGN KEY (company_id,room_id) REFERENCES plugin_boardroom_79f8e138fc.rooms(company_id,id) ON DELETE CASCADE,
  FOREIGN KEY (company_id,room_id,source_message_id) REFERENCES plugin_boardroom_79f8e138fc.room_messages(company_id,room_id,id) ON DELETE CASCADE
);
CREATE INDEX discussion_memory_room_idx ON plugin_boardroom_79f8e138fc.discussion_memory(company_id,room_id,created_at);
ALTER TABLE plugin_boardroom_79f8e138fc.rounds ADD COLUMN handoff_decisions jsonb NOT NULL DEFAULT '[]'::jsonb;
