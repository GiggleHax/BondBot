-- Additive: previous releases ignore these nullable columns and new table.
ALTER TABLE "computers" ADD COLUMN "providerStartedAt" TIMESTAMP(3);
ALTER TABLE "computers" ADD COLUMN "lastRestartAt" TIMESTAMP(3);
ALTER TABLE "computers" ADD COLUMN "lastRestartReason" TEXT;
ALTER TABLE "computers" ADD COLUMN "restartDismissedAt" TIMESTAMP(3);

CREATE TABLE "computer_background_work" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "computerId" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "summary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "computer_background_work_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "computer_background_work_computerId_botId_threadId_key" ON "computer_background_work"("computerId", "botId", "threadId");
CREATE INDEX "computer_background_work_computerId_idx" ON "computer_background_work"("computerId");
CREATE INDEX "computer_background_work_spaceId_idx" ON "computer_background_work"("spaceId");

ALTER TABLE "computer_background_work" ADD CONSTRAINT "computer_background_work_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "computer_background_work" ADD CONSTRAINT "computer_background_work_computerId_fkey" FOREIGN KEY ("computerId") REFERENCES "computers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "computer_background_work" ADD CONSTRAINT "computer_background_work_botId_fkey" FOREIGN KEY ("botId") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "computer_background_work" ADD CONSTRAINT "computer_background_work_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakazo_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "computer_background_work" TO rakazo_app;
  END IF;
END $$;

ALTER TABLE "computer_background_work" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "computer_background_work_tenant" ON "computer_background_work"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY "computer_background_work_system" ON "computer_background_work"
    USING ((SELECT app_rls_bypass()));
