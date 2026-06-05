"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import * as Lucide from "lucide-react";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { archetypeByKey } from "@/lib/catalog";
import { CreateCompanyWizard } from "@/components/company/CreateCompanyWizard";

// ---------------------------------------------------------------------------
// Money helpers
// ---------------------------------------------------------------------------

function formatMoney(cents: number): string {
  if (cents >= 100_000_00) return `$${(cents / 100_00_0).toFixed(0)}k`;
  if (cents >= 1_000_00) return `$${(cents / 100_000).toFixed(1)}k`;
  return `$${(cents / 100).toFixed(2)}`;
}

function formatCredits(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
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
// Status chip
// ---------------------------------------------------------------------------

const STATUS_CHIP: Record<string, { label: string; color: string }> = {
  active:   { label: "Active",   color: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" },
  paused:   { label: "Paused",   color: "bg-primary/15 text-primary border-primary/30" },
  archived: { label: "Archived", color: "bg-muted/60 text-muted-foreground border-border/60" },
  draft:    { label: "Draft",    color: "bg-accent/15 text-accent border-accent/30" },
};

// ---------------------------------------------------------------------------
// CompanyCard
// ---------------------------------------------------------------------------

interface CompanyCardProps {
  companyId: Id<"companies">;
}

function CompanyCard({ companyId }: CompanyCardProps) {
  const router = useRouter();
  const overview = useQuery(api.companies.getOverview, { companyId });
  const archetype = overview ? archetypeByKey(overview.archetype) : null;
  const ArchIcon = archetype ? ((Lucide as any)[archetype.icon] ?? Lucide.Building2) : Lucide.Building2;
  const chip = overview ? (STATUS_CHIP[overview.status] ?? STATUS_CHIP.active) : STATUS_CHIP.active;

  if (!overview) {
    return (
      <div className="glass-panel w-72 shrink-0 rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2.5">
          <Skeleton className="w-9 h-9 rounded-xl" />
          <div className="space-y-1.5 flex-1">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-20" />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-12 rounded-xl" />
        </div>
        <Skeleton className="h-3 w-full" />
      </div>
    );
  }

  const blockers = overview.blockedCount ?? 0;
  const pending  = overview.pendingApprovalCount ?? 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="w-72 shrink-0"
    >
      <div
        className={cn(
          "glass-panel specular group relative w-full rounded-2xl cursor-pointer",
          "hover:-translate-y-1 hover:shadow-[0_8px_32px_rgba(0,0,0,0.45),0_0_20px_rgba(var(--primary-rgb,251,191,36),0.12)]",
          "hover:ring-2 hover:ring-primary/35",
          "transition-all duration-200 ease-out",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        )}
        onClick={() => router.push(`/company/${companyId}`)}
        role="button"
        aria-label={`Open company: ${overview.name}`}
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && router.push(`/company/${companyId}`)}
      >
        {/* Warm top-edge alert stripe */}
        {(blockers > 0 || pending > 0) && (
          <div className="absolute top-0 left-0 right-0 h-0.5 rounded-t-2xl bg-gradient-to-r from-primary/60 via-primary to-primary/60" />
        )}

        <div className="p-4 pb-2">
          <div className="flex items-start justify-between gap-2">
            {/* Archetype icon chip + name */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-primary/10 ring-1 ring-primary/20 shrink-0">
                <ArchIcon className="w-4.5 h-4.5 text-primary" />
              </div>
              <div className="min-w-0">
                <p className="font-heading font-bold text-sm text-foreground truncate leading-tight">
                  {overview.name}
                </p>
                <p className="text-[10px] uppercase tracking-widest text-muted-foreground truncate mt-0.5">
                  {archetype?.name ?? overview.archetype}
                </p>
              </div>
            </div>
            <Badge className={cn("text-[10px] uppercase tracking-wide border shrink-0 px-1.5 py-0.5 rounded-full", chip.color)}>
              {chip.label}
            </Badge>
          </div>
        </div>

        <div className="px-4 pb-4 space-y-3">
          {/* Stats row */}
          <div className="grid grid-cols-3 gap-2">
            <StatPill
              icon={<Lucide.Users className="w-3 h-3" />}
              label="Agents"
              value={String(overview.agentCount ?? 0)}
            />
            <StatPill
              icon={<Lucide.ListTodo className="w-3 h-3" />}
              label="Active"
              value={String(overview.activeTaskCount ?? 0)}
              highlight={(overview.activeTaskCount ?? 0) > 0}
            />
            <StatPill
              icon={<Lucide.DollarSign className="w-3 h-3" />}
              label="Revenue"
              value={formatMoney(overview.revenueCents ?? 0)}
              highlight={(overview.revenueCents ?? 0) > 0}
            />
          </div>

          {/* Credits + alert row */}
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <Lucide.Coins className="w-3 h-3 text-primary/70" />
              <span className="text-primary font-semibold">{formatCredits(overview.internalCurrency ?? 0)}</span>
              <span className="text-muted-foreground/60">credits</span>
            </span>
            {pending > 0 && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="flex items-center gap-1 text-primary font-medium cursor-default">
                    <Lucide.Clock className="w-3 h-3" />
                    {pending} pending
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">
                  <p>{pending} approval{pending !== 1 ? "s" : ""} need your review</p>
                </TooltipContent>
              </Tooltip>
            )}
            {blockers > 0 && pending === 0 && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="flex items-center gap-1 text-destructive font-medium cursor-default">
                    <Lucide.AlertTriangle className="w-3 h-3" />
                    {blockers} blocked
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">
                  <p>{blockers} task{blockers !== 1 ? "s" : ""} are blocked</p>
                </TooltipContent>
              </Tooltip>
            )}
          </div>

          {/* Footer action hint */}
          <div className="flex items-center justify-between pt-0.5">
            <span className="text-[10px] uppercase tracking-widest text-muted-foreground/40 font-medium">
              Open command deck
            </span>
            <Lucide.ChevronRight className="w-3.5 h-3.5 text-muted-foreground/30 group-hover:text-primary/70 transition-colors" />
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function StatPill({
  icon, label, value, highlight = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div className="glass-inset flex flex-col items-center gap-0.5 rounded-xl px-2 py-2">
      <span className={cn(
        "font-heading text-sm font-bold leading-none",
        highlight ? "text-primary text-glow" : "text-foreground/90"
      )}>
        {value}
      </span>
      <span className="flex items-center gap-0.5 text-[9px] uppercase tracking-widest text-muted-foreground/60 mt-0.5">
        {icon}
        {label}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ApprovalRow
// ---------------------------------------------------------------------------

interface ApprovalRowProps {
  approval: {
    _id: Id<"approvals">;
    title?: string;
    description?: string;
    companyName?: string;
    agentName?: string;
    riskLevel?: string;
    _creationTime: number;
  };
}

function ApprovalRow({ approval }: ApprovalRowProps) {
  const decide = useMutation(api.approvals.decide);
  const [deciding, setDeciding] = useState<"approved" | "rejected" | null>(null);

  async function handleDecide(decision: "approved" | "rejected") {
    setDeciding(decision);
    try {
      await decide({ approvalId: approval._id, decision });
      toast.success(decision === "approved" ? "Approved — agent proceeding." : "Rejected — agent notified.", {
        icon: decision === "approved" ? "✅" : "🚫",
      });
    } catch (err: any) {
      toast.error("Decision failed: " + (err?.message ?? "Unknown error"));
      setDeciding(null);
    }
  }

  const riskColor =
    approval.riskLevel === "high"   ? "text-destructive"
    : approval.riskLevel === "medium" ? "text-primary"
    : "text-emerald-400";

  return (
    <motion.div
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 8 }}
      transition={{ duration: 0.2 }}
      className={cn(
        "glass-panel flex items-start justify-between gap-3 p-3.5 rounded-xl",
        "hover:ring-1 hover:ring-primary/25 transition-all duration-150"
      )}
    >
      <div className="flex items-start gap-3 min-w-0">
        {/* Badge icon chip */}
        <div className="mt-0.5 flex items-center justify-center w-8 h-8 rounded-xl bg-primary/10 ring-1 ring-primary/20 shrink-0">
          <Lucide.BadgeCheck className="w-4 h-4 text-primary" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground leading-tight truncate">
            {approval.title ?? "Approval request"}
          </p>
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            {approval.companyName && (
              <span className="text-xs text-muted-foreground">{approval.companyName}</span>
            )}
            {approval.agentName && (
              <>
                <span className="text-muted-foreground/30">·</span>
                <span className="text-xs text-muted-foreground">{approval.agentName}</span>
              </>
            )}
            {approval.riskLevel && (
              <>
                <span className="text-muted-foreground/30">·</span>
                <span className={cn("text-[10px] uppercase tracking-widest font-semibold", riskColor)}>
                  {approval.riskLevel} risk
                </span>
              </>
            )}
            <span className="text-muted-foreground/30">·</span>
            <span className="text-xs text-muted-foreground/50">{timeAgo(approval._creationTime)}</span>
          </div>
          {approval.description && (
            <p className="text-xs text-muted-foreground/60 mt-1 line-clamp-2 leading-relaxed">
              {approval.description}
            </p>
          )}
        </div>
      </div>

      {/* Tactile Reject / Approve buttons */}
      <div className="flex items-center gap-2 shrink-0 mt-0.5">
        <button
          className={cn(
            "neu tactile h-8 w-8 rounded-xl flex items-center justify-center shrink-0",
            "text-destructive hover:text-destructive/80 hover:bg-destructive/10",
            "ring-1 ring-destructive/30 hover:ring-destructive/50",
            "transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/50",
            deciding !== null && "opacity-50 cursor-not-allowed"
          )}
          onClick={() => handleDecide("rejected")}
          disabled={deciding !== null}
          aria-label="Reject approval"
        >
          {deciding === "rejected" ? (
            <Lucide.Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Lucide.X className="w-3.5 h-3.5" />
          )}
        </button>
        <button
          className={cn(
            "neu tactile h-8 px-3 rounded-xl flex items-center gap-1.5 shrink-0",
            "text-primary hover:text-primary/80 bg-primary/10 hover:bg-primary/15",
            "ring-1 ring-primary/30 hover:ring-primary/50",
            "transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
            deciding !== null && "opacity-50 cursor-not-allowed"
          )}
          onClick={() => handleDecide("approved")}
          disabled={deciding !== null}
          aria-label="Approve approval"
        >
          {deciding === "approved" ? (
            <Lucide.Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <>
              <Lucide.Check className="w-3.5 h-3.5" />
              <span className="text-xs font-semibold">Approve</span>
            </>
          )}
        </button>
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// NotificationRow
// ---------------------------------------------------------------------------

const NOTIF_ICON: Record<string, { icon: keyof typeof Lucide; color: string }> = {
  task_complete:    { icon: "CheckCircle2",   color: "text-emerald-400" },
  task_failed:      { icon: "XCircle",        color: "text-destructive" },
  agent_blocked:    { icon: "AlertTriangle",  color: "text-primary" },
  approval_needed:  { icon: "Clock",          color: "text-primary" },
  artifact_created: { icon: "FileText",       color: "text-accent" },
  agent_hired:      { icon: "UserCheck",      color: "text-accent" },
  budget_warning:   { icon: "TrendingDown",   color: "text-destructive" },
  default:          { icon: "Bell",           color: "text-muted-foreground" },
};

function NotificationRow({ notif }: { notif: any }) {
  const meta = NOTIF_ICON[notif.kind ?? "default"] ?? NOTIF_ICON.default;
  const Icon = (Lucide as any)[meta.icon] ?? Lucide.Bell;

  return (
    <div className="flex items-start gap-3 py-3 px-1 group">
      {/* Level dot */}
      <div className={cn(
        "mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ring-1",
        meta.color === "text-emerald-400"   ? "bg-emerald-400/70 ring-emerald-400/30" :
        meta.color === "text-destructive"   ? "bg-destructive/70 ring-destructive/30" :
        meta.color === "text-primary"       ? "bg-primary/70 ring-primary/30" :
        meta.color === "text-accent"        ? "bg-accent/70 ring-accent/30" :
        "bg-muted-foreground/40 ring-muted-foreground/20"
      )} />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-foreground/80 leading-snug">{notif.message ?? notif.title ?? "Activity"}</p>
        <div className="flex items-center gap-2 mt-0.5">
          {notif.companyName && (
            <span className="text-[10px] text-muted-foreground/50 uppercase tracking-widest">
              {notif.companyName}
            </span>
          )}
          <span className="text-xs text-muted-foreground/40">{timeAgo(notif._creationTime)}</span>
        </div>
      </div>
      {!notif.read && (
        <div className="mt-2 w-1.5 h-1.5 rounded-full bg-primary ring-glow shrink-0" aria-label="Unread" />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

function EmptyState({ onNew }: { onNew: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.4 }}
      className="flex flex-col items-center justify-center py-20 text-center"
    >
      <div className="relative mb-6">
        <div className="glass-panel specular w-20 h-20 rounded-2xl flex items-center justify-center">
          <Lucide.Rocket className="w-9 h-9 text-primary text-glow" />
        </div>
        <div className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-accent/20 ring-1 ring-accent/30 flex items-center justify-center">
          <Lucide.Sparkles className="w-3 h-3 text-accent" />
        </div>
      </div>
      <h2 className="font-heading text-2xl font-bold text-foreground mb-2 text-glow">
        Your command deck is empty
      </h2>
      <p className="text-sm text-muted-foreground max-w-xs leading-relaxed mb-6">
        Launch your first AI company. Pick an archetype, set a goal, and watch your agent crew get to work.
      </p>
      <Button
        onClick={onNew}
        className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90 ring-glow tactile"
      >
        <Lucide.Plus className="w-4 h-4" />
        Launch first company
      </Button>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// NewCompanyTile
// ---------------------------------------------------------------------------

function NewCompanyTile({ onClick }: { onClick: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.06 }}
      className="w-72 shrink-0"
    >
      <button
        onClick={onClick}
        aria-label="Create new company"
        className={cn(
          "w-full min-h-[200px] rounded-2xl border-2 border-dashed border-border/40",
          "neu-inset",
          "hover:border-primary/40 hover:bg-primary/5",
          "transition-all duration-200 cursor-pointer",
          "flex flex-col items-center justify-center gap-3 p-6",
          "group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        )}
      >
        <div className={cn(
          "w-11 h-11 rounded-2xl border-2 border-dashed border-border/50",
          "group-hover:border-primary/50 group-hover:bg-primary/10",
          "flex items-center justify-center transition-all duration-200"
        )}>
          <Lucide.Plus className="w-5 h-5 text-muted-foreground/50 group-hover:text-primary transition-colors" />
        </div>
        <div className="text-center">
          <p className="text-sm font-semibold text-muted-foreground group-hover:text-foreground/80 transition-colors">
            New company
          </p>
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground/40 mt-1">
            Launch a new AI crew
          </p>
        </div>
      </button>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// CommandCenter (main export)
// ---------------------------------------------------------------------------

export function CommandCenter() {
  const router = useRouter();
  const [wizardOpen, setWizardOpen] = useState(false);

  const viewer = useQuery(api.users.viewer);
  const workspaceId = viewer?.activeWorkspaceId;

  const companies = useQuery(
    api.companies.list,
    workspaceId ? { workspaceId } : "skip"
  );

  const approvals = useQuery(api.approvals.listForViewer, { limit: 10 });
  const notifications = useQuery(api.notifications.listForViewer, { limit: 20 });

  const isLoading = viewer === undefined || companies === undefined;

  function handleCompanyCreated(companyId: Id<"companies">) {
    setWizardOpen(false);
    router.push(`/company/${companyId}`);
  }

  return (
    <div className="flex flex-col min-h-full">
      {/* ── Hero header ── */}
      <div className="relative px-8 pt-10 pb-8 overflow-hidden">
        {/* Warm starfield ambiance */}
        <div className="absolute inset-0 bg-starfield pointer-events-none opacity-40" />
        {/* Brushed chrome underlay */}
        <div className="absolute inset-0 brushed opacity-20 pointer-events-none" />

        <div className="relative">
          <div className="flex items-start justify-between gap-4">
            <div>
              {/* Wordmark row */}
              <div className="flex items-center gap-2.5 mb-2">
                <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-primary/10 ring-1 ring-primary/25">
                  <Lucide.Satellite className="w-4.5 h-4.5 text-primary" />
                </div>
                <span className="text-[10px] uppercase tracking-[0.2em] text-primary/60 font-semibold">
                  Space Case
                </span>
              </div>
              {/* Big title */}
              <h1 className="font-heading text-4xl font-black text-foreground text-glow leading-none">
                Command Center
              </h1>
              <p className="text-sm text-muted-foreground mt-2 max-w-lg leading-relaxed">
                Your fleet of AI companies, live and in motion. Each crew has a mission — watch them work.
              </p>
            </div>

            {/* New company CTA */}
            <Button
              onClick={() => setWizardOpen(true)}
              className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90 ring-glow tactile shrink-0"
            >
              <Lucide.Plus className="w-4 h-4" />
              New company
            </Button>
          </div>

          {/* Summary chips */}
          {!isLoading && companies && companies.length > 0 && (
            <div className="flex items-center gap-2.5 mt-6 flex-wrap">
              <SummaryChip
                icon={<Lucide.Building2 className="w-3.5 h-3.5" />}
                value={companies.length}
                label="companies"
              />
              {approvals && approvals.length > 0 && (
                <SummaryChip
                  icon={<Lucide.Clock className="w-3.5 h-3.5" />}
                  value={approvals.length}
                  label="pending approvals"
                  highlight
                />
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 px-8 pb-12 space-y-10">
        {/* ── Company tiles ── */}
        <section aria-label="Your companies">
          {isLoading ? (
            <div className="flex gap-4 overflow-x-auto pb-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="glass-panel w-72 shrink-0 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center gap-2.5">
                    <Skeleton className="w-9 h-9 rounded-xl" />
                    <div className="space-y-1.5 flex-1">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-20" />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <Skeleton className="h-12 rounded-xl" />
                    <Skeleton className="h-12 rounded-xl" />
                    <Skeleton className="h-12 rounded-xl" />
                  </div>
                  <Skeleton className="h-3 w-full" />
                </div>
              ))}
            </div>
          ) : companies && companies.length === 0 ? (
            <EmptyState onNew={() => setWizardOpen(true)} />
          ) : (
            <div className="flex gap-4 overflow-x-auto pb-3 -mx-1 px-1">
              {companies?.map((company) => (
                <CompanyCard key={company._id} companyId={company._id} />
              ))}
              <NewCompanyTile onClick={() => setWizardOpen(true)} />
            </div>
          )}
        </section>

        {/* ── Needs your approval ── */}
        {approvals && approvals.length > 0 && (
          <section aria-label="Pending approvals">
            <SectionHeader
              icon={
                <div className="flex items-center justify-center w-6 h-6 rounded-lg bg-primary/10 ring-1 ring-primary/20">
                  <Lucide.BadgeCheck className="w-3.5 h-3.5 text-primary" />
                </div>
              }
              title="Needs your approval"
              count={approvals.length}
              countColor="bg-primary/15 text-primary border-primary/30"
            />
            <div className="mt-3 space-y-2">
              <AnimatePresence initial={false}>
                {approvals.map((approval: any) => (
                  <ApprovalRow key={approval._id} approval={approval} />
                ))}
              </AnimatePresence>
            </div>
          </section>
        )}

        {/* ── Recent activity ── */}
        <section aria-label="Recent activity">
          <SectionHeader
            icon={
              <div className="flex items-center justify-center w-6 h-6 rounded-lg bg-accent/10 ring-1 ring-accent/20">
                <Lucide.Activity className="w-3.5 h-3.5 text-accent" />
              </div>
            }
            title="Recent activity"
          />
          <div className="mt-3 glass-panel rounded-2xl overflow-hidden">
            {notifications === undefined ? (
              <div className="p-4 space-y-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton className="w-2 h-2 rounded-full" />
                    <Skeleton className="h-3 flex-1" />
                    <Skeleton className="h-3 w-12" />
                  </div>
                ))}
              </div>
            ) : notifications.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-12 text-center">
                <Lucide.Inbox className="w-8 h-8 text-muted-foreground/20" />
                <p className="text-sm text-muted-foreground/50">No activity yet — agents are standing by.</p>
              </div>
            ) : (
              <ScrollArea className="max-h-80">
                <div className="divide-y divide-border/30 px-4">
                  {notifications.map((notif: any, idx: number) => (
                    <NotificationRow key={notif._id ?? idx} notif={notif} />
                  ))}
                </div>
              </ScrollArea>
            )}
          </div>
        </section>
      </div>

      {/* Company creation wizard */}
      {workspaceId && (
        <CreateCompanyWizard
          workspaceId={workspaceId}
          open={wizardOpen}
          onOpenChange={setWizardOpen}
          onCreated={handleCompanyCreated}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared small UI helpers
// ---------------------------------------------------------------------------

function SectionHeader({
  icon,
  title,
  count,
  countColor,
}: {
  icon: React.ReactNode;
  title: string;
  count?: number;
  countColor?: string;
}) {
  return (
    <div className="flex items-center gap-2.5">
      {icon}
      <h2 className="font-heading text-xs font-bold text-foreground uppercase tracking-[0.15em]">
        {title}
      </h2>
      {count !== undefined && (
        <Badge className={cn("text-[10px] border px-1.5 py-0.5 rounded-full", countColor)}>
          {count}
        </Badge>
      )}
      <Separator className="flex-1 ml-1 opacity-40" />
    </div>
  );
}

function SummaryChip({
  icon,
  value,
  label,
  highlight = false,
}: {
  icon: React.ReactNode;
  value: number;
  label: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium",
        highlight
          ? "bg-primary/10 border-primary/25 text-primary ring-glow"
          : "glass-inset border-border/40 text-muted-foreground"
      )}
    >
      {icon}
      <span className="font-bold">{value}</span>
      <span className="opacity-70">{label}</span>
    </div>
  );
}
