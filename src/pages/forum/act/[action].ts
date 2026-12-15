// POST handlers for posts and thread controls. Every form carries `back` (the page it came from).
import type { APIRoute } from "astro";
import { allowsReplies, canRemoveThread, canSeeThread, isStaff, rateLimit, requireUser } from "@/lib/forum/guard.ts";
import { notify } from "@/lib/forum/notify.ts";
import { prisma } from "@/lib/prisma.ts";
import { displayNameSchema, labelSchema, replySchema, reportSchema } from "@/lib/forum/schemas.ts";
import { postPage } from "@/lib/forum/links.ts";
import { safeNext } from "@/lib/forum/redirect.ts";

const EDIT_WINDOW_MS = 30 * 60 * 1000;

const go = (to: string) => new Response(null, { status: 303, headers: { Location: to } });
const forbidden = () => new Response("Forbidden", { status: 403 });

/** `back` with its query replaced by `params`, and an anchor. */
function backTo(back: string, params: Record<string, string | number>, hash = "") {
  const url = new URL(back, "http://x");
  url.search = "";
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  return url.pathname + url.search + hash;
}

export const POST: APIRoute = async (context) => {
  const user = requireUser(context);
  if (user instanceof Response) return user;
  const form = await context.request.formData();
  const str = (name: string) => String(form.get(name) ?? "");
  const id = (name: string) => (/^\d{1,9}$/.test(str(name)) ? Number(str(name)) : 0);
  const back = safeNext(str("back"));
  const staff = isStaff(user);
  const page = new URL(back, "http://x").searchParams.get("page");
  const to = (params: Record<string, string | number> = {}, hash = "") => go(backTo(back, { ...(page ? { page } : {}), ...params }, hash));
  const action = context.params.action;

  // Display name: Minecraft rules, unique (any case) among shown names. Blank = back to the Discord name on the next sync.
  if (action === "name") {
    const profile = `/forum/u/${user.id}`;
    const parsed = displayNameSchema.safeParse(str("displayName"));
    if (!parsed.success) return go(`${profile}?err=${parsed.error.issues[0].message === "reserved" ? "reserved" : "format"}`);
    if (!rateLimit(`name:${user.id}`, 3, 60 * 60_000)) return go(`${profile}?err=rate`);
    const name = parsed.data;
    if (!name) {
      await prisma.forumUser.update({ where: { id: user.id }, data: { displayName: null, syncedAt: new Date(0) } });
      return go(`${profile}?saved`);
    }
    const taken = await prisma.forumUser.findFirst({
      where: { id: { not: user.id }, OR: [{ username: { equals: name, mode: "insensitive" } }, { displayName: { equals: name, mode: "insensitive" } }] },
      select: { id: true },
    });
    if (taken) return go(`${profile}?err=taken`);
    const saved = await prisma.forumUser
      .update({ where: { id: user.id }, data: { displayName: name, username: name } })
      .then(() => true, () => false); // unique displayName: lost a race for the same name
    return go(`${profile}?${saved ? "saved" : "err=taken"}`);
  }

  // Staff labels (AI generated...): moderators and admins toggle them on a thread.
  if (action === "label") {
    if (!staff) return forbidden();
    const label = labelSchema.safeParse(str("label"));
    const thread = await prisma.thread.findUnique({ where: { id: id("threadId") }, select: { id: true, labels: true } });
    if (!thread || !label.success) return new Response("Not found", { status: 404 });
    const on = str("value") === "1";
    const labels = on ? [...new Set([...thread.labels, label.data])] : thread.labels.filter((l) => l !== label.data);
    await prisma.thread.update({ where: { id: thread.id }, data: { labels } });
    return to();
  }

  // Staff actions on a thread.
  if (action === "pin" || action === "lock" || action === "archive" || action === "delete-thread") {
    if (!staff) return forbidden();
    const thread = await prisma.thread.findUnique({ where: { id: id("threadId") }, include: { category: true } });
    if (!thread) return new Response("Not found", { status: 404 });
    if ((action === "delete-thread" || action === "archive") && !canRemoveThread(thread.category, user)) return forbidden();
    if (action === "delete-thread") {
      await prisma.thread.delete({ where: { id: thread.id } });
      return go(thread.category.kind === "servers" ? "/forum/servers" : `/forum/c/${thread.category.slug}`);
    }
    const on = str("value") === "1";
    await prisma.thread.update({ where: { id: thread.id }, data: { [action === "pin" ? "pinned" : action === "lock" ? "locked" : "archived"]: on } });
    return to();
  }

  if (action === "reply") {
    const thread = await prisma.thread.findUnique({ where: { id: id("threadId") }, include: { server: true, category: true } });
    if (!thread || !canSeeThread(thread, user)) return new Response("Not found", { status: 404 });
    if (!allowsReplies(thread.category)) return forbidden();
    if (thread.locked && !staff) return to({ err: "locked" }, "#reply");
    const parsed = replySchema.safeParse({ body: str("body") });
    if (!parsed.success) return to({ err: "body" }, "#reply");
    if (!rateLimit(`reply:${user.id}`, 1, 10_000)) return to({ err: "rate" }, "#reply");
    const [post, count] = await prisma.$transaction(async (tx) => {
      const created = await tx.post.create({ data: { threadId: thread.id, authorId: user.id, body: parsed.data.body } });
      await tx.thread.update({ where: { id: thread.id }, data: { replyCount: { increment: 1 }, lastPostAt: created.createdAt } });
      return [created, await tx.post.count({ where: { threadId: thread.id } })] as const;
    });
    await notify({ userId: thread.authorId, actorId: user.id, type: "reply", threadId: thread.id, postId: post.id });
    return go(backTo(back, { page: postPage(count, !!thread.server) }, `#post-${post.id}`));
  }

  // The rest act on one post.
  const post = await prisma.post.findUnique({ where: { id: id("postId") }, include: { thread: { include: { server: true, category: true } } } });
  if (!post || !canSeeThread(post.thread, user)) return new Response("Not found", { status: 404 });
  const anchor = `#post-${post.id}`;
  const keepPage = (params: Record<string, string> = {}) => to(params, anchor);

  if (action === "edit") {
    if (post.authorId !== user.id || post.deletedAt || Date.now() - post.createdAt.getTime() > EDIT_WINDOW_MS) {
      return keepPage({ err: "edit" });
    }
    const parsed = replySchema.safeParse({ body: str("body") });
    if (!parsed.success) return keepPage({ err: "body", edit: String(post.id) });
    await prisma.post.update({ where: { id: post.id }, data: { body: parsed.data.body, editedAt: new Date() } });
    return keepPage();
  }

  if (action === "like") {
    const json = context.request.headers.get("accept")?.includes("application/json");
    if (post.authorId === user.id || post.deletedAt) return json ? Response.json({ err: "like" }, { status: 403 }) : keepPage({ err: "like" });
    if (!rateLimit(`like:${user.id}`, 30, 60_000)) return json ? Response.json({ err: "rate" }, { status: 429 }) : keepPage({ err: "rate" });
    const removed = await prisma.forumLike.deleteMany({ where: { userId: user.id, postId: post.id } });
    if (removed.count === 0) {
      await prisma.forumLike.create({ data: { userId: user.id, postId: post.id } }).catch(() => {});
      const earlier = await prisma.notification.findFirst({
        where: { userId: post.authorId, actorId: user.id, type: "like", postId: post.id },
        select: { id: true },
      });
      if (!earlier) await notify({ userId: post.authorId, actorId: user.id, type: "like", threadId: post.threadId, postId: post.id });
    }
    if (!json) return keepPage();
    const [liked, count] = await Promise.all([
      prisma.forumLike.count({ where: { userId: user.id, postId: post.id } }),
      prisma.forumLike.count({ where: { postId: post.id } }),
    ]);
    return Response.json({ liked: liked > 0, count });
  }

  if (action === "report") {
    if (post.authorId === user.id || post.deletedAt) return keepPage({ err: "report" });
    const parsed = reportSchema.safeParse({ reason: str("reason") });
    if (!parsed.success) return keepPage({ err: "reason" });
    if (!rateLimit(`report:${user.id}`, 5, 10 * 60_000)) return keepPage({ err: "rate" });
    const made = await prisma.report
      .create({ data: { reporterId: user.id, postId: post.id, reason: parsed.data.reason } })
      .then(() => true, () => false); // unique (reporter, post): a second report is a no-op
    return keepPage({ msg: made ? "reported" : "already" });
  }

  if (action === "delete-post") {
    if (!staff) return forbidden();
    const first = await prisma.post.findFirst({ where: { threadId: post.threadId }, orderBy: { id: "asc" }, select: { id: true } });
    if (first?.id === post.id) return keepPage({ err: "first" });
    await prisma.post.update({ where: { id: post.id }, data: { deletedAt: post.deletedAt ?? new Date() } });
    return keepPage();
  }

  return new Response("Not found", { status: 404 });
};
