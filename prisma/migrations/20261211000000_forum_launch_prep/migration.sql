-- Early access: Patreon supporters and beta testers (Discord roles in DISCORD_EARLY_ACCESS_ROLES) may enter while the forum is locked.
ALTER TABLE "forum_user" ADD COLUMN "earlyAccess" BOOLEAN NOT NULL DEFAULT false;
-- Re-read every profile from Discord on its next request, so early access applies right away.
UPDATE "forum_user" SET "syncedAt" = to_timestamp(0);

-- Community servers: featured listings, bumping, and owner edits that wait for staff review.
ALTER TABLE "forum_server" ADD COLUMN "featured" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "forum_server" ADD COLUMN "bumpedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "forum_server" ADD COLUMN "pendingEdit" JSONB;
ALTER TABLE "forum_server" ADD COLUMN "editPendingAt" TIMESTAMP(3);
ALTER TABLE "forum_server" ADD COLUMN "editRejectReason" TEXT;
UPDATE "forum_server" SET "bumpedAt" = "createdAt";
DROP INDEX IF EXISTS "forum_server_status_createdAt_idx";
CREATE INDEX "forum_server_status_bumpedAt_idx" ON "forum_server"("status", "bumpedAt");

-- The Help tags went with the Help subforum.
UPDATE "forum_thread"
SET "tags" = array_remove(array_remove(array_remove(array_remove("tags", 'question'), 'crash'), 'performance'), 'compatibility')
WHERE "tags" && ARRAY['question', 'crash', 'performance', 'compatibility'];

-- forum_thread "status", "votes" and "solutionId" (old Suggestions and Help) are no longer used. They stay in the table
-- so the previous image still runs if a deploy is rolled back; drop them in a later migration.
