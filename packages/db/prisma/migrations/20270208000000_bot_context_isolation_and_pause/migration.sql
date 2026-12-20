-- Bot pause/standby, tiered context isolation, private bot skills, thread contextEpoch, and Ask-First proposals.

ALTER TABLE "bots"
  ADD COLUMN IF NOT EXISTS "pausedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "contextMode" TEXT NOT NULL DEFAULT 'connected',
  ADD COLUMN IF NOT EXISTS "allowOwnMemory" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "allowSharedMemory" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "autoMemoryMode" TEXT NOT NULL DEFAULT 'auto',
  ADD COLUMN IF NOT EXISTS "allowOwnSkills" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "allowSharedSkills" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "autoSkillMode" TEXT NOT NULL DEFAULT 'auto',
  ADD COLUMN IF NOT EXISTS "allowInterBotComms" BOOLEAN NOT NULL DEFAULT true;

-- Honor existing bots that already opted into isolated external memory by also disabling Space shared markdown memory.
UPDATE "bots"
SET "allowSharedMemory" = false,
    "contextMode" = 'custom'
WHERE "memoryScope" = 'isolated'
  AND "contextMode" = 'connected';

ALTER TABLE "threads"
  ADD COLUMN IF NOT EXISTS "contextEpoch" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "agent_skills"
  ADD COLUMN IF NOT EXISTS "botId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'agent_skills_botId_fkey'
  ) THEN
    ALTER TABLE "agent_skills"
      ADD CONSTRAINT "agent_skills_botId_fkey"
      FOREIGN KEY ("botId") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "agent_skills_botId_idx" ON "agent_skills"("botId");

ALTER TABLE "memory_suggestions"
  ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'memory',
  ADD COLUMN IF NOT EXISTS "title" TEXT,
  ADD COLUMN IF NOT EXISTS "description" TEXT,
  ADD COLUMN IF NOT EXISTS "targetScope" TEXT NOT NULL DEFAULT 'bot';
