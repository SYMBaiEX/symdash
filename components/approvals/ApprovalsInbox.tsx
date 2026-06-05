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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import {
  StatusBadge,
  type StatusKind,
} from "@/components/ui/status-badge";
import { EmptyState, SkeletonCard } from "@/components/common/states";
import { announce } from "@/lib/announce";
import {
  SPRING_BOUNCE,
  SPRING_SETTLE,
  TWEEN_EXIT,
  listContainer,
} from "@/lib/motion";

import {
  CheckCircle2,
  XCircle,
  ShieldAlert,
  AlertTriangle,
  Clock,
  Building2,
  Inbox,
  Loader2,
  CornerDownRight,
  Tag,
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
// Helpers — risk → color-independent status (color + shape + icon + label, §6)
// ---------------------------------------------------------------------------

/** Maps an approval's risk level onto a canonical StatusBadge kind. */
const RISK_STATUS: Record<string, { status: StatusKind; label: string }> = {
  low: { status: "active", label: "Low Risk" },
  medium: { status: "warning", label: "Medium Risk" },
  high: { status: "error", label: "High Risk" },
};

/** Left rail accent + ambient glow keyed off risk (luminance, not chrome hue). */
const RISK_RAIL: Record<string, string> = {
  low: "before:bg-[var(--color-status-running)]/55",
  medium: "before:bg-[var(--color-status-warning)]/55",
  high: "before:bg-destructive/60",
};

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
// ApprovalCard — SOLID row (never glass §3); risk/type as StatusBadge;
// approve = primary tactile + confirm pulse + announce(); reject = destructive
// with an inline reason. Success settles on SPRING_BOUNCE.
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
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const risk = RISK_STATUS[approval.riskLevel] ?? RISK_STATUS.medium;
  const busy = pendingDecision !== null;

  async function handleDecide(
    decision: "approved" | "rejected",
    note?: string,
  ) {
    if (pendingDecision) return;
    setError(null);
    setPendingDecision(decision);
    try {
      await decide({
        approvalId: approval._id,
        decision,
        ...(note && note.trim() ? { note: note.trim() } : {}),
      });
      const approved = decision === "approved";
      announce(
        approved
          ? `Approved: ${approval.title}. The agent will proceed.`
          : `Rejected: ${approval.title}. The task has been cancelled.`,
        "assertive",
      );
      toast.success(
        approved ? `Approved: ${approval.title}` : `Rejected: ${approval.title}`,
        {
          description: approved
            ? "The agent will proceed with the task."
            : "The task has been cancelled.",
          icon: approved ? (
            <CheckCircle2 className="size-4 text-[var(--chart-4)]" />
          ) : (
            <XCircle className="size-4 text-destructive" />
          ),
        },
      );
      // Row will animate out of the list (its query no longer returns it).
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      setError(message);
      announce(`Decision failed: ${message}`, "assertive");
      toast.error("Decision failed", { description: message });
      setPendingDecision(null);
    }
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97, transition: TWEEN_EXIT }}
      transition={pendingDecision ? SPRING_BOUNCE : SPRING_SETTLE}
      data-busy={busy || undefined}
      className={cn(
        // SOLID surface — rows are NEVER glass (§3). Luminance-ladder depth.
        "neu @container/approval group relative overflow-hidden rounded-2xl",
        "border border-white/[0.06] p-4",
        "transition-[border-color,transform] duration-200",
        "[transition-timing-function:var(--ease-standard)]",
        "motion-safe:hover:-translate-y-px hover:border-white/12",
        // Risk-keyed left accent rail (color + position, paired w/ StatusBadge).
        "before:absolute before:inset-y-3 before:left-0 before:w-[3px]",
        "before:rounded-full before:content-['']",
        RISK_RAIL[approval.riskLevel] ?? RISK_RAIL.medium,
      )}
    >
      <div className="pl-2.5">
        {/* Header row — title + risk status */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="truncate text-sm leading-tight font-semibold text-foreground">
              {approval.title}
            </p>
            {showCompany && approval.companyName ? (
              <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Building2 aria-hidden className="size-3 shrink-0" />
                <span className="truncate">{approval.companyName}</span>
              </span>
            ) : null}
          </div>
          <StatusBadge
            status={risk.status}
            label={risk.label}
            className="shrink-0"
          />
        </div>

        {/* Description */}
        <p className="mt-2.5 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
          {approval.description}
        </p>

        {/* Meta row — request type + timestamp */}
        <div className="mt-3 flex items-center gap-2">
          <span className="inline-flex h-5 items-center gap-1 rounded-[4px] border border-white/12 bg-white/[0.05] px-2 text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            <Tag aria-hidden className="size-2.5" />
            {approval.type}
          </span>
          <span className="flex items-center gap-1 font-mono text-[10px] tabular-nums text-muted-foreground/70">
            <Clock aria-hidden className="size-3" />
            {timeAgo(approval.requestedAt)}
          </span>
        </div>

        {/* Inline error (decision failed) — coral, never color-alone.
            Transform/opacity only; the row's `layout` prop handles reflow (§11). */}
        <AnimatePresence>
          {error ? (
            <motion.p
              key="card-error"
              layout="position"
              role="alert"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4, transition: TWEEN_EXIT }}
              className="mt-3 flex items-start gap-1.5 text-xs text-destructive"
            >
              <AlertTriangle aria-hidden className="mt-px size-3.5 shrink-0" />
              <span>{error}</span>
            </motion.p>
          ) : null}
        </AnimatePresence>

        {/* Reject-with-reason composer — transform/opacity only (§11). */}
        <AnimatePresence initial={false}>
          {rejecting ? (
            <motion.div
              key="reject-reason"
              layout="position"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6, transition: TWEEN_EXIT }}
              className="mt-3"
            >
              <label
                htmlFor={`reject-reason-${approval._id}`}
                className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase"
              >
                <CornerDownRight aria-hidden className="size-3" />
                Reason for rejection
              </label>
              <Textarea
                id={`reject-reason-${approval._id}`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={busy}
                placeholder="Why is this being rejected? (optional)"
                className="min-h-16 text-xs"
                autoFocus
              />
              <div className="mt-2.5 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setRejecting(false);
                    setReason("");
                  }}
                  className="min-h-9"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  aria-label={`Confirm rejection of ${approval.title}`}
                  onClick={() => handleDecide("rejected", reason)}
                  className="min-h-9"
                >
                  {pendingDecision === "rejected" ? (
                    <Loader2 aria-hidden className="size-3.5 animate-spin" />
                  ) : (
                    <XCircle aria-hidden className="size-3.5" />
                  )}
                  {pendingDecision === "rejected"
                    ? "Rejecting…"
                    : "Confirm reject"}
                </Button>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* Primary action row (hidden while composing a rejection) */}
        {!rejecting ? (
          <div className="mt-3.5 flex items-center justify-end gap-2 border-t border-white/[0.05] pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              aria-label={`Reject: ${approval.title}`}
              onClick={() => {
                setError(null);
                setRejecting(true);
              }}
              className="min-h-9 border-destructive/30 text-destructive hover:border-destructive/50 hover:bg-destructive/12 hover:text-destructive"
            >
              <XCircle aria-hidden className="size-3.5" />
              Reject
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy}
              aria-label={`Approve: ${approval.title}`}
              onClick={() => handleDecide("approved")}
              className="min-h-9"
            >
              {pendingDecision === "approved" ? (
                <Loader2 aria-hidden className="size-3.5 animate-spin" />
              ) : (
                <CheckCircle2 aria-hidden className="size-3.5" />
              )}
              {pendingDecision === "approved" ? "Approving…" : "Approve"}
            </Button>
          </div>
        ) : null}
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Loading — skeleton cards matching the row footprint (no layout shift, §8)
// ---------------------------------------------------------------------------

function ApprovalsLoading({ count = 3 }: { count?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="space-y-3"
    >
      <span className="sr-only">Loading approvals…</span>
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// List body — shared between the global Sheet and the inline company list.
// Handles loading / empty / populated with cross-fade + capped stagger.
// ---------------------------------------------------------------------------

function ApprovalsListBody({
  approvals,
  showCompany,
  emptyTitle,
  emptyDescription,
  loadingCount = 3,
}: {
  approvals: Approval[] | undefined;
  showCompany: boolean;
  emptyTitle: string;
  emptyDescription: string;
  loadingCount?: number;
}) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      {approvals === undefined ? (
        <motion.div
          key="loading"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: TWEEN_EXIT }}
        >
          <ApprovalsLoading count={loadingCount} />
        </motion.div>
      ) : approvals.length === 0 ? (
        <motion.div
          key="empty"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: TWEEN_EXIT }}
        >
          <EmptyState
            icon={Inbox}
            title={emptyTitle}
            description={emptyDescription}
          />
        </motion.div>
      ) : (
        <motion.div
          key="list"
          variants={listContainer}
          initial="initial"
          animate="animate"
          exit={{ opacity: 0, transition: TWEEN_EXIT }}
          className="space-y-3"
        >
          <AnimatePresence initial={false} mode="popLayout">
            {approvals.slice(0, 6).map((approval) => (
              <ApprovalCard
                key={approval._id}
                approval={approval}
                showCompany={showCompany}
              />
            ))}
          </AnimatePresence>
          {/* Cap stagger at 6 — render the remainder instantly (§4) */}
          {approvals.slice(6).map((approval) => (
            <ApprovalCard
              key={approval._id}
              approval={approval}
              showCompany={showCompany}
            />
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ---------------------------------------------------------------------------
// (1) ApprovalsInbox — global Sheet (slides in from the right / bottom on mobile)
// ---------------------------------------------------------------------------

export function ApprovalsInbox() {
  const open = useUIStore((s) => s.approvalsOpen);
  const setOpen = useUIStore((s) => s.setApprovalsOpen);

  const approvals = useQuery(api.approvals.listForViewer, {}) as
    | Approval[]
    | undefined;

  const count = approvals?.length ?? 0;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        side="right"
        className="w-full gap-0 p-0 sm:w-[480px] sm:max-w-[480px]"
        aria-describedby={undefined}
      >
        {/* Header */}
        <SheetHeader className="shrink-0 gap-1.5 px-5 pt-5 pb-4">
          <SheetTitle className="flex items-center gap-2.5 font-heading text-base">
            <span className="glass-inset flex size-8 shrink-0 items-center justify-center rounded-xl text-primary">
              <ShieldAlert aria-hidden className="size-4 text-glow" />
            </span>
            <span className="flex-1">Approvals Inbox</span>
            <AnimatePresence initial={false} mode="popLayout">
              {count > 0 ? (
                <motion.span
                  key={count}
                  initial={{ opacity: 0, scale: 0.6 }}
                  animate={{ opacity: 1, scale: 1, transition: SPRING_BOUNCE }}
                  exit={{ opacity: 0, scale: 0.6, transition: TWEEN_EXIT }}
                  aria-label={`${count} pending approval${count === 1 ? "" : "s"}`}
                  className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-primary/35 bg-primary/15 px-1.5 font-mono text-[11px] tabular-nums text-primary"
                >
                  {count}
                </motion.span>
              ) : null}
            </AnimatePresence>
          </SheetTitle>
          <SheetDescription className="text-xs">
            Review and decide on pending agent requests across all your
            companies.
          </SheetDescription>
        </SheetHeader>

        <Separator className="bg-white/[0.06]" />

        {/* Content — proper scroll container in a flex column (overflow + min-h-0) */}
        <ScrollArea className="min-h-0 flex-1">
          <div className="px-4 py-4 [padding-bottom:calc(1rem+env(safe-area-inset-bottom))]">
            <ApprovalsListBody
              approvals={approvals}
              showCompany
              emptyTitle="No approvals pending — all clear"
              emptyDescription="Agent requests that need your sign-off will appear here."
              loadingCount={3}
            />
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
  const approvals = useQuery(api.approvals.listPending, { companyId }) as
    | Approval[]
    | undefined;

  return (
    <ApprovalsListBody
      approvals={approvals}
      showCompany={false}
      emptyTitle="No approvals pending — all clear"
      emptyDescription="This company has no agent requests awaiting your decision."
      loadingCount={2}
    />
  );
}
