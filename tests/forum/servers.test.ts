import { test } from "node:test";
import assert from "node:assert/strict";
import { serverSchema, rejectSchema } from "../../src/lib/forum/schemas.ts";

const base = { name: "Capsule SMP", address: "play.example.com", language: "en", description: "A friendly survival server with quests." };
const ok = (over: Record<string, unknown>) => serverSchema.safeParse({ ...base, ...over }).success;

test("good server passes, empty invite becomes undefined", () => {
  const r = serverSchema.parse({ ...base, discordInvite: "" });
  assert.equal(r.discordInvite, undefined);
  assert.ok(ok({}));
});

test("addresses: domain, domain:port and IPv4 pass", () => {
  for (const a of ["play.example.com", "mc.example.com:25565", "192.168.0.1:25570", "8.8.8.8", "A-b.example.org"]) assert.ok(ok({ address: a }), a);
});

test("addresses: scheme, path, spaces, odd ports and junk fail", () => {
  for (const a of ["http://x", "http://example.com", "a b", "host/path", "javascript:alert(1)", "ex.com:99999", "ex.com:", "-bad.com", "bad-.com", "a..b", "ex.com:80:80", "ab", "localhost", "server ip address", "256.1.1.1", "1.2.3", "1.2.3.4.5", "example.c0m"]) {
    assert.ok(!ok({ address: a }), a);
  }
});

test("discord invites: only https discord.gg and discord.com/invite", () => {
  for (const i of ["https://discord.gg/abc123", "https://discord.com/invite/dragon-mine_z"]) assert.ok(ok({ discordInvite: i }), i);
  for (const i of ["http://discord.gg/abc", "https://example.com/abc", "javascript:alert(1)", "https://discord.gg/", "https://discord.gg.evil.com/abc", "https://discord.com/other/abc", "discord.gg/abc", "https://discord.gg/abc def"]) {
    assert.ok(!ok({ discordInvite: i }), i);
  }
});

test("length limits and language", () => {
  assert.ok(!ok({ name: "ab" }));
  assert.ok(!ok({ name: "x".repeat(61) }));
  assert.ok(!ok({ description: "too short" }));
  assert.ok(!ok({ description: "x".repeat(5001) }));
  assert.ok(!ok({ language: "fr" }));
});

test("language other needs a language name, and only keeps it for other", () => {
  assert.ok(!ok({ language: "other" }));
  assert.ok(!ok({ language: "other", languageOther: "1" }));
  assert.equal(serverSchema.parse({ ...base, language: "other", languageOther: "Français" }).languageOther, "Français");
  assert.equal(serverSchema.parse({ ...base, language: "en", languageOther: "Français" }).languageOther, undefined);
});

test("reject reason is 5-300", () => {
  assert.ok(rejectSchema.safeParse({ reason: "Not a DMZ server" }).success);
  assert.ok(!rejectSchema.safeParse({ reason: "no" }).success);
  assert.ok(!rejectSchema.safeParse({ reason: "x".repeat(301) }).success);
});

test("announcement schema: blank images are dropped, only https links pass", async () => {
  const { announcementSchema } = await import("../../src/lib/forum/schemas.ts");
  const base = { title: "Hello world", body: "text" };
  const ok = announcementSchema.parse({ ...base, subtitle: " ", cover: "https://x.test/a.png", image: "" });
  assert.deepEqual([ok.subtitle, ok.cover, ok.image], [undefined, "https://x.test/a.png", undefined]);
  assert.equal(announcementSchema.safeParse({ ...base, cover: "http://x.test/a.png" }).success, false);
  assert.equal(announcementSchema.safeParse({ ...base, image: "javascript:alert(1)" }).success, false);
});

test("role schema", async () => {
  const { roleSchema } = await import("../../src/lib/forum/schemas.ts");
  assert.equal(roleSchema.safeParse({ name: "Builder", color: "#22c55e" }).success, true);
  assert.equal(roleSchema.safeParse({ name: "Builder", color: "red; background:url(x)" }).success, false);
  assert.equal(roleSchema.safeParse({ name: "B", color: "#22c55e" }).success, false);
});

test("a listing change survives its JSON round trip (pendingEdit is parsed again on approve)", () => {
  for (const input of [{ ...base, discordInvite: "https://discord.gg/abc" }, { ...base, language: "other", languageOther: "Français" }, base]) {
    const stored = JSON.parse(JSON.stringify(serverSchema.parse(input)));
    assert.deepEqual(serverSchema.parse(stored), serverSchema.parse(input));
  }
  assert.equal(serverSchema.safeParse({ ...base, address: "http://evil" }).success, false, "a tampered change is refused");
});

test("who can start threads", async () => {
  const { canStartThread } = await import("../../src/lib/forum/guard.ts");
  const member = { role: "member" }, mod = { role: "mod" }, admin = { role: "admin" };
  assert.deepEqual([member, mod, admin].map((u) => canStartThread({ postRole: "admin" }, u)), [false, false, true]);
  assert.deepEqual([member, mod, admin].map((u) => canStartThread({ postRole: "staff" }, u)), [false, true, true]);
  assert.deepEqual([member, mod, admin].map((u) => canStartThread({ postRole: "member" }, u)), [true, true, true]);
});
