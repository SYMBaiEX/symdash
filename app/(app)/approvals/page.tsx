"use client";

/**
 * /approvals — full-page approvals inbox.
 *
 * Renders the ApprovalsListBody and ApprovalCard primitives from
 * components/approvals/ApprovalsInbox.tsx in a standalone page layout,
 * without the Sheet wrapper. The Sheet-based global overlay (ApprovalsInbox)
 * continues to work exactly as before — this page is additive only.
 */

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ShieldAlert } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

import { ScrollArea } from "@/components/ui/scroll-area";
import { EmptyState, SkeletonCard } from "@/components/common/states";
import { cn } from "@/lib/utils";
import { TWEEN_EXIT, SPRING_SETTLE, SPRING_BOUNCE, listContainer } from "@/lib/motion";
import { useState } from "react";
import { useMutation } from "convex/react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge, type StatusKind } from "@/components/ui/status-badge";
import { announce } from "@/lib/announce";
import { toast } from "sonner";
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Building2,
  Inbox,
  Loader2,
  CornerDownRight,
  Tag,
} from "lucide-react";

// ---------------------------------------------------------------------------
// Types (matches ApprovalsInbox)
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

const RISK_STATUS: Record<string, { status: StatusKind; label: string }> = {
  low: { status: "active", label: "Low Risk" },
  medium: { status: "warning", label: "Medium Risk" },
  high: { status: "error", label: "High Risk" },
};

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
// ApprovalCard (inlined — identical to the one in ApprovalsInbox)
// ---------------------------------------------------------------------------

function ApprovalCard({
  approval,
  showCompany = false,
}: {
  approval: Approval;
  showCompany?: boolean;
}) {
  const decide = useMutation(api.approvals.decide);
  const [pendingDecision, setPendingDecision] = useState<"approved" | "rejected" | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const risk = RISK_STATUS[approval.riskLevel] ?? RISK_STATUS.medium;
  const busy = pendingDecision !== null;

  async function handleDecide(decision: "approved" | "rejected", note?: string) {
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
        "neu @container/approval group relative overflow-hidden rounded-2xl",
        "border border-white/[0.06] p-4",
        "transition-[border-color,transform] duration-200",
        "[transition-timing-function:var(--ease-standard)]",
        "motion-safe:hover:-translate-y-px hover:border-white/12",
        "before:absolute before:inset-y-3 before:left-0 before:w-[3px]",
        "before:rounded-full before:content-['']",
        RISK_RAIL[approval.riskLevel] ?? RISK_RAIL.medium,
      )}
    >
      <div className="pl-2.5">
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
          <StatusBadge status={risk.status} label={risk.label} className="shrink-0" />
        </div>

        <p className="mt-2.5 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
          {approval.description}
        </p>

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
                  onClick={() => { setRejecting(false); setReason(""); }}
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
                  {pendingDecision === "rejected" ? "Rejecting…" : "Confirm reject"}
                </Button>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {!rejecting ? (
          <div className="mt-3.5 flex items-center justify-end gap-2 border-t border-white/[0.05] pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              aria-label={`Reject: ${approval.title}`}
              onClick={() => { setError(null); setRejecting(true); }}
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
// Page
// ---------------------------------------------------------------------------

export default function ApprovalsPage() {
  const approvals = useQuery(api.approvals.listForViewer, {}) as Approval[] | undefined;
  const count = approvals?.length ?? 0;

  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      {/* ── Header ── */}
      <header className="flex h-13 shrink-0 items-center gap-3 border-b border-border/60 px-4 sm:px-5">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          <ShieldAlert className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-heading text-sm font-semibold leading-tight tracking-tight text-foreground sm:text-base">
            Approvals Inbox
          </h1>
          <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            {approvals === undefined
              ? "Loading…"
              : count > 0
                ? `${count} pending decision${count === 1 ? "" : "s"}`
                : "All clear"}
          </p>
        </div>

        {/* Live count badge */}
        <AnimatePresence initial={false} mode="popLayout">
          {count > 0 ? (
            <motion.span
              key={count}
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1, transition: SPRING_BOUNCE }}
              exit={{ opacity: 0, scale: 0.6, transition: TWEEN_EXIT }}
              aria-label={`${count} pending`}
              className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-primary/35 bg-primary/15 px-1.5 font-mono text-[11px] tabular-nums text-primary shrink-0"
            >
              {count}
            </motion.span>
          ) : null}
        </AnimatePresence>
      </header>

      {/* ── Body ── */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-4 py-4 [padding-bottom:calc(1rem+env(safe-area-inset-bottom))]">
          <AnimatePresence mode="wait" initial={false}>
            {approvals === undefined ? (
              <motion.div
                key="loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: TWEEN_EXIT }}
                role="status"
                aria-busy="true"
                aria-live="polite"
                className="space-y-3"
              >
                <span className="sr-only">Loading approvals…</span>
                {Array.from({ length: 3 }).map((_, i) => (
                  <SkeletonCard key={i} />
                ))}
              </motion.div>
            ) : count === 0 ? (
              <motion.div
                key="empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: TWEEN_EXIT }}
              >
                <EmptyState
                  icon={Inbox}
                  title="No approvals pending — all clear"
                  description="Agent requests that need your sign-off will appear here. Stand by."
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
                      showCompany
                    />
                  ))}
                </AnimatePresence>
                {approvals.slice(6).map((approval) => (
                  <ApprovalCard
                    key={approval._id}
                    approval={approval}
                    showCompany
                  />
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </ScrollArea>
    </section>
  );
}
