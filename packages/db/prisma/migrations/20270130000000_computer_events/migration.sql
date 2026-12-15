-- Additive: the previous release never reads or writes this table.
CREATE TABLE "computer_events" (
    "id" TEXT NOT NULL,
    "computerId" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "botId" TEXT,
    "operationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "action" TEXT,
    "stage" TEXT NOT NULL DEFAULT '',
    "reason" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "computer_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "computer_events_operationId_kind_stage_key" ON "computer_events"("operationId", "kind", "stage");
CREATE INDEX "computer_events_spaceId_at_idx" ON "computer_events"("spaceId", "at");
CREATE INDEX "computer_events_at_idx" ON "computer_events"("at");

ALTER TABLE "computer_events" ADD CONSTRAINT "computer_events_computerId_fkey" FOREIGN KEY ("computerId") REFERENCES "computers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "computer_events" ADD CONSTRAINT "computer_events_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same policies as computer_runs.
ALTER TABLE "computer_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY computer_events_tenant ON "computer_events"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY computer_events_system ON "computer_events"
  USING (current_setting('app.rls_bypass', true) = 'on');
