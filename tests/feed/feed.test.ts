import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFeed, escapeXml } from "../../src/lib/feed.ts";

const SITE = "https://dragonminez.com/";
const NOW = new Date("2026-12-13T10:00:00Z");
const item = (id: number, title: string, subtitle: string | null = null, createdAt = new Date("2026-12-01T08:05:09Z")) => ({ id, title, subtitle, createdAt });

test("escapes all five XML characters", () => {
  assert.equal(escapeXml(`a & b < c > d " e ' f`), "a &amp; b &lt; c &gt; d &quot; e &apos; f");
});

test("escapes title and description in the feed", () => {
  const xml = buildFeed([item(1, `<b>"Hi" & 'bye'</b>`, `x < y & "z"`)], SITE, NOW);
  assert.ok(xml.includes("<title>&lt;b&gt;&quot;Hi&quot; &amp; &apos;bye&apos;&lt;/b&gt;</title>"));
  assert.ok(xml.includes("<description>x &lt; y &amp; &quot;z&quot;</description>"));
  assert.ok(!xml.includes("<b>"));
});

test("escapes attributes built from the site url", () => {
  const xml = buildFeed([], 'https://x.test/"a&b/', NOW);
  assert.ok(xml.includes('href="https://x.test/&quot;a&amp;b/rss.xml"'));
});

test("strips characters XML 1.0 forbids but keeps tab, LF and CR", () => {
  assert.equal(escapeXml("a\u0000b\u0008c\u000Bd\u000Ce\u001Ff\tg\nh\ri"), "abcdef\tg\nh\ri");
});

test("an empty feed is a valid channel with no item", () => {
  const xml = buildFeed([], SITE, NOW);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">'));
  assert.ok(xml.includes("<title>DragonMineZ News</title>"));
  assert.ok(xml.includes("<language>en</language>"));
  assert.ok(xml.includes('<atom:link rel="self" type="application/rss+xml" href="https://dragonminez.com/rss.xml"/>'));
  assert.ok(xml.includes("<lastBuildDate>Sun, 13 Dec 2026 10:00:00 GMT</lastBuildDate>"));
  assert.ok(!xml.includes("<item>"));
  assert.ok(xml.trimEnd().endsWith("</channel>\n</rss>"));
});

test("items keep their order", () => {
  const xml = buildFeed([item(3, "third"), item(2, "second"), item(1, "first")], SITE, NOW);
  assert.ok(xml.indexOf("third") < xml.indexOf("second") && xml.indexOf("second") < xml.indexOf("first"));
  assert.equal(xml.match(/<item>/g)?.length, 3);
});

test("pubDate is RFC 822 in UTC", () => {
  const xml = buildFeed([item(1, "t")], SITE, NOW);
  assert.ok(xml.includes("<pubDate>Tue, 01 Dec 2026 08:05:09 GMT</pubDate>"));
});

test("description is the subtitle, or the title without one", () => {
  const xml = buildFeed([item(1, "Title A", "Sub A"), item(2, "Title B", null), item(3, "Title C", "")], SITE, NOW);
  assert.ok(xml.includes("<description>Sub A</description>"));
  assert.ok(xml.includes("<description>Title B</description>"));
  assert.ok(xml.includes("<description>Title C</description>"));
});

test("link and guid use the site url without double slashes", () => {
  const xml = buildFeed([item(42, "t")], SITE, NOW);
  assert.ok(xml.includes("<link>https://dragonminez.com/forum/t/42</link>"));
  assert.ok(xml.includes('<guid isPermaLink="true">https://dragonminez.com/forum/t/42</guid>'));
  assert.ok(xml.includes("<link>https://dragonminez.com/</link>"));
  assert.ok(!xml.replaceAll("https://", "").replaceAll("http://", "").includes("//"));
});
