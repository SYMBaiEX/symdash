import type { Id } from "../_generated/dataModel";

/**
 * Shared, ctx-light helpers for the message-interaction layer (reactions,
 * attachments) used identically by user DMs, group DMs, and channel messages.
 */

export type ReactionBucket = { emoji: string; userIds: Id<"users">[] };

export type ReactionView = { emoji: string; count: number; mine: boolean };

export type StoredAttachment = {
  storageId: Id<"_storage">;
  name: string;
  mime: string;
  size: number;
  width?: number;
  height?: number;
};

export type AttachmentView = {
  url: string | null;
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
};

const sameUser = (a: Id<"users">, b: Id<"users">) => String(a) === String(b);

/** Collapse stored reaction buckets into render-ready chips for `viewer`. */
export function reactionView(
  reactions: ReactionBucket[] | undefined,
  viewer: Id<"users"> | null,
): ReactionView[] {
  return (reactions ?? [])
    .filter((r) => r.userIds.length > 0)
    .map((r) => ({
      emoji: r.emoji,
      count: r.userIds.length,
      mine: viewer != null && r.userIds.some((u) => sameUser(u, viewer)),
    }));
}

/** Toggle `viewer` in `emoji`'s bucket, returning the new (pruned) array. */
export function toggleReaction(
  reactions: ReactionBucket[] | undefined,
  emoji: string,
  viewer: Id<"users">,
): ReactionBucket[] {
  const arr: ReactionBucket[] = (reactions ?? []).map((r) => ({
    emoji: r.emoji,
    userIds: [...r.userIds],
  }));
  const bucket = arr.find((r) => r.emoji === emoji);
  if (!bucket) {
    arr.push({ emoji, userIds: [viewer] });
    return arr;
  }
  bucket.userIds = bucket.userIds.some((u) => sameUser(u, viewer))
    ? bucket.userIds.filter((u) => !sameUser(u, viewer))
    : [...bucket.userIds, viewer];
  return arr.filter((r) => r.userIds.length > 0);
}

/** Resolve stored attachments to temporary download URLs for rendering. */
export async function resolveAttachments(
  ctx: { storage: { getUrl: (id: Id<"_storage">) => Promise<string | null> } },
  attachments: StoredAttachment[] | undefined,
): Promise<AttachmentView[]> {
  if (!attachments?.length) return [];
  return await Promise.all(
    attachments.map(async (a) => ({
      url: await ctx.storage.getUrl(a.storageId),
      name: a.name,
      mime: a.mime,
      size: a.size,
      width: a.width ?? null,
      height: a.height ?? null,
    })),
  );
}

/** A short, reply-quote-friendly preview of a message's text. */
export function previewText(
  content: string,
  attachmentCount: number,
  deleted: boolean,
): string {
  if (deleted) return "Message deleted";
  const trimmed = content.trim();
  if (trimmed) return trimmed.length > 120 ? `${trimmed.slice(0, 120)}…` : trimmed;
  if (attachmentCount > 0) {
    return attachmentCount === 1 ? "Attachment" : `${attachmentCount} attachments`;
  }
  return "";
}
