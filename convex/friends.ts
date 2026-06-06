import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id, DataModel } from "./_generated/dataModel";
import type { GenericQueryCtx } from "convex/server";
import { requireViewer, getViewerId, now } from "./lib/access";

/**
 * Friends + presence (Discord-style, workspace-global). A friendship is ONE row
 * keyed by the sorted user-id pair. Requests are `pending` (with
 * `requestedByUserId` = sender); accepting flips to `accepted`.
 *
 * Presence is lightweight: `profiles.lastActiveAt` is bumped by a client
 * heartbeat; queries return `lastActiveAt` and the CLIENT decides "online"
 * (recent) so we avoid time-based non-determinism in queries.
 */

type AnyQ = GenericQueryCtx<DataModel>;

/** Stable key for a user pair so a relationship/thread is unique. */
export function pairKey(a: Id<"users">, b: Id<"users">): string {
  return [String(a), String(b)].sort().join("__");
}

/** Resolve a user's display card (name, handle, avatar, presence). */
export async function userCard(ctx: AnyQ, userId: Id<"users">) {
  const user = (await ctx.db.get(userId)) as Doc<"users"> | null;
  const profile = await ctx.db
    .query("profiles")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const name =
    profile?.displayName?.trim() ||
    (user as { name?: string } | null)?.name ||
    (user as { email?: string } | null)?.email ||
    "User";
  return {
    userId,
    name,
    username: profile?.username ?? null,
    avatarUrl:
      profile?.avatarUrl ?? (user as { image?: string } | null)?.image ?? null,
    lastActiveAt: profile?.lastActiveAt ?? null,
  };
}

// ---------------------------------------------------------------------------
// Presence heartbeat + username
// ---------------------------------------------------------------------------

export const heartbeat = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getViewerId(ctx);
    if (!userId) return { ok: false };
    const profile = await ctx.db
      .query("profiles")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (profile) await ctx.db.patch(profile._id, { lastActiveAt: now() });
    return { ok: true };
  },
});

export const setUsername = mutation({
  args: { username: v.string() },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const handle = args.username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(handle)) {
      throw new Error(
        "Username must be 3–20 chars: lowercase letters, numbers, underscore.",
      );
    }
    const taken = await ctx.db
      .query("profiles")
      .withIndex("by_username", (q) => q.eq("username", handle))
      .unique();
    if (taken && taken.userId !== userId) throw new Error("That username is taken.");

    const profile = await ctx.db
      .query("profiles")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (profile) await ctx.db.patch(profile._id, { username: handle });
    return { ok: true, username: handle };
  },
});

// ---------------------------------------------------------------------------
// Friendship status helper
// ---------------------------------------------------------------------------

type FriendStatus = "none" | "friends" | "incoming" | "outgoing" | "blocked";

async function friendshipWith(
  ctx: AnyQ,
  viewer: Id<"users">,
  other: Id<"users">,
): Promise<{ row: Doc<"friendships"> | null; status: FriendStatus }> {
  const row = await ctx.db
    .query("friendships")
    .withIndex("by_pair", (q) => q.eq("pairKey", pairKey(viewer, other)))
    .unique();
  if (!row) return { row: null, status: "none" };
  if (row.status === "accepted") return { row, status: "friends" };
  if (row.status === "blocked") return { row, status: "blocked" };
  // pending
  return {
    row,
    status: row.requestedByUserId === viewer ? "outgoing" : "incoming",
  };
}

// ---------------------------------------------------------------------------
// searchUsers — find people to add by username / name / email. Excludes self.
// ---------------------------------------------------------------------------

export const searchUsers = query({
  args: { query: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return [];
    const q = args.query.trim().toLowerCase();
    if (q.length < 2) return [];

    const found = new Map<string, Id<"users">>();

    // Username prefix match.
    const byHandle = await ctx.db
      .query("profiles")
      .withIndex("by_username", (qi) =>
        qi.gte("username", q).lt("username", q + "￿"),
      )
      .take(20);
    for (const p of byHandle) found.set(String(p.userId), p.userId);

    // Email exact / display-name contains over a capped scan.
    if (found.size < 20) {
      const profiles = await ctx.db.query("profiles").take(400);
      for (const p of profiles) {
        if (found.size >= 20) break;
        const dn = (p.displayName ?? "").toLowerCase();
        if (dn.includes(q)) found.set(String(p.userId), p.userId);
      }
      const users = await ctx.db.query("users").take(400);
      for (const u of users) {
        if (found.size >= 20) break;
        const email = ((u as { email?: string }).email ?? "").toLowerCase();
        const name = ((u as { name?: string }).name ?? "").toLowerCase();
        if (email === q || email.includes(q) || name.includes(q)) {
          found.set(String(u._id), u._id);
        }
      }
    }

    found.delete(String(viewer));

    const out = await Promise.all(
      [...found.values()].slice(0, 20).map(async (uid) => {
        const card = await userCard(ctx, uid);
        const { status } = await friendshipWith(ctx, viewer, uid);
        return { ...card, friendStatus: status };
      }),
    );
    return out.sort((a, b) => a.name.localeCompare(b.name));
  },
});

// ---------------------------------------------------------------------------
// sendFriendRequest — by userId or username. Auto-accepts a reverse pending.
// ---------------------------------------------------------------------------

export const sendFriendRequest = mutation({
  args: {
    toUserId: v.optional(v.id("users")),
    username: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);

    let target = args.toUserId ?? null;
    if (!target && args.username) {
      const handle = args.username.trim().toLowerCase().replace(/^@/, "");
      const p = await ctx.db
        .query("profiles")
        .withIndex("by_username", (q) => q.eq("username", handle))
        .unique();
      if (!p) throw new Error("No one found with that username.");
      target = p.userId;
    }
    if (!target) throw new Error("Pick someone to add.");
    if (String(target) === String(viewer)) {
      throw new Error("You can't add yourself.");
    }

    const existing = await ctx.db
      .query("friendships")
      .withIndex("by_pair", (q) => q.eq("pairKey", pairKey(viewer, target!)))
      .unique();

    if (existing) {
      if (existing.status === "accepted") return { ok: true, status: "friends" };
      if (existing.status === "blocked") throw new Error("Unavailable.");
      // Pending: if THEY requested us, accept it; if WE requested, no-op.
      if (existing.requestedByUserId !== viewer) {
        await ctx.db.patch(existing._id, {
          status: "accepted",
          acceptedAt: now(),
        });
        return { ok: true, status: "friends" };
      }
      return { ok: true, status: "outgoing" };
    }

    const [a, b] = [viewer, target].sort((x, y) =>
      String(x) < String(y) ? -1 : 1,
    );
    await ctx.db.insert("friendships", {
      pairKey: pairKey(viewer, target),
      userAId: a,
      userBId: b,
      requestedByUserId: viewer,
      status: "pending",
      createdAt: now(),
    });
    return { ok: true, status: "outgoing" };
  },
});

// ---------------------------------------------------------------------------
// respondFriendRequest — accept or decline an INCOMING request.
// ---------------------------------------------------------------------------

export const respondFriendRequest = mutation({
  args: { fromUserId: v.id("users"), accept: v.boolean() },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const row = await ctx.db
      .query("friendships")
      .withIndex("by_pair", (q) =>
        q.eq("pairKey", pairKey(viewer, args.fromUserId)),
      )
      .unique();
    if (!row || row.status !== "pending") return { ok: true };
    // Only the recipient (not the requester) can respond.
    if (row.requestedByUserId === viewer) throw new Error("That's your own request.");
    if (args.accept) {
      await ctx.db.patch(row._id, { status: "accepted", acceptedAt: now() });
    } else {
      await ctx.db.delete(row._id);
    }
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// removeFriend — unfriend, or cancel an outgoing request. Either side.
// ---------------------------------------------------------------------------

export const removeFriend = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const row = await ctx.db
      .query("friendships")
      .withIndex("by_pair", (q) => q.eq("pairKey", pairKey(viewer, args.userId)))
      .unique();
    if (row) await ctx.db.delete(row._id);
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// listFriends — accepted friends + presence (client decides online).
// ---------------------------------------------------------------------------

export const listFriends = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return [];

    const asA = await ctx.db
      .query("friendships")
      .withIndex("by_userA", (q) => q.eq("userAId", viewer))
      .collect();
    const asB = await ctx.db
      .query("friendships")
      .withIndex("by_userB", (q) => q.eq("userBId", viewer))
      .collect();
    const rows = [...asA, ...asB].filter((r) => r.status === "accepted");

    const out = await Promise.all(
      rows.map(async (r) => {
        const other = String(r.userAId) === String(viewer) ? r.userBId : r.userAId;
        return userCard(ctx, other);
      }),
    );
    return out.sort((a, b) => a.name.localeCompare(b.name));
  },
});

// ---------------------------------------------------------------------------
// listFriendRequests — incoming + outgoing pending.
// ---------------------------------------------------------------------------

export const listFriendRequests = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewerId(ctx);
    if (!viewer) return { incoming: [], outgoing: [] };

    const asA = await ctx.db
      .query("friendships")
      .withIndex("by_userA", (q) => q.eq("userAId", viewer))
      .collect();
    const asB = await ctx.db
      .query("friendships")
      .withIndex("by_userB", (q) => q.eq("userBId", viewer))
      .collect();
    const pending = [...asA, ...asB].filter((r) => r.status === "pending");

    const incoming = [];
    const outgoing = [];
    for (const r of pending) {
      const other = String(r.userAId) === String(viewer) ? r.userBId : r.userAId;
      const card = await userCard(ctx, other);
      if (r.requestedByUserId === viewer) outgoing.push(card);
      else incoming.push(card);
    }
    return { incoming, outgoing };
  },
});
