-- Suggestions and Help are replaced by one Feedback subforum under Community. Their threads move there, nothing is lost.
INSERT INTO "forum_category" ("slug", "position", "postRole", "kind") VALUES ('feedback', 9, 'member', 'discussion')
ON CONFLICT ("slug") DO NOTHING;

UPDATE "forum_thread" SET "categoryId" = (SELECT "id" FROM "forum_category" WHERE "slug" = 'feedback')
WHERE "categoryId" IN (SELECT "id" FROM "forum_category" WHERE "slug" IN ('suggestions', 'help'));

DELETE FROM "forum_category" WHERE "slug" IN ('suggestions', 'help');
