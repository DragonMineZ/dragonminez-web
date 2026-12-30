import { test } from "node:test";
import assert from "node:assert/strict";
import { nameColorsOf, roleColors, type GuildInfo } from "../../src/lib/discord/moderation.ts";
import { displayNameSchema, LABELS, labelSchema } from "../../src/lib/forum/schemas.ts";
import { t } from "../../src/lib/forum/i18n/index.ts";

test("roleColors: none, plain, gradient, holographic", () => {
  assert.deepEqual(roleColors({ color: 0 }), []);
  assert.deepEqual(roleColors({ color: 0xc81261 }), ["#c81261"], "old roles without `colors`");
  assert.deepEqual(roleColors({ colors: { primary_color: 0xc81261, secondary_color: 0xff6a3d, tertiary_color: null } }), ["#c81261", "#ff6a3d"]);
  assert.deepEqual(
    roleColors({ colors: { primary_color: 11127295, secondary_color: 16759788, tertiary_color: 16761760 } }),
    ["#a9c9ff", "#ffbbec", "#ffc3a0"],
  );
  assert.deepEqual(roleColors({ colors: { primary_color: 0xff, secondary_color: null, tertiary_color: 0xff } }), ["#0000ff"], "no tertiary without secondary");
});

test("nameColorsOf: the highest role with a color wins, like Discord", () => {
  const role = (position: number, colors: string[]) => ({ name: "r", permissions: 0n, position, colors });
  const guild: GuildInfo = {
    ownerId: "1",
    roles: new Map([
      ["10", role(1, ["#111111"])],
      ["20", role(5, ["#222222", "#333333"])],
      ["30", role(9, [])],
    ]),
  };
  assert.deepEqual(nameColorsOf(["10", "20", "30"], guild), ["#222222", "#333333"]);
  assert.deepEqual(nameColorsOf(["30", "99"], guild), []);
});

test("display names follow Minecraft rules, blank resets", () => {
  for (const ok of ["Goku", "Vegeta_77", "abc", "ABCDEFGHIJKLMNOP", ""]) assert.equal(displayNameSchema.safeParse(ok).success, true, ok);
  for (const bad of ["ab", "has space", "too_long_name_here", "ñandú", "a-b", "Admin", "DRAGONMINEZ"]) {
    assert.equal(displayNameSchema.safeParse(bad).success, false, bad);
  }
});

test("labels: known only, labelled in every language", () => {
  assert.equal(labelSchema.safeParse("ai_generated").success, true);
  assert.equal(labelSchema.safeParse("pinned").success, false);
  for (const lang of ["en", "es", "pt"] as const) {
    for (const label of LABELS) assert.notEqual(t(lang, `label.${label}`), `label.${label}`);
    for (const key of ["format", "reserved", "taken", "rate"]) assert.notEqual(t(lang, `profile.name.err.${key}`), `profile.name.err.${key}`);
  }
});
