// Newest public videos of the DragonMineZ channel, read on the server from YouTube's public feed (no API key) and cached.
import { TtlCache } from "./api/cache.ts";

const FEED = "https://www.youtube.com/feeds/videos.xml?channel_id=UCgkhghWALroJYZvR7wKRs8w";
const MINUTE = 60_000;

export interface Video { id: string; title: string; published: number }

const cache = new TtlCache<Video[]>(1);
let last: Video[] = []; // shown while YouTube fails

const entities: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

/** The feed also lists scheduled premieres, always with 0 views, so those are skipped. Shorts are skipped too. */
export function parseVideos(xml: string, max = 6): Video[] {
  return (xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [])
    .filter((entry) => Number(entry.match(/<media:statistics views="(\d+)"/)?.[1] ?? 0) > 0 && !/<link [^>]*\/shorts\//.test(entry))
    .map((entry) => ({
      id: entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1] ?? "",
      title: (entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "").replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => entities[e]),
      published: Date.parse(entry.match(/<published>(.*?)<\/published>/)?.[1] ?? "") || 0,
    }))
    .filter((video) => video.id)
    .sort((a, b) => b.published - a.published)
    .slice(0, max);
}

export async function getVideos(): Promise<Video[]> {
  const cached = cache.get("videos");
  if (cached) return cached;
  try {
    const res = await fetch(FEED, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error(`YouTube ${res.status}`);
    const videos = parseVideos(await res.text());
    if (videos.length) last = videos;
    cache.set("videos", last, 15 * MINUTE);
  } catch (error) {
    console.error("[youtube] feed fetch failed", error);
    cache.set("videos", last, 2 * MINUTE); // don't slow the homepage down while YouTube fails
  }
  return last;
}
