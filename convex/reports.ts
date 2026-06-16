import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import {
  tryCompany,
  requireViewer,
  getViewerId,
  hasCompanyPermission,
  getProfile,
  getUserEmail,
  logEvent,
  now,
} from "./lib/access";
import { rateLimit } from "./lib/rateLimit";

/**
 * User/message reports. Anyone in a server can file one (rate-limited);
 * moderators with `view_audit_log` review + resolve them in Server Settings →
 * Reports.
 */

// ---------------------------------------------------------------------------
// reportMessage — flag a specific channel message.
// ---------------------------------------------------------------------------

export const reportMessage = mutation({
  args: { messageId: v.id("roomMessages"), reason: v.string() },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const msg = await ctx.db.get(args.messageId);
    if (!msg) throw new Error("Message not found");
    const access = await tryCompany(ctx, msg.companyId);
    if (!access) throw new Error("No access to this server");
    await rateLimit(ctx, `report:${userId}`, { windowMs: 60_000, max: 10 });

    await ctx.db.insert("reports", {
      companyId: msg.companyId,
      reporterUserId: userId,
      targetUserId: msg.authorUserId ?? undefined,
      messageId: args.messageId,
      roomId: msg.roomId,
      reason: args.reason.trim().slice(0, 500) || "No reason given",
      status: "open",
      createdAt: now(),
    });
    await logEvent(ctx, {
      companyId: msg.companyId,
      userId,
      type: "report",
      name: "report.created",
      data: { messageId: args.messageId, targetUserId: msg.authorUserId ?? null },
      severity: "warn",
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// reportUser — flag a member directly.
// ---------------------------------------------------------------------------

export const reportUser = mutation({
  args: {
    companyId: v.id("companies"),
    userId: v.id("users"),
    reason: v.string(),
  },
  handler: async (ctx, { companyId, userId: targetUserId, reason }) => {
    const userId = await requireViewer(ctx);
    const access = await tryCompany(ctx, companyId);
    if (!access) throw new Error("No access to this server");
    await rateLimit(ctx, `report:${userId}`, { windowMs: 60_000, max: 10 });

    await ctx.db.insert("reports", {
      companyId,
      reporterUserId: userId,
      targetUserId,
      reason: reason.trim().slice(0, 500) || "No reason given",
      status: "open",
      createdAt: now(),
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// listReports — open reports for moderators (view_audit_log). Hydrated.
// ---------------------------------------------------------------------------

export const listReports = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => {
    const userId = await getViewerId(ctx);
    if (!userId) return [];
    if (!(await hasCompanyPermission(ctx, companyId, "view_audit_log"))) return [];

    const reports = await ctx.db
      .query("reports")
      .withIndex("by_company_status", (q) =>
        q.eq("companyId", companyId).eq("status", "open"),
      )
      .order("desc")
      .take(100);

    const nameFor = async (uid: typeof userId | undefined) => {
      if (!uid) return null;
      const profile = await getProfile(ctx, uid);
      const email = await getUserEmail(ctx, uid);
      return (
        profile?.displayName?.trim() ||
        profile?.username?.trim() ||
        email?.split("@")[0] ||
        "Member"
      );
    };

    return await Promise.all(
      reports.map(async (r) => {
        const msg = r.messageId ? await ctx.db.get(r.messageId) : null;
        return {
          id: r._id,
          reporterName: await nameFor(r.reporterUserId),
          targetName: await nameFor(r.targetUserId),
          targetUserId: r.targetUserId ?? null,
          reason: r.reason,
          messageContent: msg?.content ?? null,
          createdAt: r.createdAt,
        };
      }),
    );
  },
});

// ---------------------------------------------------------------------------
// resolveReport — dismiss a report (moderators).
// ---------------------------------------------------------------------------

export const resolveReport = mutation({
  args: { reportId: v.id("reports") },
  handler: async (ctx, { reportId }) => {
    const report = await ctx.db.get(reportId);
    if (!report) return { ok: true };
    const userId = await requireViewer(ctx);
    if (!(await hasCompanyPermission(ctx, report.companyId, "view_audit_log"))) {
      throw new Error("Not allowed");
    }
    await ctx.db.patch(reportId, { status: "resolved" });
    await logEvent(ctx, {
      companyId: report.companyId,
      userId,
      type: "report",
      name: "report.resolved",
      data: { reportId },
      severity: "info",
    });
    return { ok: true };
  },
});
