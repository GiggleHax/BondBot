-- Additive performance indexes and row-level security for computer_updates.
-- Safe to apply alongside the previous release's code.

-- Eliminate full-table scans on usage_records during usage.breakdown spend-gap checks.
CREATE INDEX IF NOT EXISTS "usage_records_user_untagged_idx"
  ON "usage_records" ("userId", "provider")
  WHERE "fundingSource" = 'customer' AND "billing" IS NULL;

CREATE INDEX IF NOT EXISTS "usage_records_user_unpriced_compat_idx"
  ON "usage_records" ("userId", "model")
  WHERE "fundingSource" = 'customer' AND "provider" = 'openai-compatible' AND "costUsd" IS NULL;

-- Index compact operationId lookups for readSessionUsage.
CREATE INDEX IF NOT EXISTS "usage_records_space_compact_op_idx"
  ON "usage_records" ("spaceId", "operationId" text_pattern_ops)
  WHERE "operationId" LIKE 'compact:%';

-- Composite indexes for thread message counts, cleared-event scans, and computer log keyset pagination.
CREATE INDEX IF NOT EXISTS "messages_threadId_role_idx"
  ON "messages" ("threadId", "role");

CREATE INDEX IF NOT EXISTS "events_threadId_type_seq_idx"
  ON "events" ("threadId", "type", "seq" DESC);

CREATE INDEX IF NOT EXISTS "computer_events_spaceId_at_id_desc_idx"
  ON "computer_events" ("spaceId", "at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "computer_events_spaceId_kind_at_idx"
  ON "computer_events" ("spaceId", "kind", "at");

-- Row-level security for computer_updates (matching all other computer_* tables).
ALTER TABLE "computer_updates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY computer_updates_tenant ON "computer_updates"
  USING (
    EXISTS (
      SELECT 1 FROM "computers"
      WHERE "computers"."id" = "computer_updates"."computerId"
        AND "computers"."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    )
  );
CREATE POLICY computer_updates_system ON "computer_updates"
  USING ((SELECT app_rls_bypass()));
