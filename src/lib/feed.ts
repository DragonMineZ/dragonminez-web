// RSS 2.0 feed of the news (forum announcements). Pure, so tests can import it. Titles and subtitles only, never a thread body.

export type FeedItem = { id: number; title: string; subtitle: string | null; createdAt: Date };

// Characters XML 1.0 forbids: control characters other than tab, LF and CR.
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };

export const escapeXml = (text: string): string => text.replace(INVALID_XML, "").replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** `site` is Astro's configured site, which ends with a slash. */
export function buildFeed(items: FeedItem[], site: string, now = new Date()): string {
  const base = site.replace(/\/+$/, "");
  const entries = items.map((item) => {
    const link = escapeXml(`${base}/forum/t/${item.id}`);
    return [
      "    <item>",
      `      <title>${escapeXml(item.title)}</title>`,
      `      <link>${link}</link>`,
      `      <guid isPermaLink="true">${link}</guid>`,
      `      <pubDate>${item.createdAt.toUTCString()}</pubDate>`,
      `      <description>${escapeXml(item.subtitle || item.title)}</description>`,
      "    </item>",
    ].join("\n");
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    "    <title>DragonMineZ News</title>",
    `    <link>${escapeXml(base)}/</link>`,
    "    <description>News and announcements from the DragonMineZ team.</description>",
    "    <language>en</language>",
    `    <atom:link rel="self" type="application/rss+xml" href="${escapeXml(base)}/rss.xml"/>`,
    `    <lastBuildDate>${now.toUTCString()}</lastBuildDate>`,
    ...entries,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}
