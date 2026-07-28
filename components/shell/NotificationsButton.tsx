"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

import { Bell, CheckCheck, Info, CheckCircle2, AlertTriangle, XCircle, ClipboardCheck, ArrowRight } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-media-query";
import { RelativeTime } from "@/components/common/RelativeTime";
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
    color: "text-primary",
    dot: "bg-primary",
  },
  success: {
    icon: CheckCircle2,
    color: "text-emerald-400",
    dot: "bg-emerald-400",
  },
  warning: {
    icon: AlertTriangle,
    color: "text-primary",
    dot: "bg-primary",
  },
  error: {
    icon: XCircle,
    color: "text-destructive",
    dot: "bg-destructive",
  },
  approval: {
    icon: ClipboardCheck,
    color: "text-accent",
    dot: "bg-accent",
  },
};

// ---------------------------------------------------------------------------
// NotificationsButton
// ---------------------------------------------------------------------------

export function NotificationsButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const unreadCount = useQuery(api.notifications.unreadCount);
  const notifications = useQuery(api.notifications.listForViewer, { limit: 40 });

  const markRead = useMutation(api.notifications.markRead);
  const markAllRead = useMutation(api.notifications.markAllRead);

  const count = unreadCount ?? 0;

  const handleItem = useCallback(
    (id: Id<"notifications">, read: boolean, link?: string) => {
      if (!read) {
        void markRead({ notificationId: id }).catch(() => {
          // Reading the destination should not be blocked by a best-effort
          // read-receipt failure.
        });
      }
      if (link) {
        setOpen(false);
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

  const isMobile = useIsMobile();

  // Bell trigger chip — shared between Popover (desktop) and Sheet (mobile).
  const trigger = (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`Notifications${count > 0 ? ` (${count} unread)` : ""}`}
      className={cn(
        "relative h-11 w-11 rounded-xl transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 motion-reduce:transform-none motion-reduce:transition-none lg:h-9 lg:w-9",
        count > 0
          ? "neu text-primary ring-1 ring-primary/30"
          : "text-muted-foreground hover:text-primary hover:bg-primary/10",
      )}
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
            className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 flex items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground leading-none ring-2 ring-background shadow-[0_0_8px_1px_rgba(var(--primary)/0.5)]"
          >
            {count > 99 ? "99+" : count}
          </motion.span>
        )}
      </AnimatePresence>
    </Button>
  );

  // Header + list + footer — shared inner panel. `listClassName` lets the
  // Popover bound the list height while the Sheet lets it fill flex space.
  const panel = (listClassName: string) => (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border/40 bg-muted/10 shrink-0">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/25">
            <Bell className="h-3.5 w-3.5 text-primary" />
          </span>
          <span className="font-heading text-sm font-semibold tracking-wide">Notifications</span>
          {count > 0 && (
            <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-primary/15 text-primary ring-1 ring-primary/25">
              {count}
            </span>
          )}
        </div>
        {count > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleMarkAll}
            className="h-9 sm:h-7 px-2 text-xs text-muted-foreground hover:text-primary hover:bg-primary/10 gap-1.5 rounded-lg transition-all duration-150"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Mark all read
          </Button>
        )}
      </div>

      {/* List */}
      <div
        className={cn(
          "min-h-0 overflow-y-auto overscroll-contain touch-pan-y",
          listClassName,
        )}
        aria-busy={!notifications}
        onWheel={(event) => event.stopPropagation()}
      >
        {!notifications ? (
            // Loading skeleton
            <div className="p-3 space-y-2">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="flex gap-3 p-2 rounded-xl animate-pulse">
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
              <div className="flex h-14 w-14 items-center justify-center rounded-3xl bg-muted/20 border border-border/30 mb-3">
                <Bell className="h-6 w-6 text-muted-foreground/30" />
              </div>
              <p className="text-sm text-muted-foreground font-medium">All clear, Commander</p>
              <p className="text-xs text-muted-foreground/60 mt-1">No notifications yet</p>
            </div>
          ) : (
            <div className="py-1 px-2 space-y-1">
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
                      type="button"
                      onClick={() => handleItem(n._id, n.read, n.link)}
                      className={cn(
                        "group flex w-full gap-3 rounded-xl px-3 py-2.5 text-left transition-all duration-150 motion-reduce:transition-none",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isUnread
                          ? "glass-inset border border-primary/10 hover:border-primary/20"
                          : "hover:bg-muted/30",
                        hasLink && "cursor-pointer",
                        !hasLink && "cursor-default",
                      )}
                      aria-label={`${n.title}${isUnread ? " (unread)" : ""}`}
                    >
                      {/* Unread dot + level icon */}
                      <div className="flex flex-col items-center gap-1 pt-0.5 shrink-0">
                        <span
                          className={cn(
                            "w-1.5 h-1.5 rounded-full shrink-0 transition-opacity",
                            isUnread ? `${cfg.dot} shadow-[0_0_4px_1px_currentColor]` : "bg-transparent",
                          )}
                        />
                        <LevelIcon
                          className={cn("h-3.5 w-3.5", cfg.color, "opacity-80")}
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
                        <RelativeTime
                          value={n.createdAt}
                          className="text-[10px] text-muted-foreground/50 uppercase tracking-widest mt-1"
                        />
                      </div>

                      {/* Arrow hint for linked items */}
                      {hasLink && (
                        <span className="text-muted-foreground/30 group-hover:text-primary/60 transition-colors text-xs self-center shrink-0">
                          →
                        </span>
                      )}
                    </button>
                    {idx < notifications.length - 1 && (
                      <Separator className="opacity-10 my-0.5" />
                    )}
                  </motion.div>
                );
              })}
            </div>
          )}
      </div>

      {/* Footer */}
      <div className="border-t border-border/40 bg-muted/10 px-4 py-2.5 flex items-center justify-between shrink-0">
        <span className="text-[10px] text-muted-foreground/50 uppercase tracking-widest">
          {notifications ? `${notifications.length} shown` : "Loading…"}
        </span>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            router.push("/notifications");
          }}
          className="flex items-center gap-1 text-[10px] text-muted-foreground/60 uppercase tracking-widest hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          aria-label="See all notifications"
        >
          See all
          <ArrowRight className="h-2.5 w-2.5" aria-hidden />
        </button>
      </div>
    </div>
  );

  // Mobile (<768px): bottom Sheet, mirroring the Inspector pattern. The list
  // fills the remaining flex space instead of using a fixed max-height.
  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>{trigger}</SheetTrigger>
        <SheetContent
          side="bottom"
          className="p-0 glass-panel h-[80dvh] max-h-[80dvh] rounded-t-3xl flex flex-col"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Notifications</SheetTitle>
          </SheetHeader>
          {panel("flex-1 min-h-0")}
        </SheetContent>
      </Sheet>
    );
  }

  // Desktop (≥768px): anchored Popover with a viewport-safe width + list height.
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={8}
        data-no-drag
        className="pointer-events-auto isolate z-[var(--z-toast)] w-[min(380px,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border-primary/20 p-0 shadow-2xl"
      >
        {panel("max-h-[min(420px,60vh)]")}
      </PopoverContent>
    </Popover>
  );
}
