import { test } from "node:test";
import assert from "node:assert/strict";
import { threadSchema, TAGS } from "../../src/lib/forum/schemas.ts";
import { t } from "../../src/lib/forum/i18n/index.ts";

const base = { title: "Best race for PvP?", body: "text" };

test("thread tags: known only, at most 3, no duplicates, optional", () => {
  assert.deepEqual(threadSchema.parse(base).tags, []);
  assert.deepEqual(threadSchema.parse({ ...base, tags: ["races", "races", "art"] }).tags, ["races", "art"]);
  assert.equal(threadSchema.safeParse({ ...base, tags: ["nope"] }).success, false);
  assert.equal(threadSchema.safeParse({ ...base, tags: ["crash"] }).success, false, "the old Help tags are gone");
  assert.equal(threadSchema.safeParse({ ...base, tags: ["multiplayer", "art", "races", "skills"] }).success, false);
});

test("every tag has a label in every language", () => {
  for (const lang of ["en", "es", "pt"] as const) for (const tag of TAGS) assert.notEqual(t(lang, `tag.${tag}`), `tag.${tag}`);
});
