// Writing a server listing: the listing row, its thread's title and its opening post (the description) change together.
import type { z } from "zod";
import { Prisma } from "../../generated/client/client";
import { prisma } from "../prisma";
import { serverSchema } from "./schemas.ts";

export type ServerFields = z.output<typeof serverSchema>;

/** An owner's change waiting for staff, read back from its JSON column and checked again; null when there is none. */
export function readPendingEdit(value: unknown): ServerFields | null {
  const parsed = serverSchema.safeParse(value ?? undefined);
  return parsed.success ? parsed.data : null;
}

/** Stores an owner's change to an approved listing until staff approve or reject it. */
export const queueServerEdit = (serverId: number, d: ServerFields) =>
  prisma.server.update({
    where: { id: serverId },
    data: { pendingEdit: { ...d } as Prisma.InputJsonObject, editPendingAt: new Date(), editRejectReason: null },
  });

/** First-wins claim of a pending change (approve or reject): true only for the one call that cleared it. */
export async function claimServerEdit(server: { id: number; editPendingAt: Date | null }, extra: { editRejectReason?: string } = {}) {
  if (!server.editPendingAt) return false;
  const claimed = await prisma.server.updateMany({
    where: { id: server.id, editPendingAt: server.editPendingAt },
    data: { pendingEdit: Prisma.DbNull, editPendingAt: null, ...extra },
  });
  return claimed.count === 1;
}

/** Writes the listing fields to the server, its thread and its opening post. `bump` moves it to the top of the lists. */
export async function writeServerListing(
  server: { id: number; threadId: number },
  d: ServerFields,
  extra: { status?: string; rejectReason?: null; editRejectReason?: null } = {},
  bump = false,
) {
  const now = new Date();
  const opening = await prisma.post.findFirst({ where: { threadId: server.threadId }, orderBy: { id: "asc" }, select: { id: true } });
  await prisma.$transaction([
    prisma.server.update({
      where: { id: server.id },
      data: {
        name: d.name,
        address: d.address,
        language: d.language,
        languageOther: d.languageOther ?? null,
        description: d.description,
        discordInvite: d.discordInvite ?? null,
        ...extra,
        ...(bump && { bumpedAt: now }),
      },
    }),
    prisma.thread.update({ where: { id: server.threadId }, data: { title: d.name, ...(bump && { lastPostAt: now }) } }),
    ...(opening ? [prisma.post.update({ where: { id: opening.id }, data: { body: d.description, editedAt: now } })] : []),
  ]);
}
