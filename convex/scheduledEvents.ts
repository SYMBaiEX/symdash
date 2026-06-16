import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  tryCompany,
  requireViewer,
  requireCompanyPermission,
  logEvent,
  now,
} from "./lib/access";

/**
 * Scheduled server events (Discord-style). Anyone in the server can view + RSVP;
 * creating/editing/canceling requires the `manage_events` permission (owner/admin
 * tier or a role granting it). Events are either hosted in a voice/stage channel
 * (channelId) or external (location).
 */

const RSVP_STATUS = v.union(
  v.literal("going"),
  v.literal("interested"),
  v.literal("declined"),
);

// ---------------------------------------------------------------------------
// listEvents — upcoming + active events for a server, with RSVP counts + the
// viewer's own RSVP. Resilient (empty when no access).
// ---------------------------------------------------------------------------

export const listEvents = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const access = await tryCompany(ctx, args.companyId);
    if (!access) return [];
    const viewerId = access.userId;

    const events = await ctx.db
      .query("scheduledEvents")
      .withIndex("by_company_start", (q) => q.eq("companyId", args.companyId))
      .collect();

    const visible = events
      .filter((e) => e.status === "scheduled" || e.status === "active")
      .sort((a, b) => a.startsAt - b.startsAt);

    return await Promise.all(
      visible.map(async (e) => {
        const rsvps = await ctx.db
          .query("eventRsvps")
          .withIndex("by_event", (q) => q.eq("eventId", e._id))
          .collect();
        const going = rsvps.filter((r) => r.status === "going").length;
        const interested = rsvps.filter((r) => r.status === "interested").length;
        const mine =
          rsvps.find((r) => String(r.userId) === String(viewerId))?.status ??
          null;
        const channel = e.channelId ? await ctx.db.get(e.channelId) : null;
        return {
          id: e._id,
          name: e.name,
          description: e.description ?? null,
          channelId: e.channelId ?? null,
          channelName: channel?.name ?? null,
          location: e.location ?? null,
          startsAt: e.startsAt,
          endsAt: e.endsAt ?? null,
          status: e.status,
          coverImageUrl: e.coverImageUrl ?? null,
          going,
          interested,
          myRsvp: mine,
        };
      }),
    );
  },
});

// ---------------------------------------------------------------------------
// createEvent — requires `manage_events`.
// ---------------------------------------------------------------------------

export const createEvent = mutation({
  args: {
    companyId: v.id("companies"),
    name: v.string(),
    description: v.optional(v.string()),
    channelId: v.optional(v.id("chatRooms")),
    location: v.optional(v.string()),
    startsAt: v.number(),
    endsAt: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<{ eventId: Id<"scheduledEvents"> }> => {
    const { userId } = await requireCompanyPermission(
      ctx,
      args.companyId,
      "manage_events",
    );
    const name = args.name.trim();
    if (!name) throw new Error("Event needs a name");

    // A channel-hosted event must reference a channel in THIS server.
    if (args.channelId) {
      const room = await ctx.db.get(args.channelId);
      if (!room || String(room.companyId) !== String(args.companyId)) {
        throw new Error("Channel not in this server");
      }
    }

    const eventId = await ctx.db.insert("scheduledEvents", {
      companyId: args.companyId,
      name: name.slice(0, 120),
      description: args.description?.trim().slice(0, 1000) || undefined,
      channelId: args.channelId,
      location: args.channelId
        ? undefined
        : args.location?.trim().slice(0, 200) || undefined,
      startsAt: args.startsAt,
      endsAt: args.endsAt,
      createdByUserId: userId,
      status: "scheduled",
      createdAt: now(),
    });
    await logEvent(ctx, {
      companyId: args.companyId,
      userId,
      type: "event",
      name: "event.created",
      data: { eventId, name },
      severity: "info",
    });
    return { eventId };
  },
});

// ---------------------------------------------------------------------------
// updateEvent / cancelEvent — requires `manage_events`.
// ---------------------------------------------------------------------------

export const updateEvent = mutation({
  args: {
    eventId: v.id("scheduledEvents"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    channelId: v.optional(v.id("chatRooms")),
    location: v.optional(v.string()),
    startsAt: v.optional(v.number()),
    endsAt: v.optional(v.number()),
    status: v.optional(
      v.union(
        v.literal("scheduled"),
        v.literal("active"),
        v.literal("completed"),
        v.literal("canceled"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (!event) throw new Error("Event not found");
    await requireCompanyPermission(ctx, event.companyId, "manage_events");

    const patch: Record<string, unknown> = {};
    if (args.name !== undefined) patch.name = args.name.trim().slice(0, 120);
    if (args.description !== undefined)
      patch.description = args.description.trim().slice(0, 1000) || undefined;
    if (args.channelId !== undefined) patch.channelId = args.channelId;
    if (args.location !== undefined)
      patch.location = args.location.trim().slice(0, 200) || undefined;
    if (args.startsAt !== undefined) patch.startsAt = args.startsAt;
    if (args.endsAt !== undefined) patch.endsAt = args.endsAt;
    if (args.status !== undefined) patch.status = args.status;
    await ctx.db.patch(args.eventId, patch);
    return { ok: true };
  },
});

export const cancelEvent = mutation({
  args: { eventId: v.id("scheduledEvents") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (!event) throw new Error("Event not found");
    const { userId } = await requireCompanyPermission(
      ctx,
      event.companyId,
      "manage_events",
    );
    await ctx.db.patch(args.eventId, { status: "canceled" });
    await logEvent(ctx, {
      companyId: event.companyId,
      userId,
      type: "event",
      name: "event.canceled",
      data: { eventId: args.eventId, name: event.name },
      severity: "warn",
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// rsvp — set or clear the viewer's RSVP. Passing the same status again clears it
// (toggle). Any server member can RSVP.
// ---------------------------------------------------------------------------

export const rsvp = mutation({
  args: { eventId: v.id("scheduledEvents"), status: RSVP_STATUS },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const event = await ctx.db.get(args.eventId);
    if (!event) throw new Error("Event not found");
    const access = await tryCompany(ctx, event.companyId);
    if (!access) throw new Error("No access to this server");

    const existing = await ctx.db
      .query("eventRsvps")
      .withIndex("by_event_user", (q) =>
        q.eq("eventId", args.eventId).eq("userId", userId),
      )
      .unique();
    if (existing) {
      if (existing.status === args.status) {
        await ctx.db.delete(existing._id); // toggle off
      } else {
        await ctx.db.patch(existing._id, { status: args.status });
      }
    } else {
      await ctx.db.insert("eventRsvps", {
        eventId: args.eventId,
        userId,
        status: args.status,
        createdAt: now(),
      });
    }
    return { ok: true };
  },
});

// ---------------------------------------------------------------------------
// eventAttendees — who's going/interested (for the event detail view).
// ---------------------------------------------------------------------------

export const eventAttendees = query({
  args: { eventId: v.id("scheduledEvents") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (!event) return [];
    const access = await tryCompany(ctx, event.companyId);
    if (!access) return [];

    const rsvps = await ctx.db
      .query("eventRsvps")
      .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
      .collect();
    return await Promise.all(
      rsvps
        .filter((r) => r.status !== "declined")
        .map(async (r) => {
          const profile = await ctx.db
            .query("profiles")
            .withIndex("by_user", (q) => q.eq("userId", r.userId))
            .unique();
          const user = await ctx.db.get(r.userId);
          return {
            userId: r.userId,
            status: r.status,
            name:
              profile?.displayName ||
              (user as { name?: string; email?: string } | null)?.name ||
              "Member",
            avatarUrl: profile?.avatarUrl ?? null,
          };
        }),
    );
  },
});
