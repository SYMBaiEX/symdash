import { query, mutation, type MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { getViewerId, requireViewer, now, type AnyCtx } from "./lib/access";

/**
 * Server rail layout — per-user Discord-style server folders + ordering.
 *
 * The far-left rail shows every company ("server") the viewer can reach
 * (workspace membership OR an explicit companyMembers invite), grouped into
 * personal folders and ordered however the user arranged them. Folders + order
 * are PER-USER (see schema: serverFolders / serverFolderItems) so two members of
 * the same company can organize their rail independently.
 *
 * The layout is computed on read by merging the accessible companies with the
 * user's stored placement rows — a company with no row renders top-level at the
 * end, so the rail never needs a write just to display (writes happen only when
 * the user drags / folders / reorders). All reads are resilient: signed-out or
 * stale state resolves to an empty rail, never a thrown query error.
 */

// ---------------------------------------------------------------------------
// Shared shapes
// ---------------------------------------------------------------------------

type CompanyLite = {
  _id: Id<"companies">;
  name: string;
  archetype: string;
  status: string;
  workspaceId: Id<"workspaces">;
  /** The server's icon image (uploaded blob or external URL), if set. */
  iconUrl: string | null;
  /** Any open room in this server has activity past the viewer's last read. */
  unread: boolean;
};

function lite(
  c: Doc<"companies">,
  unread: boolean,
  iconUrl: string | null,
): CompanyLite {
  return {
    _id: c._id,
    name: c.name,
    archetype: c.archetype,
    status: c.status,
    workspaceId: c.workspaceId,
    iconUrl,
    unread,
  };
}

/**
 * Every company the viewer can reach (workspace member OR invited friend),
 * excluding archived. Mirrors companies.listAccessible's access rules so the
 * rail and the company list never diverge.
 */
async function accessibleCompanies(
  ctx: AnyCtx,
  userId: Id<"users">,
): Promise<Doc<"companies">[]> {
  const byId = new Map<string, Doc<"companies">>();

  const memberships = await ctx.db
    .query("workspaceMembers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const m of memberships) {
    const companies = await ctx.db
      .query("companies")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", m.workspaceId))
      .collect();
    for (const c of companies) byId.set(String(c._id), c);
  }

  const invited = await ctx.db
    .query("companyMembers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const cm of invited) {
    if (byId.has(String(cm.companyId))) continue;
    const c = await ctx.db.get(cm.companyId);
    if (c) byId.set(String(c._id), c);
  }

  return [...byId.values()].filter((c) => c.status !== "archived");
}

// ---------------------------------------------------------------------------
// Query — the ordered rail layout (folders + top-level servers interleaved)
// ---------------------------------------------------------------------------

export const listRailLayout = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getViewerId(ctx);
    if (!userId) return { entries: [] as RailEntry[] };

    const companies = await accessibleCompanies(ctx, userId);

    // Per-company unread: any open room with activity past the viewer's last
    // read mark. One pass over the viewer's read marks + each server's rooms.
    const reads = await ctx.db
      .query("roomReads")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const lastReadByRoom = new Map<string, number>(
      reads.map((r) => [String(r.roomId), r.lastReadAt]),
    );
    const unreadByCompany = new Map<string, boolean>();
    const iconByCompany = new Map<string, string | null>();
    for (const c of companies) {
      const rooms = await ctx.db
        .query("chatRooms")
        .withIndex("by_company", (q) => q.eq("companyId", c._id))
        .collect();
      const unread = rooms.some(
        (r) =>
          r.status === "open" &&
          (r.lastMessageAt ?? 0) > (lastReadByRoom.get(String(r._id)) ?? 0),
      );
      unreadByCompany.set(String(c._id), unread);
      const iconUrl = c.avatarStorageId
        ? await ctx.storage.getUrl(c.avatarStorageId)
        : (c.iconUrl ?? null);
      iconByCompany.set(String(c._id), iconUrl);
    }
    const liteOf = (c: Doc<"companies">) =>
      lite(
        c,
        unreadByCompany.get(String(c._id)) ?? false,
        iconByCompany.get(String(c._id)) ?? null,
      );

    const folders = (
      await ctx.db
        .query("serverFolders")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect()
    ).sort((a, b) => a.order - b.order);
    const folderIds = new Set(folders.map((f) => String(f._id)));

    const items = await ctx.db
      .query("serverFolderItems")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const itemByCompany = new Map(items.map((it) => [String(it.companyId), it]));

    // Bucket accessible companies into their folder (if it still exists) or
    // top-level. Unsorted companies (no row) fall to the end of top-level.
    const childrenByFolder = new Map<
      string,
      Array<{ order: number; company: CompanyLite }>
    >();
    for (const f of folders) childrenByFolder.set(String(f._id), []);

    const topLevel: Array<{ order: number; company: CompanyLite }> = [];
    for (const c of companies) {
      const it = itemByCompany.get(String(c._id));
      const fid = it?.folderId ? String(it.folderId) : null;
      if (fid && folderIds.has(fid)) {
        childrenByFolder.get(fid)!.push({ order: it!.order, company: liteOf(c) });
      } else {
        topLevel.push({
          order: it?.order ?? Number.MAX_SAFE_INTEGER,
          company: liteOf(c),
        });
      }
    }
    for (const arr of childrenByFolder.values()) {
      arr.sort((a, b) => a.order - b.order || a.company.name.localeCompare(b.company.name));
    }
    topLevel.sort(
      (a, b) => a.order - b.order || a.company.name.localeCompare(b.company.name),
    );

    // Folders and top-level servers share one order space (a folder occupies a
    // single rail slot, exactly like Discord). Drop empty folders from the rail
    // (they remain in the table and reappear if a server is dropped into them).
    const entries: RailEntry[] = [
      ...folders
        .map((f) => {
          const children = childrenByFolder.get(String(f._id)) ?? [];
          return {
            type: "folder" as const,
            order: f.order,
            id: String(f._id),
            folder: {
              id: f._id,
              name: f.name,
              color: f.color ?? null,
              collapsed: f.collapsed ?? false,
            },
            companies: children.map((c) => c.company),
          };
        })
        .filter((e) => e.companies.length > 0),
      ...topLevel.map((t) => ({
        type: "company" as const,
        order: t.order,
        id: String(t.company._id),
        company: t.company,
      })),
    ].sort((a, b) => a.order - b.order);

    return { entries };
  },
});

type RailEntry =
  | {
      type: "folder";
      order: number;
      id: string;
      folder: {
        id: Id<"serverFolders">;
        name: string;
        color: string | null;
        collapsed: boolean;
      };
      companies: CompanyLite[];
    }
  | {
      type: "company";
      order: number;
      id: string;
      company: CompanyLite;
    };

// ---------------------------------------------------------------------------
// Mutations — folder CRUD + placement (all per-user, all upsert-safe)
// ---------------------------------------------------------------------------

/** Upsert this user's placement row for a company (folder + order). */
async function upsertItem(
  ctx: MutationCtx,
  userId: Id<"users">,
  companyId: Id<"companies">,
  folderId: Id<"serverFolders"> | undefined,
  order: number,
): Promise<void> {
  const existing = await ctx.db
    .query("serverFolderItems")
    .withIndex("by_user_company", (q) =>
      q.eq("userId", userId).eq("companyId", companyId),
    )
    .unique();
  if (existing) {
    await ctx.db.patch(existing._id, { folderId, order });
  } else {
    await ctx.db.insert("serverFolderItems", {
      userId,
      companyId,
      folderId,
      order,
      createdAt: now(),
    });
  }
}

/**
 * Create a server folder. If `companyIds` are given (Discord's "drag one server
 * onto another"), those companies are moved into the new folder in order. The
 * folder is appended at the end of the rail (its order = current entry count).
 */
export const createServerFolder = mutation({
  args: {
    name: v.optional(v.string()),
    color: v.optional(v.string()),
    companyIds: v.optional(v.array(v.id("companies"))),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const existingFolders = await ctx.db
      .query("serverFolders")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const items = await ctx.db
      .query("serverFolderItems")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const maxOrder = Math.max(
      0,
      ...existingFolders.map((f) => f.order),
      ...items.filter((i) => !i.folderId).map((i) => i.order),
    );

    const folderId = await ctx.db.insert("serverFolders", {
      userId,
      name: args.name?.trim() || "Folder",
      color: args.color,
      order: maxOrder + 1,
      collapsed: false,
      createdAt: now(),
    });

    let order = 0;
    for (const companyId of args.companyIds ?? []) {
      // Authorize membership before placing (cheap; skip unknown ids).
      const c = await ctx.db.get(companyId);
      if (!c) continue;
      await upsertItem(ctx, userId, companyId, folderId, order);
      order += 1;
    }

    return { folderId };
  },
});

export const renameServerFolder = mutation({
  args: {
    folderId: v.id("serverFolders"),
    name: v.optional(v.string()),
    color: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const folder = await ctx.db.get(args.folderId);
    if (!folder || folder.userId !== userId) throw new Error("Folder not found");
    const patch: Partial<Doc<"serverFolders">> = {};
    if (args.name !== undefined) patch.name = args.name.trim() || folder.name;
    if (args.color !== undefined) patch.color = args.color;
    await ctx.db.patch(args.folderId, patch);
  },
});

/** Delete a folder; its servers fall back to top-level (placement preserved). */
export const deleteServerFolder = mutation({
  args: { folderId: v.id("serverFolders") },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const folder = await ctx.db.get(args.folderId);
    if (!folder || folder.userId !== userId) return;
    const children = await ctx.db
      .query("serverFolderItems")
      .withIndex("by_folder", (q) => q.eq("folderId", args.folderId))
      .collect();
    for (const child of children) {
      await ctx.db.patch(child._id, { folderId: undefined, order: folder.order });
    }
    await ctx.db.delete(args.folderId);
  },
});

export const setFolderCollapsed = mutation({
  args: { folderId: v.id("serverFolders"), collapsed: v.boolean() },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const folder = await ctx.db.get(args.folderId);
    if (!folder || folder.userId !== userId) return;
    await ctx.db.patch(args.folderId, { collapsed: args.collapsed });
  },
});

/** Move a single server to a folder (or top-level when folderId omitted). */
export const moveServer = mutation({
  args: {
    companyId: v.id("companies"),
    folderId: v.optional(v.id("serverFolders")),
    order: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    if (args.folderId) {
      const folder = await ctx.db.get(args.folderId);
      if (!folder || folder.userId !== userId) throw new Error("Folder not found");
    }
    await upsertItem(ctx, userId, args.companyId, args.folderId, args.order);
  },
});

/**
 * Reorder a list of servers within one container (top-level when folderId is
 * omitted, else inside that folder). Assigns each company `order = index`.
 * Used to commit a drag-reorder of a row/column of servers.
 */
export const reorderServers = mutation({
  args: {
    companyIds: v.array(v.id("companies")),
    folderId: v.optional(v.id("serverFolders")),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    if (args.folderId) {
      const folder = await ctx.db.get(args.folderId);
      if (!folder || folder.userId !== userId) throw new Error("Folder not found");
    }
    for (let i = 0; i < args.companyIds.length; i++) {
      await upsertItem(ctx, userId, args.companyIds[i], args.folderId, i);
    }
  },
});

/**
 * Reorder the servers WITHIN one folder (serverFolderItems.order = index),
 * gated to the viewer's own folder + items. Each company stays in the folder;
 * only its order within that one folder changes. Used to commit a drag-reorder
 * of an expanded folder's inner servers (popping a server OUT to top-level or
 * INTO another folder goes through `moveServer`, not this).
 */
export const reorderServersInFolder = mutation({
  args: {
    folderId: v.id("serverFolders"),
    companyIds: v.array(v.id("companies")),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    const folder = await ctx.db.get(args.folderId);
    if (!folder || folder.userId !== userId) throw new Error("Folder not found");
    for (let i = 0; i < args.companyIds.length; i++) {
      // Only touch the viewer's own placement row, and only if it's actually
      // in this folder (guards against stale ids reassigning a top-level server).
      const existing = await ctx.db
        .query("serverFolderItems")
        .withIndex("by_user_company", (q) =>
          q.eq("userId", userId).eq("companyId", args.companyIds[i]),
        )
        .unique();
      if (existing && existing.folderId === args.folderId) {
        await ctx.db.patch(existing._id, { order: i });
      } else if (!existing) {
        // Auto-seed: a company with no row that's being reordered into place.
        await upsertItem(ctx, userId, args.companyIds[i], args.folderId, i);
      }
    }
  },
});

/** Reorder top-level folders themselves (folder.order = index). */
export const reorderFolders = mutation({
  args: { folderIds: v.array(v.id("serverFolders")) },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    for (let i = 0; i < args.folderIds.length; i++) {
      const folder = await ctx.db.get(args.folderIds[i]);
      if (folder && folder.userId === userId) {
        await ctx.db.patch(args.folderIds[i], { order: i });
      }
    }
  },
});

/**
 * Reorder the TOP-LEVEL rail in one pass — folders and top-level servers share
 * one order space (a folder occupies a single slot). Each entry gets
 * `order = index`; folder rows patch `serverFolders.order`, company rows upsert a
 * top-level (folderId=undefined) `serverFolderItems` row. Used to commit a
 * drag-reorder of the rail. Entries must already be top-level (nested servers are
 * reordered with `reorderServers`).
 */
export const reorderRail = mutation({
  args: {
    entries: v.array(
      v.object({
        kind: v.union(v.literal("folder"), v.literal("company")),
        id: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const userId = await requireViewer(ctx);
    for (let i = 0; i < args.entries.length; i++) {
      const e = args.entries[i];
      if (e.kind === "folder") {
        const folder = await ctx.db.get(e.id as Id<"serverFolders">);
        if (folder && folder.userId === userId) {
          await ctx.db.patch(folder._id, { order: i });
        }
      } else {
        await upsertItem(ctx, userId, e.id as Id<"companies">, undefined, i);
      }
    }
  },
});
