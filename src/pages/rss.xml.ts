import type { APIRoute } from "astro";
import { prisma } from "@/lib/prisma.ts";
import { buildFeed } from "@/lib/feed.ts";
import { forumLocked } from "@/lib/forum/access.ts";

export const prerender = false;

const FEED_SIZE = 20;

export const GET: APIRoute = async ({ site }) => {
  const origin = (site ?? new URL("https://dragonminez.com/")).href;
  try {
    // process.env, not import.meta.env: Astro fixes the latter at build time. Locked forum: a valid empty feed, never a 404.
    const items = forumLocked(process.env.FORUM_PUBLIC)
      ? []
      : await prisma.thread.findMany({
          where: { archived: false, category: { slug: "announcements" } },
          orderBy: { createdAt: "desc" },
          take: FEED_SIZE,
          select: { id: true, title: true, subtitle: true, createdAt: true },
        });
    return new Response(buildFeed(items, origin), {
      headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=300" },
    });
  } catch (error) {
    console.error("rss.xml failed", error);
    return new Response("Feed unavailable", { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
};
