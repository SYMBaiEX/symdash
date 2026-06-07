import { internalMutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { now } from "./lib/access";
import { pairKey } from "./friends";

/**
 * Jenni — the internal system bot. She has a real `users` + `profiles` row (so
 * she shows up as a normal DM correspondent) but `profiles.isBot = true`.
 *
 * Her first job: post-call summaries. When a DM (1:1) or group call ends and
 * RealtimeKit delivers the AI summary (via the webhook → `recordCallSummary`),
 * we schedule `deliverCallSummary`, which DMs the summary to EACH human
 * participant from Jenni. Voice channels (room scope) never get summaries.
 */

const JENNI_USERNAME = "jenni";
const JENNI_DISPLAY_NAME = "Jenni";
// Stable bot avatar (rendered via a plain <img>, so no next/image domain config).
const JENNI_AVATAR =
  "https://api.dicebear.com/9.x/bottts/svg?seed=Jenni&backgroundColor=059669";

/**
 * Find-or-create Jenni's user + profile. Idempotent via the unique `username`.
 * Plain helper (not a registered fn) so other mutations can call it directly.
 */
export async function ensureJenni(ctx: MutationCtx): Promise<Id<"users">> {
  const existing = await ctx.db
    .query("profiles")
    .withIndex("by_username", (q) => q.eq("username", JENNI_USERNAME))
    .unique();
  if (existing) return existing.userId;

  const userId = await ctx.db.insert("users", {
    name: JENNI_DISPLAY_NAME,
    image: JENNI_AVATAR,
  });
  await ctx.db.insert("profiles", {
    userId,
    displayName: JENNI_DISPLAY_NAME,
    username: JENNI_USERNAME,
    avatarUrl: JENNI_AVATAR,
    isBot: true,
  });
  return userId;
}

/** Find-or-create the 1:1 DM thread between two users (no viewer gate). */
async function ensureThread(
  ctx: MutationCtx,
  a: Id<"users">,
  b: Id<"users">,
): Promise<Id<"directThreads">> {
  const key = pairKey(a, b);
  const existing = await ctx.db
    .query("directThreads")
    .withIndex("by_pair", (q) => q.eq("pairKey", key))
    .unique();
  if (existing) return existing._id;
  const [userAId, userBId] = [a, b].sort((x, y) =>
    String(x) < String(y) ? -1 : 1,
  );
  return await ctx.db.insert("directThreads", {
    pairKey: key,
    userAId,
    userBId,
    messageCount: 0,
    createdAt: now(),
  });
}

/** Insert a Jenni-authored message into a thread + bump thread metadata. */
async function postFromJenni(
  ctx: MutationCtx,
  threadId: Id<"directThreads">,
  jenniId: Id<"users">,
  content: string,
) {
  const ts = now();
  await ctx.db.insert("directMessages", {
    threadId,
    authorUserId: jenniId,
    content,
    createdAt: ts,
  });
  const thread = await ctx.db.get(threadId);
  await ctx.db.patch(threadId, {
    lastMessageAt: ts,
    lastMessagePreview: content.slice(0, 140),
    lastMessageByUserId: jenniId,
    messageCount: (thread?.messageCount ?? 0) + 1,
  });
}

/** Registered wrapper so other modules can seed Jenni on demand. */
export const ensureJenniUser = internalMutation({
  args: {},
  handler: async (ctx) => {
    const id = await ensureJenni(ctx);
    return { userId: id };
  },
});

/**
 * Deliver a finished call's AI summary as a DM from Jenni to each human
 * participant. Only meaningful for `dm` / `group` scopes (voice channels are
 * excluded upstream in `recordCallSummary`).
 */
export const deliverCallSummary = internalMutation({
  args: {
    scope: v.union(v.literal("dm"), v.literal("group")),
    scopeId: v.string(),
    title: v.string(),
    summary: v.string(),
  },
  handler: async (ctx, args) => {
    const summary = args.summary.trim();
    if (!summary) return { ok: false, delivered: 0 };

    // Resolve the human participants for this call target.
    const participants: Id<"users">[] = [];
    if (args.scope === "dm") {
      const id = ctx.db.normalizeId("directThreads", args.scopeId);
      if (!id) return { ok: false, delivered: 0 };
      const t = await ctx.db.get(id);
      if (!t) return { ok: false, delivered: 0 };
      participants.push(t.userAId, t.userBId);
    } else {
      const id = ctx.db.normalizeId("dmGroups", args.scopeId);
      if (!id) return { ok: false, delivered: 0 };
      const members = await ctx.db
        .query("dmGroupMembers")
        .withIndex("by_group", (q) => q.eq("groupId", id))
        .collect();
      for (const m of members) participants.push(m.userId);
    }

    const jenniId = await ensureJenni(ctx);
    const label = args.scope === "group" ? "your group call" : "your call";
    const content = `📝 **Summary of ${label}**\n\n${summary}`;

    let delivered = 0;
    const seen = new Set<string>();
    for (const userId of participants) {
      const key = String(userId);
      if (key === String(jenniId) || seen.has(key)) continue;
      seen.add(key);
      const threadId = await ensureThread(ctx, jenniId, userId);
      await postFromJenni(ctx, threadId, jenniId, content);
      delivered++;
    }
    return { ok: true, delivered };
  },
});
