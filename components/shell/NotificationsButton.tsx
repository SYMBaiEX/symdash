"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatDistanceToNow } from "date-fns";
import { Bell, CheckCheck, Info, CheckCircle2, AlertTriangle, XCircle, ClipboardCheck } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

// ---------------------------------------------------------------------------
// Level metadata
// ---------------------------------------------------------------------------

type NotifLevel = "info" | "success" | "warning" | "error" | "approval";

const LEVEL_CONFIG: Record<
  NotifLevel,
  { icon: React.ElementType; color: string; dot: string }
> = {
  info: {
    icon: Info,
    color: "text-sky-400",
    dot: "bg-sky-400",
  },
  success: {
    icon: CheckCircle2,
    color: "text-emerald-400",
    dot: "bg-emerald-400",
  },
  warning: {
    icon: AlertTriangle,
    color: "text-amber-400",
    dot: "bg-amber-400",
  },
  error: {
    icon: XCircle,
    color: "text-red-400",
    dot: "bg-red-400",
  },
  approval: {
    icon: ClipboardCheck,
    color: "text-violet-400",
    dot: "bg-violet-400",
  },
};

// ---------------------------------------------------------------------------
// NotificationsButton
// ---------------------------------------------------------------------------

export function NotificationsButton() {
  const router = useRouter();

  const unreadCount = useQuery(api.notifications.unreadCount);
  const notifications = useQuery(api.notifications.listForViewer, { limit: 40 });

  const markRead = useMutation(api.notifications.markRead);
  const markAllRead = useMutation(api.notifications.markAllRead);

  const count = unreadCount ?? 0;

  const handleItem = useCallback(
    async (id: Id<"notifications">, read: boolean, link?: string) => {
      if (!read) {
        try {
          await markRead({ notificationId: id });
        } catch {
          // silent — non-blocking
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
      toast.success(`Marked ${(result as { patched: number }).patched} notifications as read`);
    } catch {
      toast.error("Failed to mark all read");
    }
  }, [markAllRead]);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Notifications${count > 0 ? ` (${count} unread)` : ""}`}
          className="relative h-9 w-9 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
        >
          <Bell className="h-4 w-4" />
          <AnimatePresence>
            {count > 0 && (
              <motion.span
                key="badge"
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0, opacity: 0 }}
                transition={{ type: "spring", stiffness: 500, damping: 30 }}
                className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground leading-none"
              >
                {count > 99 ? "99+" : count}
              </motion.span>
            )}
          </AnimatePresence>
        </Button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[380px] p-0 bg-card border-border/60 shadow-2xl rounded-xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/50">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-primary" />
            <span className="font-heading text-sm font-semibold tracking-wide">Notifications</span>
            {count > 0 && (
              <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-primary/15 text-primary">
                {count}
              </span>
            )}
          </div>
          {count > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleMarkAll}
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1.5"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all read
            </Button>
          )}
        </div>

        {/* List */}
        <ScrollArea className="max-h-[420px]">
          {!notifications ? (
            // Loading skeleton
            <div className="p-3 space-y-2">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="flex gap-3 p-2 rounded-lg animate-pulse">
                  <div className="w-2 h-2 mt-1.5 rounded-full bg-muted shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3 bg-muted rounded w-3/4" />
                    <div className="h-2.5 bg-muted/60 rounded w-full" />
                    <div className="h-2 bg-muted/40 rounded w-1/3" />
                  </div>
                </div>
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center px-4">
              <Bell className="h-8 w-8 text-muted-foreground/30 mb-3" />
              <p className="text-sm text-muted-foreground font-medium">All clear, Commander</p>
              <p className="text-xs text-muted-foreground/60 mt-1">No notifications yet</p>
            </div>
          ) : (
            <div className="py-1">
              {notifications.map((n, idx) => {
                const level = (n.level ?? "info") as NotifLevel;
                const cfg = LEVEL_CONFIG[level] ?? LEVEL_CONFIG.info;
                const LevelIcon = cfg.icon;
                const isUnread = !n.read;
                const hasLink = Boolean(n.link);

                return (
                  <motion.div
                    key={n._id}
                    initial={{ opacity: 0, x: 8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: idx * 0.03, duration: 0.18 }}
                  >
                    <button
                      onClick={() => handleItem(n._id, n.read, n.link)}
                      className={cn(
                        "w-full text-left flex gap-3 px-4 py-3 transition-colors duration-150 group",
                        isUnread
                          ? "bg-muted/30 hover:bg-muted/50"
                          : "hover:bg-muted/20",
                        hasLink && "cursor-pointer",
                        !hasLink && "cursor-default",
                      )}
                      aria-label={`${n.title}${isUnread ? " (unread)" : ""}`}
                    >
                      {/* Unread dot + level icon */}
                      <div className="flex flex-col items-center gap-1 pt-0.5 shrink-0">
                        <span
                          className={cn(
                            "w-2 h-2 rounded-full shrink-0 transition-opacity",
                            isUnread ? cfg.dot : "bg-transparent",
                          )}
                        />
                        <LevelIcon
                          className={cn("h-3.5 w-3.5", cfg.color, "opacity-70")}
                        />
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0 space-y-0.5">
                        <p
                          className={cn(
                            "text-sm leading-snug truncate",
                            isUnread
                              ? "text-foreground font-medium"
                              : "text-muted-foreground",
                          )}
                        >
                          {n.title}
                        </p>
                        {n.body && (
                          <p className="text-xs text-muted-foreground/70 line-clamp-2 leading-relaxed">
                            {n.body}
                          </p>
                        )}
                        <p className="text-[11px] text-muted-foreground/50 uppercase tracking-wide mt-1">
                          {formatDistanceToNow(new Date(n.createdAt), {
                            addSuffix: true,
                          })}
                        </p>
                      </div>

                      {/* Arrow hint for linked items */}
                      {hasLink && (
                        <span className="text-muted-foreground/30 group-hover:text-muted-foreground/60 transition-colors text-xs self-center shrink-0">
                          →
                        </span>
                      )}
                    </button>
                    {idx < notifications.length - 1 && (
                      <Separator className="opacity-30" />
                    )}
                  </motion.div>
                );
              })}
            </div>
          )}
        </ScrollArea>

        {/* Footer */}
        {notifications && notifications.length > 0 && (
          <div className="border-t border-border/50 px-4 py-2.5 flex items-center justify-between">
            <span className="text-[11px] text-muted-foreground/50 uppercase tracking-wide">
              {notifications.length} total
            </span>
            <span className="text-[11px] text-muted-foreground/50 uppercase tracking-wide">
              Last 40
            </span>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
