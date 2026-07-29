"use client";

/**
 * /notifications — full notification history page.
 *
 * Uses cursor pagination for full history, plus mark-read, mark-all-read, and
 * an unread-only filter.
 * Rows with a `link` field navigate on click. Loading/empty/error states use
 * the shared primitives from components/common/states.tsx.
 */

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { motion, AnimatePresence } from "motion/react";
import {
  Bell,
  CheckCheck,
  Info,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ClipboardCheck,
  Filter,
} from "lucide-react";
import { toast } from "sonner";

import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { EmptyState, SkeletonRow } from "@/components/common/states";
import { RelativeTime } from "@/components/common/RelativeTime";
import { cn } from "@/lib/utils";
import { TWEEN_EXIT, SPRING_SETTLE, listContainer } from "@/lib/motion";

const NOTIFICATION_PAGE_SIZE = 40;

// ---------------------------------------------------------------------------
// Level metadata (mirrors NotificationsButton)
// ---------------------------------------------------------------------------

type NotifLevel = "info" | "success" | "warning" | "error" | "approval";

const LEVEL_CONFIG: Record<
  NotifLevel,
  { icon: React.ElementType; color: string; dot: string }
> = {
  info: { icon: Info, color: "text-primary", dot: "bg-primary" },
  success: { icon: CheckCircle2, color: "text-emerald-400", dot: "bg-emerald-400" },
  warning: { icon: AlertTriangle, color: "text-primary", dot: "bg-primary" },
  error: { icon: XCircle, color: "text-destructive", dot: "bg-destructive" },
  approval: { icon: ClipboardCheck, color: "text-accent", dot: "bg-accent" },
};

// ---------------------------------------------------------------------------
// NotificationRow
// ---------------------------------------------------------------------------

function NotificationRow({
  n,
  onAction,
}: {
  n: {
    _id: Id<"notifications">;
    title: string;
    body?: string;
    level?: string;
    read: boolean;
    link?: string;
    createdAt: number;
  };
  onAction: (id: Id<"notifications">, read: boolean, link?: string) => void;
}) {
  const level = (n.level ?? "info") as NotifLevel;
  const cfg = LEVEL_CONFIG[level] ?? LEVEL_CONFIG.info;
  const LevelIcon = cfg.icon;
  const isUnread = !n.read;
  const hasLink = Boolean(n.link);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0, transition: SPRING_SETTLE }}
      exit={{ opacity: 0, scale: 0.98, transition: TWEEN_EXIT }}
    >
      <button
        type="button"
        onClick={() => onAction(n._id, n.read, n.link)}
        className={cn(
          "w-full text-left flex gap-4 px-4 py-3.5 transition-all duration-150 group",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          isUnread
            ? "bg-primary/[0.04] hover:bg-primary/[0.07] border-l-2 border-primary/40"
            : "hover:bg-muted/20 border-l-2 border-transparent",
          hasLink ? "cursor-pointer" : "cursor-default",
        )}
        aria-label={`${n.title}${isUnread ? " (unread)" : ""}${hasLink ? ", navigate" : ""}`}
      >
        {/* Level icon + unread dot */}
        <div className="flex flex-col items-center gap-1.5 pt-0.5 shrink-0 w-5">
          <span
            className={cn(
              "w-1.5 h-1.5 rounded-full transition-opacity shrink-0",
              isUnread ? `${cfg.dot} shadow-[0_0_4px_1px_currentColor]` : "bg-transparent",
            )}
          />
          <LevelIcon className={cn("h-4 w-4", cfg.color, "opacity-75")} aria-hidden />
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 space-y-0.5">
          <p
            className={cn(
              "text-sm leading-snug",
              isUnread ? "text-foreground font-semibold" : "text-muted-foreground font-medium",
            )}
          >
            {n.title}
          </p>
          {n.body && (
            <p className="text-xs text-muted-foreground/70 line-clamp-2 leading-relaxed">
              {n.body}
            </p>
          )}
          <RelativeTime
            value={n.createdAt}
            className="text-[10px] text-muted-foreground/40 uppercase tracking-widest pt-0.5 block"
          />
        </div>

        {/* Nav arrow */}
        {hasLink && (
          <span
            aria-hidden
            className="text-muted-foreground/30 group-hover:text-primary/60 transition-colors text-sm self-center shrink-0"
          >
            →
          </span>
        )}
      </button>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function NotificationsPage() {
  const router = useRouter();
  const [unreadOnly, setUnreadOnly] = useState(false);

  const {
    results: notifications,
    status: notificationPageStatus,
    loadMore,
  } = usePaginatedQuery(
    api.notifications.listHistory,
    {},
    { initialNumItems: NOTIFICATION_PAGE_SIZE },
  );
  const unreadCount = useQuery(api.notifications.unreadCount);

  const markRead = useMutation(api.notifications.markRead);
  const markAllRead = useMutation(api.notifications.markAllRead);

  const handleItem = useCallback(
    async (id: Id<"notifications">, read: boolean, link?: string) => {
      if (!read) {
        try {
          await markRead({ notificationId: id });
        } catch {
          // non-blocking
        }
      }
      if (link) {
        if (link.startsWith("http")) {
          window.open(link, "_blank", "noopener,noreferrer");
        } else {
          router.push(link);
        }
      }
    },
    [markRead, router],
  );

  const handleMarkAll = useCallback(async () => {
    try {
      const result = await markAllRead({});
      toast.success(`${(result as { patched: number }).patched} notifications marked read`);
    } catch {
      toast.error("Could not mark all read — try again");
    }
  }, [markAllRead]);

  const count = unreadCount ?? 0;

  // Apply unread filter locally — no extra query.
  const displayed = unreadOnly
    ? (notifications ?? []).filter((n) => !n.read)
    : (notifications ?? []);

  const isLoading = notificationPageStatus === "LoadingFirstPage";
  const isEmpty = !isLoading && displayed.length === 0;

  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      {/* ── Header ── */}
      <header className="flex h-13 shrink-0 items-center gap-3 border-b border-border/60 px-4 sm:px-5">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          <Bell className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-heading text-sm font-semibold leading-tight tracking-tight text-foreground sm:text-base">
            Notifications
          </h1>
          <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            {count > 0 ? `${count} unread` : "All clear"}
          </p>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Unread-only toggle */}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setUnreadOnly((v) => !v)}
            aria-pressed={unreadOnly}
            className={cn(
              "h-8 gap-1.5 rounded-lg px-2.5 text-xs transition-all",
              unreadOnly
                ? "text-primary bg-primary/10 ring-1 ring-primary/30"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/30",
            )}
          >
            <Filter className="h-3.5 w-3.5" aria-hidden />
            <span className="hidden sm:inline">Unread only</span>
          </Button>

          {/* Mark all read */}
          {count > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleMarkAll}
              className="h-8 gap-1.5 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-primary hover:bg-primary/10 transition-all"
            >
              <CheckCheck className="h-3.5 w-3.5" aria-hidden />
              <span className="hidden sm:inline">Mark all read</span>
            </Button>
          )}
        </div>
      </header>

      {/* ── Body ── */}
      <ScrollArea className="min-h-0 flex-1">
        <AnimatePresence mode="wait" initial={false}>
          {isLoading ? (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: TWEEN_EXIT }}
              role="status"
              aria-busy="true"
              aria-live="polite"
              className="space-y-1 p-4"
            >
              <span className="sr-only">Loading notifications…</span>
              {Array.from({ length: 6 }).map((_, i) => (
                <SkeletonRow key={i} className="px-2 py-1" />
              ))}
            </motion.div>
          ) : isEmpty ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: TWEEN_EXIT }}
              className="p-8"
            >
              <EmptyState
                icon={Bell}
                title={unreadOnly ? "No unread notifications" : "All clear, Commander"}
                description={
                  unreadOnly
                    ? "You're caught up. Toggle off the filter to see your full history."
                    : "Nothing to report yet. Notifications will land here as your agents get to work."
                }
                action={
                  unreadOnly ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setUnreadOnly(false)}
                      className="gap-1.5 rounded-xl"
                    >
                      <Filter className="h-3.5 w-3.5" aria-hidden />
                      Show all
                    </Button>
                  ) : undefined
                }
              />
            </motion.div>
          ) : (
            <motion.div
              key="list"
              variants={listContainer}
              initial="initial"
              animate="animate"
              exit={{ opacity: 0, transition: TWEEN_EXIT }}
            >
              <AnimatePresence initial={false} mode="popLayout">
                {displayed.map((n, idx) => (
                  <motion.div key={n._id}>
                    <NotificationRow
                      n={n as Parameters<typeof NotificationRow>[0]["n"]}
                      onAction={handleItem}
                    />
                    {idx < displayed.length - 1 && (
                      <Separator className="opacity-[0.07] mx-4" />
                    )}
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </ScrollArea>

      {/* ── Footer ── */}
      {!isLoading && displayed.length > 0 && (
        <div className="shrink-0 border-t border-border/40 bg-muted/10 px-4 py-2.5 flex items-center justify-between">
          <span className="text-[10px] text-muted-foreground/50 uppercase tracking-widest">
            {displayed.length} {unreadOnly ? "unread" : "total"}
          </span>
          {notificationPageStatus !== "Exhausted" ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => loadMore(NOTIFICATION_PAGE_SIZE)}
              disabled={notificationPageStatus === "LoadingMore"}
              className="h-7 px-2 text-[10px] uppercase tracking-widest text-muted-foreground/60 hover:text-primary hover:bg-transparent"
            >
              {notificationPageStatus === "LoadingMore"
                ? "Loading…"
                : "Load older"}
            </Button>
          ) : unreadOnly && count > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setUnreadOnly(false)}
              className="h-7 px-2 text-[10px] uppercase tracking-widest text-muted-foreground/50 hover:text-primary hover:bg-transparent"
            >
              Show all
            </Button>
          ) : null}
        </div>
      )}
    </section>
  );
}
