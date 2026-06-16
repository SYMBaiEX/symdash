"use client";

import * as React from "react";
import { useMutation } from "convex/react";
import { motion } from "motion/react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  useDroppable,
  closestCenter,
  pointerWithin,
  type CollisionDetection,
  type DragStartEvent,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import { ServerNotifContextSub } from "@/components/shell/NotifPrefMenu";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { SPRING_SNAP, STAGGER, TAP } from "@/lib/motion";
import {
  ServerRailItem,
  ServerFolderItem,
  type RailCompany,
} from "@/components/shell/ServerRailItem";
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuSubContent,
} from "@/components/ui/context-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { FolderPlus, FolderInput, FolderMinus, Pencil, Trash2 } from "lucide-react";

// ---------------------------------------------------------------------------
// RailServers — the drag-and-drop server list (Discord folders + reordering).
//
// Top-level entries (folders + servers) are sortable; dropping a server onto
// another server creates a folder, dropping it onto a folder adds it. Right-
// click a server/folder for the same operations + remove/rename/delete (the
// non-drag path). Reorder commits via nav.reorderRail; folder ops via the
// folder mutations.
// ---------------------------------------------------------------------------

type FolderEntry = {
  type: "folder";
  id: string;
  folder: {
    id: Id<"serverFolders">;
    name: string;
    color: string | null;
    collapsed: boolean;
  };
  companies: RailCompany[];
};
type CompanyEntry = { type: "company"; id: string; company: RailCompany };
export type RailEntry = FolderEntry | CompanyEntry;

const COMBINE = "combine:";
const FOLDER = "folder:";
const INNER = "inner:";

/** Parse `inner:${folderId}:${companyId}` back into its parts. */
function parseInner(
  id: string,
): { folderId: Id<"serverFolders">; companyId: Id<"companies"> } | null {
  if (!id.startsWith(INNER)) return null;
  const rest = id.slice(INNER.length);
  const sep = rest.indexOf(":");
  if (sep < 0) return null;
  return {
    folderId: rest.slice(0, sep) as Id<"serverFolders">,
    companyId: rest.slice(sep + 1) as Id<"companies">,
  };
}

export function RailServers({
  entries,
  activeCompanyId,
  expanded = false,
}: {
  entries: RailEntry[];
  activeCompanyId: Id<"companies"> | null;
  /** Render labelled rows (icon + name) instead of the icon-only pills. */
  expanded?: boolean;
}) {
  const createServerFolder = useMutation(api.nav.createServerFolder);
  const moveServer = useMutation(api.nav.moveServer);
  const reorderRail = useMutation(api.nav.reorderRail);
  const reorderServersInFolder = useMutation(api.nav.reorderServersInFolder);
  const setFolderCollapsed = useMutation(api.nav.setFolderCollapsed);
  const renameServerFolder = useMutation(api.nav.renameServerFolder);
  const deleteServerFolder = useMutation(api.nav.deleteServerFolder);

  // Local optimistic order so a reorder/fold feels instant before the query
  // round-trips. Re-synced (during render, not in an effect) whenever the server
  // layout changes — Convex returns a stable `entries` reference between updates,
  // so a local drag reorder is preserved until the real data changes.
  const [order, setOrder] = React.useState<RailEntry[]>(entries);
  const [syncedEntries, setSyncedEntries] = React.useState(entries);
  if (syncedEntries !== entries) {
    setSyncedEntries(entries);
    setOrder(entries);
  }

  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [renamingFolder, setRenamingFolder] = React.useState<{
    id: Id<"serverFolders">;
    name: string;
  } | null>(null);
  const [renameValue, setRenameValue] = React.useState("");
  const [deletingFolderId, setDeletingFolderId] =
    React.useState<Id<"serverFolders"> | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const folders = order.flatMap((e) =>
    e.type === "folder" ? [e.folder] : [],
  );

  // Custom collision. Two modes:
  //  • dragging an INNER server (out of an expanded folder): prefer another
  //    inner server under the pointer (reorder), else a FOLDER zone (move into),
  //    else a COMBINE zone (combine with a top-level server), else closest inner
  //    sibling; finally fall back to closest-center across everything so an
  //    empty patch of rail still resolves → pop-to-top-level in onDragEnd.
  //  • dragging a top-level entry: COMBINE / ADD-TO-FOLDER zones win over plain
  //    reorder when the pointer is inside them; else closest-center.
  const collision: CollisionDetection = React.useCallback((args) => {
    const activeId = String(args.active.id);
    if (activeId.startsWith(INNER)) {
      const hits = pointerWithin(args);
      const inner = hits.filter(
        (c) => String(c.id).startsWith(INNER) && String(c.id) !== activeId,
      );
      if (inner.length > 0) return inner;
      const folder = hits.filter((c) => String(c.id).startsWith(FOLDER));
      if (folder.length > 0) return folder;
      const combine = hits.filter((c) => String(c.id).startsWith(COMBINE));
      if (combine.length > 0) return combine;
      // No zone under the pointer: nearest sortable target (other inner pills),
      // else nearest of anything so a drop on bare rail still resolves.
      const closest = closestCenter(args);
      return closest;
    }
    const pointerHits = pointerWithin(args).filter(
      (c) =>
        String(c.id).startsWith(COMBINE) || String(c.id).startsWith(FOLDER),
    );
    if (pointerHits.length > 0) return pointerHits;
    return closestCenter(args);
  }, []);

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));

  const onDragEnd = async (e: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = e;
    if (!over) return;
    const activeIdStr = String(active.id);
    const overId = String(over.id);

    // ----- Dragging a server OUT of (or within) an expanded folder. ----------
    const innerActive = parseInner(activeIdStr);
    if (innerActive) {
      const { folderId, companyId } = innerActive;
      const folderEntry = order.find(
        (x): x is FolderEntry =>
          x.type === "folder" && x.folder.id === folderId,
      );

      // Dropped onto another inner pill → reorder within a folder.
      const innerOver = parseInner(overId);
      if (innerOver) {
        if (innerOver.companyId === companyId) return;
        if (innerOver.folderId === folderId && folderEntry) {
          // Reorder within the SAME folder.
          const ids = folderEntry.companies.map((c) => c._id);
          const from = ids.indexOf(companyId);
          const to = ids.indexOf(innerOver.companyId);
          if (from < 0 || to < 0) return;
          const next = arrayMove(ids, from, to);
          // Optimistic local order.
          setOrder((prev) =>
            prev.map((x) =>
              x.type === "folder" && x.folder.id === folderId
                ? {
                    ...x,
                    companies: next.map(
                      (id) => x.companies.find((c) => c._id === id)!,
                    ),
                  }
                : x,
            ),
          );
          await reorderServersInFolder({ folderId, companyIds: next });
        } else {
          // Dropped on a server that lives in a DIFFERENT folder → move there.
          await moveServer({
            companyId,
            folderId: innerOver.folderId,
            order: 9999,
          });
        }
        return;
      }

      // Dropped onto a folder zone → move into that folder (or no-op if same).
      if (overId.startsWith(FOLDER)) {
        const targetFolder = overId.slice(FOLDER.length) as Id<"serverFolders">;
        if (targetFolder !== folderId) {
          await moveServer({ companyId, folderId: targetFolder, order: 9999 });
        }
        return;
      }

      // Dropped onto a top-level server's combine zone, or anywhere else on the
      // rail → pop the server OUT to top-level.
      await moveServer({ companyId, order: 9999 });
      return;
    }

    const activeEntry = order.find((x) => x.id === activeIdStr);
    if (!activeEntry) return;

    // Combine two servers into a new folder.
    if (overId.startsWith(COMBINE) && activeEntry.type === "company") {
      const targetId = overId.slice(COMBINE.length);
      if (targetId !== activeEntry.company._id) {
        await createServerFolder({
          companyIds: [
            activeEntry.company._id,
            targetId as Id<"companies">,
          ],
        });
      }
      return;
    }

    // Add a server to an existing folder.
    if (overId.startsWith(FOLDER) && activeEntry.type === "company") {
      const folderId = overId.slice(FOLDER.length) as Id<"serverFolders">;
      await moveServer({
        companyId: activeEntry.company._id,
        folderId,
        order: 9999,
      });
      return;
    }

    // Reorder top-level entries.
    if (overId !== active.id) {
      const oldIndex = order.findIndex((x) => x.id === String(active.id));
      const newIndex = order.findIndex((x) => x.id === overId);
      if (oldIndex < 0 || newIndex < 0) return;
      const next = arrayMove(order, oldIndex, newIndex);
      setOrder(next);
      await reorderRail({
        entries: next.map((x) => ({ kind: x.type, id: x.id })),
      });
    }
  };

  const activeEntry = activeId
    ? order.find((x) => x.id === activeId) ?? null
    : null;

  // When the active drag is a server nested in an expanded folder, resolve the
  // company so the DragOverlay can render its pill (it isn't in `order`).
  const activeInner = activeId ? parseInner(activeId) : null;
  const activeInnerCompany = activeInner
    ? order
        .flatMap((x) =>
          x.type === "folder" && x.folder.id === activeInner.folderId
            ? x.companies
            : [],
        )
        .find((c) => c._id === activeInner.companyId) ?? null
    : null;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveId(null)}
    >
      <SortableContext
        items={order.map((e) => e.id)}
        strategy={verticalListSortingStrategy}
      >
        {order.map((entry, idx) => (
          <SortableEntry
            key={entry.id}
            entry={entry}
            index={idx}
            activeCompanyId={activeCompanyId}
            folders={folders}
            dragging={activeId === entry.id}
            expanded={expanded}
            onToggleFolder={(fid, collapsed) =>
              void setFolderCollapsed({ folderId: fid, collapsed })
            }
            onMoveToFolder={(companyId, folderId) =>
              void moveServer({ companyId, folderId, order: 9999 })
            }
            onRemoveFromFolder={(companyId) =>
              void moveServer({ companyId, order: 9999 })
            }
            onNewFolder={(companyId) =>
              void createServerFolder({ companyIds: [companyId] })
            }
            onRenameFolder={(fid, current) => {
              setRenameValue(current);
              setRenamingFolder({ id: fid, name: current });
            }}
            onDeleteFolder={(fid) => setDeletingFolderId(fid)}
          />
        ))}
      </SortableContext>

      <DragOverlay dropAnimation={null}>
        {activeInnerCompany ? (
          <div className="opacity-90">
            <ServerRailItem
              company={activeInnerCompany}
              active={activeInnerCompany._id === activeCompanyId}
              nested
            />
          </div>
        ) : activeEntry ? (
          activeEntry.type === "company" ? (
            <div className="opacity-90">
              <ServerRailItem
                company={activeEntry.company}
                active={activeEntry.company._id === activeCompanyId}
              />
            </div>
          ) : (
            <div className="grid size-12 place-items-center rounded-2xl bg-primary/15 opacity-90 ring-1 ring-primary/40">
              <FolderInput className="size-5 text-primary" />
            </div>
          )
        ) : null}
      </DragOverlay>

      <Dialog
        open={renamingFolder !== null}
        onOpenChange={(open) => {
          if (!open) setRenamingFolder(null);
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Rename folder</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                const trimmed = renameValue.trim();
                if (trimmed && renamingFolder) {
                  renameServerFolder({ folderId: renamingFolder.id, name: trimmed }).catch(
                    () => toast.error("Failed to rename folder"),
                  );
                  setRenamingFolder(null);
                }
              }
            }}
            placeholder="Folder name"
            className="mt-1"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenamingFolder(null)}>
              Cancel
            </Button>
            <Button
              disabled={!renameValue.trim() || renameValue.trim() === renamingFolder?.name}
              onClick={() => {
                const trimmed = renameValue.trim();
                if (trimmed && renamingFolder) {
                  renameServerFolder({ folderId: renamingFolder.id, name: trimmed }).catch(
                    () => toast.error("Failed to rename folder"),
                  );
                  setRenamingFolder(null);
                }
              }}
            >
              Rename
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deletingFolderId !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingFolderId(null);
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete folder?</AlertDialogTitle>
            <AlertDialogDescription>
              Servers inside will be moved out. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDeletingFolderId(null)}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deletingFolderId) {
                  deleteServerFolder({ folderId: deletingFolderId }).catch(
                    () => toast.error("Failed to delete folder"),
                  );
                  setDeletingFolderId(null);
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DndContext>
  );
}

// ---------------------------------------------------------------------------
// SortableEntry — one draggable rail slot (server or folder) + its context menu.
// ---------------------------------------------------------------------------

function SortableEntry({
  entry,
  index,
  activeCompanyId,
  folders,
  dragging,
  expanded,
  onToggleFolder,
  onMoveToFolder,
  onRemoveFromFolder,
  onNewFolder,
  onRenameFolder,
  onDeleteFolder,
}: {
  entry: RailEntry;
  index: number;
  activeCompanyId: Id<"companies"> | null;
  folders: FolderEntry["folder"][];
  dragging: boolean;
  expanded: boolean;
  onToggleFolder: (folderId: Id<"serverFolders">, collapsed: boolean) => void;
  onMoveToFolder: (
    companyId: Id<"companies">,
    folderId: Id<"serverFolders">,
  ) => void;
  onRemoveFromFolder: (companyId: Id<"companies">) => void;
  onNewFolder: (companyId: Id<"companies">) => void;
  onRenameFolder: (folderId: Id<"serverFolders">, current: string) => void;
  onDeleteFolder: (folderId: Id<"serverFolders">) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({ id: entry.id });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: dragging ? 0.4 : 1,
  };

  return (
    <motion.div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      initial={{ opacity: 0, scale: 0.85 }}
      animate={{ opacity: dragging ? 0.4 : 1, scale: 1 }}
      transition={{ ...SPRING_SNAP, delay: Math.min(index, 8) * STAGGER.base }}
      whileTap={TAP}
      className="w-full cursor-grab touch-none active:cursor-grabbing"
    >
      {entry.type === "folder" ? (
        <FolderSlot
          entry={entry}
          activeCompanyId={activeCompanyId}
          expanded={expanded}
          onToggle={() =>
            onToggleFolder(entry.folder.id, !entry.folder.collapsed)
          }
          onRename={() => onRenameFolder(entry.folder.id, entry.folder.name)}
          onDelete={() => onDeleteFolder(entry.folder.id)}
          onRemoveChild={onRemoveFromFolder}
        />
      ) : (
        <CompanySlot
          company={entry.company}
          active={entry.company._id === activeCompanyId}
          folders={folders}
          expanded={expanded}
          onMoveToFolder={onMoveToFolder}
          onNewFolder={onNewFolder}
        />
      )}
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// CompanySlot — a server pill with its "combine" drop zone + right-click menu.
// ---------------------------------------------------------------------------

function CompanySlot({
  company,
  active,
  folders,
  expanded,
  onMoveToFolder,
  onNewFolder,
}: {
  company: RailCompany;
  active: boolean;
  folders: FolderEntry["folder"][];
  expanded: boolean;
  onMoveToFolder: (
    companyId: Id<"companies">,
    folderId: Id<"serverFolders">,
  ) => void;
  onNewFolder: (companyId: Id<"companies">) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `${COMBINE}${company._id}`,
  });

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="relative flex justify-center">
          <ServerRailItem
            company={company}
            active={active}
            unread={company.unread}
            expanded={expanded}
          />
          {/* Centered "combine into folder" drop zone (hot only while a drag
              hovers its center). */}
          <span
            ref={setNodeRef}
            aria-hidden
            className={cn(
              "pointer-events-none absolute left-1/2 top-1/2 size-8 -translate-x-1/2 -translate-y-1/2 rounded-2xl transition-all",
              isOver && "ring-2 ring-primary scale-110 bg-primary/20",
            )}
          />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuLabel>{company.name}</ContextMenuLabel>
        <ServerNotifContextSub companyId={company._id} />
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => onNewFolder(company._id)}>
          <FolderPlus />
          New folder
        </ContextMenuItem>
        {folders.length > 0 && (
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <FolderInput />
              Move to folder
            </ContextMenuSubTrigger>
            <ContextMenuSubContent>
              {folders.map((f) => (
                <ContextMenuItem
                  key={String(f.id)}
                  onSelect={() => onMoveToFolder(company._id, f.id)}
                >
                  {f.name}
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

// ---------------------------------------------------------------------------
// FolderSlot — a folder square that accepts drops + its right-click menu.
// ---------------------------------------------------------------------------

function FolderSlot({
  entry,
  activeCompanyId,
  expanded,
  onToggle,
  onRename,
  onDelete,
  onRemoveChild,
}: {
  entry: FolderEntry;
  activeCompanyId: Id<"companies"> | null;
  expanded: boolean;
  onToggle: () => void;
  onRename: () => void;
  onDelete: () => void;
  onRemoveChild: (companyId: Id<"companies">) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `${FOLDER}${entry.folder.id}`,
  });

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={setNodeRef}
          className={cn(
            "w-full rounded-2xl transition-all",
            isOver && "bg-primary/15 ring-2 ring-primary",
          )}
        >
          <ServerFolderItem
            name={entry.folder.name}
            color={entry.folder.color}
            collapsed={entry.folder.collapsed}
            companies={entry.companies}
            activeCompanyId={activeCompanyId}
            folderId={entry.folder.id}
            expanded={expanded}
            onToggle={onToggle}
          />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuLabel>{entry.folder.name}</ContextMenuLabel>
        <ContextMenuItem onSelect={onRename}>
          <Pencil />
          Rename folder
        </ContextMenuItem>
        {entry.companies.length > 0 && (
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <FolderMinus />
              Remove a server
            </ContextMenuSubTrigger>
            <ContextMenuSubContent>
              {entry.companies.map((c) => (
                <ContextMenuItem
                  key={String(c._id)}
                  onSelect={() => onRemoveChild(c._id)}
                >
                  {c.name}
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 />
          Delete folder
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
