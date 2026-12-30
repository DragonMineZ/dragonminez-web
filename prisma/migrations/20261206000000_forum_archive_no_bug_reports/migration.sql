-- Bug reports moved to the Notion tracker form. Drop the category only while it is empty, so no thread is lost.
DELETE FROM "forum_category" c
WHERE c."slug" = 'bug-reports'
  AND NOT EXISTS (SELECT 1 FROM "forum_thread" t WHERE t."categoryId" = c."id");

-- Archived threads (announcements and guides, which take no replies) drop out of the lists but keep their link.
ALTER TABLE "forum_thread" ADD COLUMN "archived" BOOLEAN NOT NULL DEFAULT false;

-- Addons subforum: community addons, datapacks and resource packs.
INSERT INTO "forum_category" ("slug", "position", "postRole", "kind") VALUES ('addons', 8, 'member', 'discussion')
ON CONFLICT ("slug") DO NOTHING;
