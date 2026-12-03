ALTER TABLE plugin_boardroom_79f8e138fc.rounds ADD COLUMN corrections jsonb NOT NULL DEFAULT '[]'::jsonb, ADD COLUMN retry_of_turn_id uuid;
ALTER TABLE plugin_boardroom_79f8e138fc.turns ADD COLUMN correction_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE UNIQUE INDEX rounds_retry_once ON plugin_boardroom_79f8e138fc.rounds(retry_of_turn_id) WHERE retry_of_turn_id IS NOT NULL;
