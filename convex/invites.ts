import { query, mutation, action, internalMutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  requireCompany,
  requireCompanyRole,
  requireCompanyPermission,
  hasCompanyPermission,
  isCompanyBanned,
  requireViewer,
  getViewerId,
  isCompanyMember,
  getUserEmail,
  getProfile,
  logEvent,
  now,
} from "./lib/access";
import { rateLimit } from "./lib/rateLimit";
import { sendEmail, renderInviteEmail } from "./lib/email";
import { pairKey } from "./friends";

/** Loose RFC-ish email check — good enough to reject obvious typos client+server. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------------------------------------------------------------------------
// Discord-style server invites for HUMAN friends.
//
// A `companyInvites` row is a shareable link (origin + "/invite/" + code) that
// grants the redeemer scoped access to ONE company by inserting a
// `companyMembers` row — no workspace membership required. Codes are minted
// from crypto.randomUUID() (never the JS pseudo-random API) sliced to a short
// url-safe token. The preview query is PUBLIC + resilient so anyone holding the
// link can see the server name + inviter before deciding to join; it leaks no
// sensitive data. Accept/list/revoke/member management require company access.
// ---------------------------------------------------------------------------

/** Roles an invite link may grant (humans only). */
const INVITE_ROLE = v.union(v.literal("member"), v.literal("guest"));

/** companyMembers roles (a superset, includes owner/admin used elsewhere). */
type MemberRole = Doc<"companyMembers">["role"];

/**
 * Mint a short, url-safe, collision-checked invite code. Uses
 * crypto.randomUUID() (allowed in Convex mutations) — NOT Math.random. We strip
 * the dashes and take the leading 8 chars, retrying on the (astronomically
 * rare) by_code collision so a live link can never be shadowed.
 */
async function mintCode(ctx: MutationCtx): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
    const existing = await ctx.db
      .query("companyInvites")
      .withIndex("by_code", (q) => q.eq("code", code))
      .first();
    if (!existing) return code;
  }
  // Fallback: a longer slice is effectively guaranteed unique.
  return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
}

/** Resolve a user's best display name (auth name -> profile -> email -> null). */
async function displayNameFor(
  ctx: Parameters<typeof getUserEmail>[0],
  userId: Id<"users">,
): Promise<string | null> {
  const user = await (ctx as { db: { get: (id: Id<"users">) => Promise<unknown> } }).db.get(
    userId,
  );
  const authName = (user as { name?: string } | null)?.name;
  if (authName && authName.trim()) return authName.trim();
  const profile = await getProfile(ctx, userId);
  if (profile?.displayName && profile.displayName.trim()) {
    return profile.displayName.trim();
  }
  const email = await getUserEmail(ctx, userId);
  if (email) return email.split("@")[0];
  return null;
}

/** Whether an invite is currently spent (revoked / expired / at maxUses). */
function inviteStatus(invite: Doc<"companyInvites">): {
  expired: boolean;
  revoked: boolean;
  full: boolean;
  usable: boolean;
} {
  const expired = invite.expiresAt != null && invite.expiresAt <= now();
  const revoked = invite.revokedAt != null;
  const full = invite.maxUses != null && invite.uses >= invite.maxUses;
  return { expired, revoked, full, usable: !expired && !revoked && !full };
}

// ---------------------------------------------------------------------------
// createInvite — mint a shareable link for a company the viewer can access.
// ---------------------------------------------------------------------------

export const createInvite = mutation({
  args: {
    companyId: v.id("companies"),
    role: v.optional(INVITE_ROLE),
    maxUses: v.optional(v.number()),
    expiresInHours: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { userId, company } = await requireCompanyRole(ctx, args.companyId, "admin");
    await rateLimit(ctx, `invite:${userId}:${args.companyId}`, { windowMs: 3_600_000, max: 20 });

    const maxUses =
      args.maxUses != null && args.maxUses > 0
        ? Math.floor(args.maxUses)
        : undefined;
    const expiresAt =
      args.expiresInHours != null && args.expiresInHours > 0
        ? now() + Math.floor(args.expiresInHours) * 60 * 60 * 1000
        : undefined;

    const code = await mintCode(ctx);

    await ctx.db.insert("companyInvites", {
      code,
      companyId: company._id,
      workspaceId: company.workspaceId,
      role: args.role ?? "member",
      createdByUserId: userId,
      maxUses,
      uses: 0,
      expiresAt,
      createdAt: now(),
    });

    return { code };
  },
});

// ---------------------------------------------------------------------------
// inviteFriends — invite existing friends straight into the server. Each friend
// gets a personal single-use invite link delivered AS A DM from the inviter
// (plus a bell + web-push ping), so it reads exactly like Discord's "you have an
// invite to X from Y". Non-friends and current members are silently skipped.
// ---------------------------------------------------------------------------

export const inviteFriends = mutation({
  args: {
    companyId: v.id("companies"),
    friendUserIds: v.array(v.id("users")),
    role: v.optional(INVITE_ROLE),
    expiresInHours: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { userId: inviterId, company } = await requireCompanyRole(
      ctx,
      args.companyId,
      "admin",
    );
    const inviterName = (await displayNameFor(ctx, inviterId)) ?? "A friend";
    const base = (process.env.SITE_URL || "").replace(/\/$/, "");

    const expiresAt =
      args.expiresInHours != null && args.expiresInHours > 0
        ? now() + Math.floor(args.expiresInHours) * 60 * 60 * 1000
        : undefined;

    // Dedupe + drop self.
    const targets = [...new Set(args.friendUserIds)].filter(
      (id) => String(id) !== String(inviterId),
    );

    let invited = 0;
    const skipped: Id<"users">[] = [];
    for (const friendId of targets) {
      // Must be an accepted friend.
      const fr = await ctx.db
        .query("friendships")
        .withIndex("by_pair", (q) =>
          q.eq("pairKey", pairKey(inviterId, friendId)),
        )
        .unique();
      if (fr?.status !== "accepted") {
        skipped.push(friendId);
        continue;
      }

      // Already in the server? Nothing to invite.
      const already = await ctx.db
        .query("companyMembers")
        .withIndex("by_company_user", (q) =>
          q.eq("companyId", company._id).eq("userId", friendId),
        )
        .unique();
      if (already) {
        skipped.push(friendId);
        continue;
      }

      // Mint a personal single-use link for this friend.
      const code = await mintCode(ctx);
      await ctx.db.insert("companyInvites", {
        code,
        companyId: company._id,
        workspaceId: company.workspaceId,
        role: args.role ?? "member",
        createdByUserId: inviterId,
        maxUses: 1,
        uses: 0,
        expiresAt,
        createdAt: now(),
      });
      const url = base ? `${base}/invite/${code}` : `/invite/${code}`;

      // Find or open the 1:1 DM thread, then post the invite AS the inviter.
      const key = pairKey(inviterId, friendId);
      let thread = await ctx.db
        .query("directThreads")
        .withIndex("by_pair", (q) => q.eq("pairKey", key))
        .unique();
      if (!thread) {
        const [a, b] = [inviterId, friendId].sort((x, y) =>
          String(x) < String(y) ? -1 : 1,
        );
        const threadId = await ctx.db.insert("directThreads", {
          pairKey: key,
          userAId: a,
          userBId: b,
          messageCount: 0,
          createdAt: now(),
        });
        thread = await ctx.db.get(threadId);
      }
      if (!thread) continue;

      const content = `🎟️ You have an invite to **${company.name}** — [accept the invite →](${url})`;
      const ts = now();
      await ctx.db.insert("directMessages", {
        threadId: thread._id,
        authorUserId: inviterId,
        content,
        createdAt: ts,
      });
      await ctx.db.patch(thread._id, {
        lastMessageAt: ts,
        lastMessagePreview: `Invite to ${company.name}`,
        lastMessageByUserId: inviterId,
        messageCount: thread.messageCount + 1,
      });

      // Bell + web-push ping for the recipient.
      await ctx.scheduler.runAfter(0, internal.notifications.create, {
        userId: friendId,
        type: "dm",
        title: inviterName,
        body: `Invited you to join ${company.name}`,
        level: "info" as const,
        link: `/dms?thread=${thread._id}`,
      });
      invited++;
    }

    return { invited, skipped: skipped.length };
  },
});

// ---------------------------------------------------------------------------
// Invite-by-email: an action sends a join link to a recipient via Resend.
//
// Actions can't touch the db, so the action delegates the (auth-checked) invite
// creation to an internal mutation, then sends the email. Auth propagates from
// the calling client into `ctx.runMutation`, so requireCompany still gates it.
// The flow is resilient: a missing RESEND_API_KEY (or a Resend error) returns a
// non-fatal result — the invite + its link still exist to copy/share.
// ---------------------------------------------------------------------------

/** Internal: auth-check, mint a code, store an email-tagged invite row. */
export const createEmailInvite = internalMutation({
  args: {
    companyId: v.id("companies"),
    email: v.string(),
    role: v.optional(INVITE_ROLE),
    expiresInHours: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { userId, company } = await requireCompanyRole(
      ctx,
      args.companyId,
      "admin",
    );

    const email = args.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) throw new Error("INVALID_EMAIL");

    const expiresAt =
      args.expiresInHours != null && args.expiresInHours > 0
        ? now() + Math.floor(args.expiresInHours) * 60 * 60 * 1000
        : undefined;

    const code = await mintCode(ctx);
    const inviteId = await ctx.db.insert("companyInvites", {
      code,
      companyId: company._id,
      workspaceId: company.workspaceId,
      role: args.role ?? "member",
      createdByUserId: userId,
      uses: 0,
      expiresAt,
      createdAt: now(),
      email,
    });

    return {
      inviteId,
      code,
      email,
      role: (args.role ?? "member") as "member" | "guest",
      companyName: company.name,
      inviterName: await displayNameFor(ctx, userId),
    };
  },
});

/** Internal: stamp the invite as sent (drives the "sent" badge in the dialog). */
export const markInviteSent = internalMutation({
  args: { inviteId: v.id("companyInvites") },
  handler: async (ctx, { inviteId }) => {
    const invite = await ctx.db.get(inviteId);
    if (invite) await ctx.db.patch(inviteId, { lastSentAt: now() });
    return { ok: true };
  },
});

/** Public action: create + email an invite link to `email`. */
export const sendInviteEmail = action({
  args: {
    companyId: v.id("companies"),
    email: v.string(),
    role: v.optional(INVITE_ROLE),
    expiresInHours: v.optional(v.number()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    ok: boolean;
    sent: boolean;
    skipped: boolean;
    code: string;
    url: string;
    email: string;
    reason?: string;
  }> => {
    const email = args.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) throw new Error("INVALID_EMAIL");

    // Auth-checked invite creation (requireCompany runs inside the mutation).
    const prep = await ctx.runMutation(internal.invites.createEmailInvite, {
      companyId: args.companyId,
      email,
      role: args.role,
      expiresInHours: args.expiresInHours,
    });

    const base = (process.env.SITE_URL || "").replace(/\/$/, "");
    const url = `${base}/invite/${prep.code}`;

    const { subject, html, text } = renderInviteEmail({
      companyName: prep.companyName,
      inviterName: prep.inviterName,
      role: prep.role,
      url,
    });

    const result = await sendEmail({ to: email, subject, html, text });

    if (result.sent) {
      await ctx.runMutation(internal.invites.markInviteSent, {
        inviteId: prep.inviteId,
      });
    }

    return {
      ok: result.sent,
      sent: result.sent,
      skipped: result.sent === false && result.skipped === true,
      code: prep.code,
      url,
      email,
      reason: result.sent ? undefined : result.reason,
    };
  },
});

// ---------------------------------------------------------------------------
// getInviteByCode — PUBLIC, resilient preview. No company auth: anyone holding
// the link can preview it. Never throws; leaks no sensitive data.
// ---------------------------------------------------------------------------

export const getInviteByCode = query({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const notFound = {
      valid: false as const,
      companyName: null as string | null,
      inviterName: null as string | null,
      role: null as "member" | "guest" | null,
      expired: false,
      full: false,
    };

    const invite = await ctx.db
      .query("companyInvites")
      .withIndex("by_code", (q) => q.eq("code", code))
      .first();
    if (!invite) return notFound;

    const { expired, revoked, full, usable } = inviteStatus(invite);
    // A revoked link is treated as not-found so we don't even reveal the server.
    if (revoked) return notFound;

    const company = await ctx.db.get(invite.companyId);
    if (!company) return notFound;

    const inviterName = await displayNameFor(ctx, invite.createdByUserId);

    return {
      valid: usable,
      companyName: company.name,
      inviterName,
      role: invite.role,
      expired,
      full,
    };
  },
});

// ---------------------------------------------------------------------------
// acceptInvite — redeem a link: requires auth, validates, inserts membership.
// ---------------------------------------------------------------------------

export const acceptInvite = mutation({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const userId = await requireViewer(ctx);

    const invite = await ctx.db
      .query("companyInvites")
      .withIndex("by_code", (q) => q.eq("code", code))
      .first();
    if (!invite) {
      // Fall back to a vanity slug → join the server directly as a member.
      const vanity = code.trim().toLowerCase();
      const byVanity = await ctx.db
        .query("companies")
        .withIndex("by_vanity", (q) => q.eq("vanityCode", vanity))
        .first();
      if (!byVanity) throw new Error("INVITE_NOT_FOUND");
      if (await isCompanyBanned(ctx, byVanity._id, userId)) {
        throw new Error("BANNED_FROM_SERVER");
      }
      const has = await ctx.db
        .query("companyMembers")
        .withIndex("by_company_user", (q) =>
          q.eq("companyId", byVanity._id).eq("userId", userId),
        )
        .unique();
      if (!has) {
        if (byVanity.membershipLocked) throw new Error("SERVER_LOCKED");
        await ctx.db.insert("companyMembers", {
          companyId: byVanity._id,
          workspaceId: byVanity.workspaceId,
          userId,
          role: "member",
          createdAt: now(),
        });
      }
      return { companyId: byVanity._id };
    }

    const { expired, revoked, full } = inviteStatus(invite);
    if (revoked) throw new Error("INVITE_REVOKED");
    if (expired) throw new Error("INVITE_EXPIRED");
    if (full) throw new Error("INVITE_FULL");

    const company = await ctx.db.get(invite.companyId);
    if (!company) throw new Error("INVITE_NOT_FOUND");

    // Server-scoped ban blocks re-joining via any invite link.
    if (await isCompanyBanned(ctx, invite.companyId, userId)) {
      throw new Error("BANNED_FROM_SERVER");
    }

    // Idempotent: if already a member, just route them in (don't burn a use).
    const existing = await ctx.db
      .query("companyMembers")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", invite.companyId).eq("userId", userId),
      )
      .unique();

    if (!existing) {
      if (company.membershipLocked) throw new Error("SERVER_LOCKED");
      await ctx.db.insert("companyMembers", {
        companyId: invite.companyId,
        workspaceId: invite.workspaceId,
        userId,
        role: invite.role,
        invitedByUserId: invite.createdByUserId,
        createdAt: now(),
      });
      await ctx.db.patch(invite._id, { uses: invite.uses + 1 });
    }

    return { companyId: invite.companyId };
  },
});

// ---------------------------------------------------------------------------
// listInvites — pending links for a company (company access required).
// ---------------------------------------------------------------------------

export const listInvites = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => {
    // Resilient: a stale/inaccessible id yields an empty list, not a crash.
    const userId = await getViewerId(ctx);
    if (!userId) return [];
    const company = await ctx.db.get(companyId);
    if (!company) return [];

    let access = false;
    try {
      await requireCompany(ctx, companyId);
      access = true;
    } catch {
      access = false;
    }
    if (!access) return [];

    const invites = await ctx.db
      .query("companyInvites")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .collect();

    const rows = await Promise.all(
      invites
        .filter((i) => i.revokedAt == null)
        .map(async (i) => {
          const { expired, full } = inviteStatus(i);
          return {
            id: i._id,
            code: i.code,
            role: i.role,
            uses: i.uses,
            maxUses: i.maxUses ?? null,
            expiresAt: i.expiresAt ?? null,
            createdAt: i.createdAt,
            createdByName: await displayNameFor(ctx, i.createdByUserId),
            email: i.email ?? null,
            lastSentAt: i.lastSentAt ?? null,
            expired,
            full,
          };
        }),
    );

    return rows.sort((a, b) => b.createdAt - a.createdAt);
  },
});

// ---------------------------------------------------------------------------
// revokeInvite — kill a link (company access required).
// ---------------------------------------------------------------------------

export const revokeInvite = mutation({
  args: { inviteId: v.id("companyInvites") },
  handler: async (ctx, { inviteId }) => {
    const invite = await ctx.db.get(inviteId);
    if (!invite) throw new Error("INVITE_NOT_FOUND");
    // Authorize against the invite's company.
    await requireCompanyRole(ctx, invite.companyId, "admin");
    if (invite.revokedAt == null) {
      await ctx.db.patch(inviteId, { revokedAt: now() });
    }
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// listMembers — human members of a company (company access required).
// ---------------------------------------------------------------------------

export const listMembers = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [];
    const company = await ctx.db.get(companyId);
    if (!company) return [];

    let access = false;
    try {
      await requireCompany(ctx, companyId);
      access = true;
    } catch {
      access = false;
    }
    if (!access) return [];

    const members = await ctx.db
      .query("companyMembers")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .collect();

    // Active timeouts, keyed by user (one query for the whole list).
    const timeouts = await ctx.db
      .query("companyTimeouts")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .collect();
    const timeoutByUser = new Map(
      timeouts.map((t) => [String(t.userId), t.until]),
    );

    const rows = await Promise.all(
      members.map(async (m) => ({
        userId: m.userId,
        name: await displayNameFor(ctx, m.userId),
        email: await getUserEmail(ctx, m.userId),
        role: m.role as MemberRole,
        invitedByName: m.invitedByUserId
          ? await displayNameFor(ctx, m.invitedByUserId)
          : null,
        joinedAt: m.createdAt,
        isViewer: m.userId === userId,
        isOwner: company.createdBy === m.userId,
        timeoutUntil: timeoutByUser.get(String(m.userId)) ?? null,
      })),
    );

    // Owner-ish roles first, then alphabetical by name/email.
    const rank: Record<string, number> = { owner: 0, admin: 1, member: 2, guest: 3 };
    return rows.sort(
      (a, b) =>
        (rank[a.role] ?? 9) - (rank[b.role] ?? 9) ||
        (a.name ?? a.email ?? "").localeCompare(b.name ?? b.email ?? ""),
    );
  },
});

// ---------------------------------------------------------------------------
// removeMember — eject a human member (owner/admin only).
// ---------------------------------------------------------------------------

export const removeMember = mutation({
  args: { companyId: v.id("companies"), userId: v.id("users") },
  handler: async (ctx, { companyId, userId: targetUserId }) => {
    const { userId, company } = await requireCompanyPermission(
      ctx,
      companyId,
      "kick_members",
    );
    // The company owner (workspace creator) cannot be removed via this path.
    if (company.createdBy === targetUserId) {
      throw new Error("CANNOT_REMOVE_OWNER");
    }
    const row = await ctx.db
      .query("companyMembers")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", companyId).eq("userId", targetUserId),
      )
      .unique();
    if (row) {
      await ctx.db.delete(row._id);
      await logEvent(ctx, {
        companyId,
        userId,
        type: "member",
        name: "member.removed",
        data: { targetUserId, previousRole: row.role },
        severity: "warn",
      });
    }
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// updateMemberRole — change a human member's company role (owner/admin only).
// Patches companyMembers.role. The company owner's role can't be downgraded
// here, and a workspace-member-only viewer (no companyMembers row) is created
// lazily so their role can be set.
// ---------------------------------------------------------------------------

export const updateMemberRole = mutation({
  args: {
    companyId: v.id("companies"),
    userId: v.id("users"),
    role: v.union(
      v.literal("owner"),
      v.literal("admin"),
      v.literal("member"),
      v.literal("guest"),
    ),
  },
  handler: async (ctx, { companyId, userId: targetUserId, role }) => {
    const { userId, company } = await requireCompanyRole(ctx, companyId, "admin");

    // The company owner (workspace creator) always stays owner — don't demote.
    if (company.createdBy === targetUserId && role !== "owner") {
      throw new Error("CANNOT_DEMOTE_OWNER");
    }

    const row = await ctx.db
      .query("companyMembers")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", companyId).eq("userId", targetUserId),
      )
      .unique();

    if (row) {
      await ctx.db.patch(row._id, { role });
    } else {
      // Verify the target is actually a member of this company before
      // materializing a row. Without this check, any admin could silently
      // grant membership to an arbitrary userId.
      const isMember =
        (await isCompanyMember(ctx, companyId, targetUserId)) ||
        (await ctx.db
          .query("workspaceMembers")
          .withIndex("by_workspace_user", (q) =>
            q.eq("workspaceId", company.workspaceId).eq("userId", targetUserId),
          )
          .unique()) !== null;
      if (!isMember) throw new Error("TARGET_NOT_A_MEMBER");
      // No explicit row yet (e.g. a workspace member) — create one so their
      // company role is materialized.
      await ctx.db.insert("companyMembers", {
        companyId,
        workspaceId: company.workspaceId,
        userId: targetUserId,
        role,
        createdAt: now(),
      });
    }
    await logEvent(ctx, {
      companyId,
      userId,
      type: "member",
      name: "member.role_updated",
      data: { targetUserId, role, previousRole: row?.role ?? null },
      severity: "info",
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// banMember — remove + block re-join (Discord-style ban). Requires the
// `ban_members` permission (owner/admin tier or a role granting it). Also
// deletes the companyMembers row so the ban takes effect immediately.
// ---------------------------------------------------------------------------

export const banMember = mutation({
  args: {
    companyId: v.id("companies"),
    userId: v.id("users"),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, { companyId, userId: targetUserId, reason }) => {
    const { userId, company } = await requireCompanyPermission(
      ctx,
      companyId,
      "ban_members",
    );
    if (company.createdBy === targetUserId) throw new Error("CANNOT_BAN_OWNER");
    if (targetUserId === userId) throw new Error("CANNOT_BAN_SELF");

    // Eject the membership row (if any) so the ban is immediate.
    const member = await ctx.db
      .query("companyMembers")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", companyId).eq("userId", targetUserId),
      )
      .unique();
    if (member) await ctx.db.delete(member._id);

    const cleanReason = reason?.trim() || undefined;
    const existing = await ctx.db
      .query("companyBans")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", companyId).eq("userId", targetUserId),
      )
      .unique();
    if (!existing) {
      await ctx.db.insert("companyBans", {
        companyId,
        userId: targetUserId,
        bannedByUserId: userId,
        reason: cleanReason,
        bannedAt: now(),
      });
    } else if (reason !== undefined) {
      await ctx.db.patch(existing._id, { reason: cleanReason });
    }

    await logEvent(ctx, {
      companyId,
      userId,
      type: "member",
      name: "member.banned",
      data: { targetUserId, reason: cleanReason ?? null },
      severity: "warn",
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// unbanMember — lift a server-scoped ban. Requires `ban_members`.
// ---------------------------------------------------------------------------

export const unbanMember = mutation({
  args: { companyId: v.id("companies"), userId: v.id("users") },
  handler: async (ctx, { companyId, userId: targetUserId }) => {
    const { userId } = await requireCompanyPermission(
      ctx,
      companyId,
      "ban_members",
    );
    const existing = await ctx.db
      .query("companyBans")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", companyId).eq("userId", targetUserId),
      )
      .unique();
    if (existing) {
      await ctx.db.delete(existing._id);
      await logEvent(ctx, {
        companyId,
        userId,
        type: "member",
        name: "member.unbanned",
        data: { targetUserId },
        severity: "info",
      });
    }
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// timeoutMember / clearTimeout — temporary mute (Discord timeout). Requires the
// `moderate_members` permission. `durationMs` 0 clears it.
// ---------------------------------------------------------------------------

export const timeoutMember = mutation({
  args: {
    companyId: v.id("companies"),
    userId: v.id("users"),
    durationMs: v.number(),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, { companyId, userId: targetUserId, durationMs, reason }) => {
    const { userId, company } = await requireCompanyPermission(
      ctx,
      companyId,
      "moderate_members",
    );
    if (company.createdBy === targetUserId) throw new Error("CANNOT_TIMEOUT_OWNER");
    if (targetUserId === userId) throw new Error("CANNOT_TIMEOUT_SELF");

    const existing = await ctx.db
      .query("companyTimeouts")
      .withIndex("by_company_user", (q) =>
        q.eq("companyId", companyId).eq("userId", targetUserId),
      )
      .unique();

    if (durationMs <= 0) {
      if (existing) await ctx.db.delete(existing._id);
      await logEvent(ctx, {
        companyId,
        userId,
        type: "member",
        name: "member.timeout_cleared",
        data: { targetUserId },
        severity: "info",
      });
      return { ok: true };
    }

    const until = now() + Math.min(durationMs, 28 * 86_400_000); // cap 28d
    if (existing) {
      await ctx.db.patch(existing._id, { until, byUserId: userId, reason: reason?.trim() || undefined });
    } else {
      await ctx.db.insert("companyTimeouts", {
        companyId,
        userId: targetUserId,
        until,
        byUserId: userId,
        reason: reason?.trim() || undefined,
        createdAt: now(),
      });
    }
    await logEvent(ctx, {
      companyId,
      userId,
      type: "member",
      name: "member.timed_out",
      data: { targetUserId, until },
      severity: "warn",
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// listBans — hydrated ban list for the server-settings Bans tab. Visible only
// to members who can ban; resilient (empty list otherwise).
// ---------------------------------------------------------------------------

export const listBans = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [];
    if (!(await hasCompanyPermission(ctx, companyId, "ban_members"))) return [];

    const bans = await ctx.db
      .query("companyBans")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .collect();

    const rows = await Promise.all(
      bans.map(async (b) => ({
        userId: b.userId,
        name: await displayNameFor(ctx, b.userId),
        email: await getUserEmail(ctx, b.userId),
        reason: b.reason ?? null,
        bannedAt: b.bannedAt,
        bannedByName: await displayNameFor(ctx, b.bannedByUserId),
      })),
    );
    return rows.sort((a, b) => b.bannedAt - a.bannedAt);
  },
});
