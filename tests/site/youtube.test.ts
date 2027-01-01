import { test } from "node:test";
import assert from "node:assert/strict";
import { parseVideos } from "../../src/lib/youtube.ts";

const id = (n: number) => `video${String(n).padStart(6, "0")}`;
const entry = (n: number, { views = 10, path = "watch?v=", title = `Video ${n}`, day = 28 - n } = {}) => `<entry>
  <yt:videoId>${id(n)}</yt:videoId><title>${title}</title>
  <link rel="alternate" href="https://www.youtube.com/${path}${id(n)}"/>
  <published>2026-12-${String(day).padStart(2, "0")}T17:00:00+00:00</published>
  <media:group><media:community><media:statistics views="${views}"/></media:community></media:group>
</entry>`;
const ids = (...entries: string[]) => parseVideos(`<feed><title>DragonMineZ</title>${entries.join("")}</feed>`).map((v) => v.id);

test("the six newest videos, newest first", () => {
  assert.deepEqual(ids(...[3, 1, 2, 8, 7, 6, 5, 4].map((n) => entry(n))), [1, 2, 3, 4, 5, 6].map(id));
});

test("scheduled premieres and shorts are skipped", () => {
  assert.deepEqual(ids(entry(1, { views: 0 }), entry(2, { path: "shorts/" }), entry(3)), [id(3)]);
});

test("the publish date is kept", () => {
  assert.equal(parseVideos(entry(1))[0].published, Date.UTC(2026, 11, 27, 17));
});

test("titles are decoded once, and a broken feed gives no videos", () => {
  assert.equal(parseVideos(entry(1, { title: "NeoForge &amp; Fabric &amp;lt;3" }))[0].title, "NeoForge & Fabric &lt;3");
  assert.deepEqual(parseVideos("<html>error</html>"), []);
});
