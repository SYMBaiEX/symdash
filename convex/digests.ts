import {
  mutation,
  internalQuery,
  internalMutation,
  internalAction,
} from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { requireViewer, getProfile } from "./lib/access";
import { sendEmail } from "./lib/email";

/**
 * Email notification digests. A daily cron (crons.ts) calls sendDigests, which
 * emails each opted-in user a summary of their unread notifications via Resend.
 * Degrades gracefully — without RESEND_API_KEY the action no-ops (the UI still
 * lets users set a frequency; it just won't deliver until a provider is wired).
 */

const DAY = 86_400_000;

export const setDigestFrequency = mutation({
  args: {
    frequency: v.union(
      v.literal("off"),
      v.literal("daily"),
      v.literal("weekly"),
    ),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const profile = await getProfile(ctx, userId);
    if (!profile) throw new Error("Profile not found — run bootstrap first");
    const prefs = (profile.preferences ?? {}) as Record<string, unknown>;
    await ctx.db.patch(profile._id, {
      preferences: { ...prefs, digestFrequency: args.frequency },
    });
  },
});

export const digestRecipients = internalQuery({
  args: {},
  handler: async (ctx) => {
    const profiles = await ctx.db.query("profiles").collect();
    const out: {
      userId: Id<"users">;
      email: string;
      frequency: "daily" | "weekly";
      lastDigestAt: number;
    }[] = [];
    for (const p of profiles) {
      const prefs = (p.preferences ?? {}) as {
        digestFrequency?: string;
        lastDigestAt?: number;
      };
      if (prefs.digestFrequency !== "daily" && prefs.digestFrequency !== "weekly")
        continue;
      const user = await ctx.db.get(p.userId);
      const email = (user as { email?: string } | null)?.email;
      if (!email) continue;
      out.push({
        userId: p.userId,
        email,
        frequency: prefs.digestFrequency,
        lastDigestAt: prefs.lastDigestAt ?? 0,
      });
    }
    return out;
  },
});

export const unreadFor = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .order("desc")
      .take(60);
    return rows
      .filter((r) => !r.read)
      .map((r) => ({ title: r.title, body: r.body ?? null, link: r.link ?? null }));
  },
});

export const stampDigest = internalMutation({
  args: { userId: v.id("users"), at: v.number() },
  handler: async (ctx, args) => {
    const profile = await getProfile(ctx, args.userId);
    if (!profile) return;
    const prefs = (profile.preferences ?? {}) as Record<string, unknown>;
    await ctx.db.patch(profile._id, {
      preferences: { ...prefs, lastDigestAt: args.at },
    });
  },
});

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderDigestEmail(
  items: { title: string; body: string | null }[],
): string {
  const rows = items
    .slice(0, 25)
    .map(
      (i) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #222;"><strong style="color:#eee;">${esc(i.title)}</strong>${i.body ? `<br/><span style="color:#999;font-size:13px;">${esc(i.body)}</span>` : ""}</td></tr>`,
    )
    .join("");
  return `<div style="font-family:system-ui,sans-serif;background:#0b0f17;color:#ddd;padding:24px;">
    <h2 style="color:#fff;margin:0 0 12px;">Your Space Case digest</h2>
    <p style="color:#999;margin:0 0 16px;">You have ${items.length} unread notification${items.length === 1 ? "" : "s"}.</p>
    <table style="width:100%;border-collapse:collapse;">${rows}</table>
  </div>`;
}

export const sendDigests = internalAction({
  args: {},
  handler: async (ctx): Promise<{ sent: number }> => {
    // Graceful: no provider → nothing to deliver (the UI still lets users opt in).
    if (!process.env.RESEND_API_KEY) return { sent: 0 };
    const nowMs = Date.now();
    const recipients = await ctx.runQuery(internal.digests.digestRecipients, {});
    let sent = 0;
    for (const r of recipients) {
      const interval = r.frequency === "daily" ? DAY : 7 * DAY;
      if (nowMs - r.lastDigestAt < interval - 60_000) continue;
      const unread = await ctx.runQuery(internal.digests.unreadFor, {
        userId: r.userId,
      });
      if (unread.length > 0) {
        await sendEmail({
          to: r.email,
          subject: `You have ${unread.length} unread notification${unread.length === 1 ? "" : "s"} on Space Case`,
          html: renderDigestEmail(unread),
        });
        sent += 1;
      }
      await ctx.runMutation(internal.digests.stampDigest, {
        userId: r.userId,
        at: nowMs,
      });
    }
    return { sent };
  },
});
