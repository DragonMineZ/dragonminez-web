-- Display names (Minecraft rules) and Discord role colors on names (staff and early access).
ALTER TABLE "forum_user" ADD COLUMN "displayName" TEXT;
ALTER TABLE "forum_user" ADD COLUMN "nameColors" TEXT[] DEFAULT ARRAY[]::TEXT[];
CREATE UNIQUE INDEX "forum_user_displayName_key" ON "forum_user"("displayName");
-- Re-read every profile from Discord on its next request, so the colors show up right away.
UPDATE "forum_user" SET "syncedAt" = to_timestamp(0);

-- Staff-only thread labels (AI generated).
ALTER TABLE "forum_thread" ADD COLUMN "labels" TEXT[] DEFAULT ARRAY[]::TEXT[];
