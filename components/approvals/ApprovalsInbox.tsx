"use client";

import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { motion, AnimatePresence } from "motion/react";
import { useUIStore } from "@/lib/store";
import { cn } from "@/lib/utils";

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ShieldAlert,
  ShieldCheck,
  Clock,
  Building2,
  Inbox,
} from "lucide-react";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Approval = {
  _id: Id<"approvals">;
  _creationTime: number;
  companyId: Id<"companies">;
  taskId?: Id<"tasks">;
  agentId?: Id<"agents">;
  type: string;
  title: string;
  description: string;
  riskLevel: string;
  status: string;
  requestedBy: string;
  requestedAt: number;
  companyName?: string;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const RISK_CONFIG: Record<
  string,
  { label: string; icon: React.ElementType; className: string }
> = {
  low: {
    label: "Low Risk",
    icon: ShieldCheck,
    className: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  },
  medium: {
    label: "Medium Risk",
    icon: AlertTriangle,
    className: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  },
  high: {
    label: "High Risk",
    icon: ShieldAlert,
    className: "bg-red-500/15 text-red-400 border-red-500/30",
  },
};

function RiskBadge({ level }: { level: string }) {
  const config = RISK_CONFIG[level] ?? RISK_CONFIG.medium;
  const Icon = config.icon;
  return (
    <Badge
      variant="outline"
      className={cn("gap-1 text-[10px] uppercase tracking-wide font-semibold border", config.className)}
    >
      <Icon className="w-3 h-3" />
      {config.label}
    </Badge>
  );
}

function TypeBadge({ type }: { type: string }) {
  return (
    <Badge
      variant="outline"
      className="text-[10px] uppercase tracking-wide font-medium border-border text-muted-foreground"
    >
      {type}
    </Badge>
  );
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// ---------------------------------------------------------------------------
// ApprovalCard — shared card used in both components
// ---------------------------------------------------------------------------

function ApprovalCard({
  approval,
  showCompany = false,
}: {
  approval: Approval;
  showCompany?: boolean;
}) {
  const decide = useMutation(api.approvals.decide);
  const [pendingDecision, setPendingDecision] = useState<
    "approved" | "rejected" | null
  >(null);

  async function handleDecide(decision: "approved" | "rejected") {
    if (pendingDecision) return;
    setPendingDecision(decision);
    try {
      await decide({ approvalId: approval._id, decision });
      toast.success(
        decision === "approved"
          ? `Approved: ${approval.title}`
          : `Rejected: ${approval.title}`,
        {
          description:
            decision === "approved"
              ? "The agent will proceed with the task."
              : "The task has been cancelled.",
          icon:
            decision === "approved" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <XCircle className="w-4 h-4 text-red-400" />
            ),
        },
      );
    } catch (err) {
      toast.error("Decision failed", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
      setPendingDecision(null);
    }
  }

  const busy = pendingDecision !== null;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.2 }}
      className="rounded-xl border border-border bg-card p-4 space-y-3 hover:border-border/80 transition-colors"
    >
      {/* Header row */}
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <p className="text-sm font-semibold leading-tight truncate">
            {approval.title}
          </p>
          {showCompany && approval.companyName && (
            <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Building2 className="w-3 h-3 shrink-0" />
              <span className="truncate">{approval.companyName}</span>
            </div>
          )}
        </div>
        <RiskBadge level={approval.riskLevel} />
      </div>

      {/* Description */}
      <p className="text-xs text-muted-foreground leading-relaxed line-clamp-3">
        {approval.description}
      </p>

      {/* Footer row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <TypeBadge type={approval.type} />
          <span className="flex items-center gap-1 text-[10px] text-muted-foreground/70">
            <Clock className="w-3 h-3" />
            {timeAgo(approval.requestedAt)}
          </span>
        </div>

        {/* Action buttons */}
        <div className="flex items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={() => handleDecide("rejected")}
            disabled={busy}
            aria-label={`Reject: ${approval.title}`}
            className={cn(
              "h-7 px-2.5 text-xs gap-1 border-red-500/30 text-red-400 hover:bg-red-500/10 hover:text-red-300 hover:border-red-400/50 transition-colors",
              pendingDecision === "rejected" && "opacity-50 cursor-not-allowed",
            )}
          >
            <XCircle className="w-3.5 h-3.5" />
            {pendingDecision === "rejected" ? "Rejecting…" : "Reject"}
          </Button>
          <Button
            size="sm"
            onClick={() => handleDecide("approved")}
            disabled={busy}
            aria-label={`Approve: ${approval.title}`}
            className={cn(
              "h-7 px-2.5 text-xs gap-1 bg-emerald-600/80 hover:bg-emerald-500 text-white border-0 transition-colors",
              pendingDecision === "approved" && "opacity-50 cursor-not-allowed",
            )}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {pendingDecision === "approved" ? "Approving…" : "Approve"}
          </Button>
        </div>
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

function EmptyState({ label = "No pending approvals" }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 gap-3 text-center">
      <div className="w-12 h-12 rounded-full bg-muted/40 flex items-center justify-center">
        <Inbox className="w-5 h-5 text-muted-foreground/50" />
      </div>
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// LoadingState
// ---------------------------------------------------------------------------

function LoadingSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-2 flex-1">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-4/5" />
          <div className="flex items-center justify-between">
            <div className="flex gap-2">
              <Skeleton className="h-5 w-16 rounded-full" />
              <Skeleton className="h-5 w-14 rounded-full" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-7 w-16 rounded-md" />
              <Skeleton className="h-7 w-18 rounded-md" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// (1) ApprovalsInbox — global Sheet
// ---------------------------------------------------------------------------

export function ApprovalsInbox() {
  const open = useUIStore((s) => s.approvalsOpen);
  const setOpen = useUIStore((s) => s.setApprovalsOpen);

  const approvals = useQuery(api.approvals.listForViewer, {});

  const count = approvals?.length ?? 0;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        side="right"
        className="w-full sm:w-[480px] sm:max-w-[480px] flex flex-col gap-0 p-0 bg-background border-border"
      >
        {/* Header */}
        <SheetHeader className="px-6 pt-6 pb-4 shrink-0">
          <div className="flex items-center justify-between">
            <SheetTitle className="font-heading text-base flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-amber-500/15 flex items-center justify-center border border-amber-500/30">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
              </div>
              Approvals Inbox
              {count > 0 && (
                <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/30 text-[10px] px-1.5">
                  {count}
                </Badge>
              )}
            </SheetTitle>
          </div>
          <SheetDescription className="text-xs text-muted-foreground">
            Review and decide on pending agent requests across all your
            companies.
          </SheetDescription>
        </SheetHeader>

        <Separator />

        {/* Content */}
        <ScrollArea className="flex-1 min-h-0">
          <div className="px-6 py-4">
            {approvals === undefined ? (
              <LoadingSkeleton count={3} />
            ) : approvals.length === 0 ? (
              <EmptyState label="All clear — no pending approvals." />
            ) : (
              <AnimatePresence initial={false} mode="popLayout">
                <div className="space-y-3">
                  {approvals.map((approval) => (
                    <ApprovalCard
                      key={approval._id}
                      approval={approval as Approval}
                      showCompany
                    />
                  ))}
                </div>
              </AnimatePresence>
            )}
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// (2) ApprovalsList — inline component for a specific company
// ---------------------------------------------------------------------------

export function ApprovalsList({ companyId }: { companyId: Id<"companies"> }) {
  const approvals = useQuery(api.approvals.listPending, { companyId });

  if (approvals === undefined) {
    return <LoadingSkeleton count={2} />;
  }

  if (approvals.length === 0) {
    return <EmptyState label="No pending approvals for this company." />;
  }

  return (
    <AnimatePresence initial={false} mode="popLayout">
      <div className="space-y-3">
        {approvals.map((approval) => (
          <ApprovalCard
            key={approval._id}
            approval={approval as Approval}
            showCompany={false}
          />
        ))}
      </div>
    </AnimatePresence>
  );
}
