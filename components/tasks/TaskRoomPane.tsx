"use client";

/**
 * TaskRoomPane — the workspace shown when a *task* room is opened from the
 * channel sidebar.
 *
 * A task room used to render as a plain chat channel, so clicking a task only
 * surfaced a conversation. This pane leads with task *management* instead: the
 * rich {@link TaskDetail} inspector (assigned agent, the live step stepper,
 * tool calls, artifacts, cost/duration, progress + retry/cancel) is the default
 * view, with the agent conversation one tab away.
 *
 * Layout: a slim header (task title + Details⇄Conversation toggle + artifacts /
 * members affordances) over a body that switches between {@link TaskDetail} and
 * an embedded headerless {@link RoomMainPane}. The Kanban board (the `tasks`
 * shell view) is unaffected — this is purely the per-task surface.
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import {
  ClipboardList,
  ListChecks,
  MessagesSquare,
  Users,
  Sparkles,
  Loader2,
  type LucideIcon,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { TaskDetail } from "@/components/tasks/TaskDetail";
import { RoomMainPane } from "@/components/chat/RoomMainPane";
import { useArtifactViewer } from "@/components/artifacts/ArtifactViewerContext";

type TaskTab = "details" | "chat";

export function TaskRoomPane({
  roomId,
  companyId,
  onOpenMembers,
}: {
  roomId: Id<"chatRooms">;
  companyId: Id<"companies">;
  onOpenMembers?: () => void;
}) {
  const room = useQuery(api.rooms.getRoom, { roomId });
  const markRead = useMutation(api.rooms.markRead);
  const artifacts = useArtifactViewer();
  const [tab, setTab] = React.useState<TaskTab>("details");

  const taskId = room?.taskId ?? null;
  const hasTask = taskId !== null;
  const memberCount = room?.agents.length ?? 0;

  // Opening a task clears its unread badge regardless of the active tab (the
  // embedded chat only marks-read while the Conversation tab is mounted).
  React.useEffect(() => {
    void markRead({ roomId }).catch(() => {});
  }, [roomId, markRead]);

  // A fresh room load shouldn't flash the chat before flipping to Details —
  // hold rendering of the body until we know whether a task is linked.
  const loadingRoom = room === undefined;
  const showChat = hasTask ? tab === "chat" : true;

  return (
    <section
      className="flex h-full min-h-0 flex-col"
      aria-label={room ? `Task: ${room.name}` : "Task"}
    >
      {/* ---- Header bar ----------------------------------------------------- */}
      <header className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2.5 sm:gap-3 sm:px-5">
        <ClipboardList className="size-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          {loadingRoom ? (
            <div className="h-4 w-32 animate-pulse rounded bg-muted/50" />
          ) : (
            <>
              <p className="truncate text-sm font-semibold text-foreground sm:text-base">
                {room?.name ?? "Task"}
              </p>
              <p className="truncate text-[11px] text-muted-foreground">
                Task workspace
              </p>
            </>
          )}
        </div>

        {/* Details ⇄ Conversation toggle (only with a linked task) */}
        {hasTask && (
          <div
            role="tablist"
            aria-label="Task views"
            className="flex shrink-0 items-center gap-0.5 rounded-xl bg-muted/30 p-0.5"
          >
            <TabButton
              active={tab === "details"}
              onClick={() => setTab("details")}
              icon={ListChecks}
              label="Details"
            />
            <TabButton
              active={tab === "chat"}
              onClick={() => setTab("chat")}
              icon={MessagesSquare}
              label="Conversation"
            />
          </div>
        )}

        <button
          type="button"
          onClick={artifacts.toggle}
          aria-label="Toggle artifacts"
          aria-pressed={artifacts.open}
          className={cn(
            "flex h-10 shrink-0 items-center justify-center rounded-xl px-3 text-sm font-medium transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            artifacts.open
              ? "bg-primary/12 text-primary"
              : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
          )}
        >
          <Sparkles className="size-4" aria-hidden />
          <span className="sr-only">Artifacts</span>
        </button>

        <button
          type="button"
          onClick={onOpenMembers}
          disabled={!onOpenMembers}
          aria-label={
            memberCount > 0 ? `View ${memberCount} members` : "View members"
          }
          className={cn(
            "flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
            "disabled:pointer-events-none disabled:opacity-40",
          )}
        >
          <Users className="size-4" aria-hidden />
          <span className="tabular-nums">{memberCount}</span>
          <span className="sr-only">Members</span>
        </button>
      </header>

      {/* ---- Body ----------------------------------------------------------- */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {loadingRoom ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground/60" />
            <span className="sr-only">Loading task…</span>
          </div>
        ) : showChat ? (
          <RoomMainPane roomId={roomId} companyId={companyId} hideHeader />
        ) : (
          <TaskDetail taskId={taskId as Id<"tasks">} />
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// TabButton — a segmented-control tab in the task header. Label collapses to an
// icon-only target on narrow viewports.
// ---------------------------------------------------------------------------

function TabButton({
  active,
  onClick,
  icon: Icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: LucideIcon;
  label: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-primary/15 text-primary"
          : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="hidden lg:inline">{label}</span>
    </button>
  );
}

export default TaskRoomPane;
