-- Thread tags and solutions, plus the General, Help and Showcase subforums. Additive only.
ALTER TABLE "forum_thread" ADD COLUMN "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "forum_thread" ADD COLUMN "solutionId" INTEGER;

INSERT INTO "forum_category" ("slug", "position", "postRole", "kind") VALUES
  ('general', 5, 'member', 'discussion'),
  ('help', 6, 'member', 'help'),
  ('showcase', 7, 'member', 'discussion')
ON CONFLICT ("slug") DO NOTHING;
