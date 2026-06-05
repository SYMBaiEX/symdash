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
  paused:   { label: "Paused",   color: "bg-amber-500/15 text-amber-400 border-amber-500/30" },
  archived: { label: "Archived", color: "bg-slate-500/15 text-slate-400 border-slate-500/30" },
  draft:    { label: "Draft",    color: "bg-violet-500/15 text-violet-400 border-violet-500/30" },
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
      <Card className="w-72 shrink-0 bg-card border-border rounded-xl">
        <CardHeader className="pb-3">
          <Skeleton className="h-5 w-36 mb-2" />
          <Skeleton className="h-3 w-24" />
        </CardHeader>
        <CardContent className="space-y-2">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-3/4" />
          <div className="flex gap-2 pt-2">
            <Skeleton className="h-7 w-20" />
            <Skeleton className="h-7 w-20" />
          </div>
        </CardContent>
      </Card>
    );
  }

  const blockers = overview.blockedCount ?? 0;
  const pending  = overview.pendingApprovalCount ?? 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      className="w-72 shrink-0"
    >
      <Card
        className={cn(
          "group relative w-full bg-card border-border rounded-xl cursor-pointer",
          "hover:border-primary/40 hover:shadow-[0_0_18px_rgba(251,191,36,0.08)] transition-all duration-200"
        )}
        onClick={() => router.push(`/company/${companyId}`)}
        role="button"
        aria-label={`Open company: ${overview.name}`}
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && router.push(`/company/${companyId}`)}
      >
        {/* Blocker/approval warning stripe */}
        {(blockers > 0 || pending > 0) && (
          <div className="absolute top-0 left-0 right-0 h-0.5 rounded-t-xl bg-gradient-to-r from-amber-400/70 via-orange-400/70 to-amber-400/70" />
        )}

        <CardHeader className="pb-2 pt-4 px-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="flex items-center justify-center w-8 h-8 rounded-lg shrink-0"
                style={{ background: `${(archetype as any)?.accentColor ?? "#1e293b"}22`, border: "1px solid rgba(255,255,255,0.07)" }}
              >
                <ArchIcon className="w-4 h-4 text-primary" />
              </div>
              <div className="min-w-0">
                <p className="font-heading font-semibold text-sm text-foreground truncate leading-tight">
                  {overview.name}
                </p>
                <p className="text-xs text-muted-foreground truncate">{archetype?.name ?? overview.archetype}</p>
              </div>
            </div>
            <Badge className={cn("text-[10px] uppercase tracking-wide border shrink-0 px-1.5 py-0.5", chip.color)}>
              {chip.label}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="px-4 pb-4 space-y-3">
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

          {/* Credits row */}
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <Lucide.Coins className="w-3 h-3 text-primary/70" />
              <span className="text-primary/80 font-medium">{formatCredits(overview.internalCurrency ?? 0)}</span>
              <span>credits</span>
            </span>
            {pending > 0 && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="flex items-center gap-1 text-orange-400 font-medium cursor-default">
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
                  <span className="flex items-center gap-1 text-red-400 font-medium cursor-default">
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
            <span className="text-[10px] uppercase tracking-widest text-muted-foreground/50 font-medium">
              Open command deck
            </span>
            <Lucide.ChevronRight className="w-3.5 h-3.5 text-muted-foreground/40 group-hover:text-primary/60 transition-colors" />
          </div>
        </CardContent>
      </Card>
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
    <div className="flex flex-col items-center gap-0.5 rounded-lg bg-muted/40 px-2 py-1.5 border border-border/60">
      <span className={cn("text-xs font-semibold", highlight ? "text-primary" : "text-foreground/80")}>
        {value}
      </span>
      <span className="flex items-center gap-0.5 text-[9px] uppercase tracking-wide text-muted-foreground/70">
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
    approval.riskLevel === "high"   ? "text-red-400"
    : approval.riskLevel === "medium" ? "text-amber-400"
    : "text-emerald-400";

  return (
    <motion.div
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 8 }}
      transition={{ duration: 0.2 }}
      className="flex items-start justify-between gap-3 p-3 rounded-lg bg-muted/30 border border-border/60 hover:border-border transition-colors"
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="mt-0.5 flex items-center justify-center w-7 h-7 rounded-md bg-orange-500/10 border border-orange-500/20 shrink-0">
          <Lucide.BadgeCheck className="w-3.5 h-3.5 text-orange-400" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground leading-tight truncate">
            {approval.title ?? "Approval request"}
          </p>
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            {approval.companyName && (
              <span className="text-xs text-muted-foreground">{approval.companyName}</span>
            )}
            {approval.agentName && (
              <>
                <span className="text-muted-foreground/40">·</span>
                <span className="text-xs text-muted-foreground">{approval.agentName}</span>
              </>
            )}
            {approval.riskLevel && (
              <>
                <span className="text-muted-foreground/40">·</span>
                <span className={cn("text-[10px] uppercase tracking-wide font-medium", riskColor)}>
                  {approval.riskLevel} risk
                </span>
              </>
            )}
            <span className="text-muted-foreground/40">·</span>
            <span className="text-xs text-muted-foreground/60">{timeAgo(approval._creationTime)}</span>
          </div>
          {approval.description && (
            <p className="text-xs text-muted-foreground/70 mt-1 line-clamp-2 leading-relaxed">
              {approval.description}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2.5 text-xs border-red-500/30 text-red-400 hover:bg-red-500/10 hover:border-red-500/50 hover:text-red-300"
          onClick={() => handleDecide("rejected")}
          disabled={deciding !== null}
          aria-label="Reject approval"
        >
          {deciding === "rejected" ? (
            <Lucide.Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Lucide.X className="w-3 h-3" />
          )}
        </Button>
        <Button
          size="sm"
          className="h-7 px-2.5 text-xs bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/25 hover:text-emerald-300"
          onClick={() => handleDecide("approved")}
          disabled={deciding !== null}
          aria-label="Approve approval"
        >
          {deciding === "approved" ? (
            <Lucide.Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Lucide.Check className="w-3 h-3" />
          )}
        </Button>
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// NotificationRow
// ---------------------------------------------------------------------------

const NOTIF_ICON: Record<string, { icon: keyof typeof Lucide; color: string }> = {
  task_complete:    { icon: "CheckCircle2",   color: "text-emerald-400" },
  task_failed:      { icon: "XCircle",        color: "text-red-400" },
  agent_blocked:    { icon: "AlertTriangle",  color: "text-amber-400" },
  approval_needed:  { icon: "Clock",          color: "text-orange-400" },
  artifact_created: { icon: "FileText",       color: "text-sky-400" },
  agent_hired:      { icon: "UserCheck",      color: "text-violet-400" },
  budget_warning:   { icon: "TrendingDown",   color: "text-red-400" },
  default:          { icon: "Bell",           color: "text-muted-foreground" },
};

function NotificationRow({ notif }: { notif: any }) {
  const meta = NOTIF_ICON[notif.kind ?? "default"] ?? NOTIF_ICON.default;
  const Icon = (Lucide as any)[meta.icon] ?? Lucide.Bell;

  return (
    <div className="flex items-start gap-3 py-2.5 px-1 group">
      <div className={cn("mt-0.5 shrink-0", meta.color)}>
        <Icon className="w-3.5 h-3.5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-foreground/80 leading-snug">{notif.message ?? notif.title ?? "Activity"}</p>
        <div className="flex items-center gap-2 mt-0.5">
          {notif.companyName && (
            <span className="text-[10px] text-muted-foreground/60 uppercase tracking-wide">
              {notif.companyName}
            </span>
          )}
          <span className="text-xs text-muted-foreground/50">{timeAgo(notif._creationTime)}</span>
        </div>
      </div>
      {!notif.read && (
        <div className="mt-1.5 w-1.5 h-1.5 rounded-full bg-primary/70 shrink-0" aria-label="Unread" />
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
        <div className="w-20 h-20 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
          <Lucide.Rocket className="w-9 h-9 text-primary/70" />
        </div>
        <div className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-accent/20 border border-accent/30 flex items-center justify-center">
          <Lucide.Sparkles className="w-2.5 h-2.5 text-accent" />
        </div>
      </div>
      <h2 className="font-heading text-xl font-semibold text-foreground mb-2">
        Your command deck is empty
      </h2>
      <p className="text-sm text-muted-foreground max-w-xs leading-relaxed mb-6">
        Launch your first AI company. Pick an archetype, set a goal, and watch your agent crew get to work.
      </p>
      <Button
        onClick={onNew}
        className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90 ring-glow"
      >
        <Lucide.Plus className="w-4 h-4" />
        Launch first company
      </Button>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// CreateCompanyWizard stub (inline dialog-based)
// The real wizard can be imported once built; this stub opens the flow.
// ---------------------------------------------------------------------------

function NewCompanyTile({ onClick }: { onClick: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: 0.05 }}
      className="w-72 shrink-0"
    >
      <button
        onClick={onClick}
        aria-label="Create new company"
        className={cn(
          "w-full h-full min-h-[186px] rounded-xl border-2 border-dashed border-border/50",
          "hover:border-primary/40 hover:bg-primary/5",
          "transition-all duration-200 cursor-pointer",
          "flex flex-col items-center justify-center gap-3 p-6",
          "group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        )}
      >
        <div className="w-10 h-10 rounded-lg border-2 border-dashed border-border/60 group-hover:border-primary/50 flex items-center justify-center transition-colors">
          <span className="text-xl text-muted-foreground/60 group-hover:text-primary/70 transition-colors leading-none select-none">
            ＋
          </span>
        </div>
        <div className="text-center">
          <p className="text-sm font-medium text-muted-foreground group-hover:text-foreground/80 transition-colors">
            New company
          </p>
          <p className="text-xs text-muted-foreground/50 mt-0.5">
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

  // When wizard creates a company, navigate to it
  function handleCompanyCreated(companyId: Id<"companies">) {
    setWizardOpen(false);
    router.push(`/company/${companyId}`);
  }

  return (
    <div className="flex flex-col min-h-full">
      {/* Hero header */}
      <div className="relative px-8 pt-10 pb-6 overflow-hidden">
        <div className="absolute inset-0 bg-starfield pointer-events-none opacity-30" />
        <div className="relative">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5 mb-1.5">
                <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-primary/10 border border-primary/20">
                  <Lucide.Satellite className="w-4 h-4 text-primary" />
                </div>
                <span className="text-xs uppercase tracking-widest text-primary/70 font-medium">
                  Space Case
                </span>
              </div>
              <h1 className="font-heading text-3xl font-bold text-foreground text-glow">
                Command Center
              </h1>
              <p className="text-sm text-muted-foreground mt-1.5 max-w-lg">
                Your fleet of AI companies, live and in motion. Each crew has a mission — watch them work.
              </p>
            </div>

            <Button
              onClick={() => setWizardOpen(true)}
              className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90 shrink-0"
            >
              <Lucide.Plus className="w-4 h-4" />
              New company
            </Button>
          </div>

          {/* Summary chips */}
          {!isLoading && companies && companies.length > 0 && (
            <div className="flex items-center gap-3 mt-5 flex-wrap">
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
        {/* Company tiles */}
        <section aria-label="Your companies">
          {isLoading ? (
            <div className="flex gap-4 overflow-x-auto pb-2">
              {[0, 1, 2].map((i) => (
                <Card key={i} className="w-72 shrink-0 bg-card border-border rounded-xl">
                  <CardHeader className="pb-3">
                    <Skeleton className="h-5 w-36 mb-2" />
                    <Skeleton className="h-3 w-24" />
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-3/4" />
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : companies && companies.length === 0 ? (
            <EmptyState onNew={() => setWizardOpen(true)} />
          ) : (
            <div className="flex gap-4 overflow-x-auto pb-2 -mx-1 px-1">
              {companies?.map((company) => (
                <CompanyCard key={company._id} companyId={company._id} />
              ))}
              <NewCompanyTile onClick={() => setWizardOpen(true)} />
            </div>
          )}
        </section>

        {/* Needs your approval */}
        {approvals && approvals.length > 0 && (
          <section aria-label="Pending approvals">
            <SectionHeader
              icon={<Lucide.BadgeCheck className="w-4 h-4 text-orange-400" />}
              title="Needs your approval"
              count={approvals.length}
              countColor="bg-orange-500/15 text-orange-400 border-orange-500/30"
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

        {/* Recent activity */}
        <section aria-label="Recent activity">
          <SectionHeader
            icon={<Lucide.Activity className="w-4 h-4 text-accent" />}
            title="Recent activity"
          />
          <div className="mt-3 rounded-xl bg-card border border-border overflow-hidden">
            {notifications === undefined ? (
              <div className="p-4 space-y-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton className="w-3.5 h-3.5 rounded" />
                    <Skeleton className="h-3 flex-1" />
                    <Skeleton className="h-3 w-12" />
                  </div>
                ))}
              </div>
            ) : notifications.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <Lucide.Inbox className="w-8 h-8 text-muted-foreground/30" />
                <p className="text-sm text-muted-foreground/60">No activity yet — agents are standing by.</p>
              </div>
            ) : (
              <ScrollArea className="max-h-80">
                <div className="divide-y divide-border/40 px-4">
                  {notifications.map((notif: any, idx: number) => (
                    <NotificationRow key={notif._id ?? idx} notif={notif} />
                  ))}
                </div>
              </ScrollArea>
            )}
          </div>
        </section>
      </div>

      {/* CreateCompanyWizard — render once the component exists */}
      {/* <CreateCompanyWizard open={wizardOpen} onOpenChange={setWizardOpen} onCreated={handleCompanyCreated} /> */}

      {/* Temporary: toast when wizard stub is opened */}
      {wizardOpen && (
        <WizardStubOverlay
          onClose={() => setWizardOpen(false)}
          onCreated={handleCompanyCreated}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// WizardStubOverlay — placeholder until CreateCompanyWizard is built
// ---------------------------------------------------------------------------

function WizardStubOverlay({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: Id<"companies">) => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Create company wizard"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.2 }}
        className="w-full max-w-sm mx-4 bg-card border border-border rounded-2xl p-8 text-center shadow-2xl"
      >
        <div className="w-12 h-12 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto mb-4">
          <Lucide.Rocket className="w-6 h-6 text-primary" />
        </div>
        <h2 className="font-heading text-xl font-semibold mb-2">Create Company</h2>
        <p className="text-sm text-muted-foreground mb-6 leading-relaxed">
          The company creation wizard is being assembled by the crew. Check back soon.
        </p>
        <Button onClick={onClose} variant="outline" className="w-full">
          Close
        </Button>
      </motion.div>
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
      <h2 className="font-heading text-sm font-semibold text-foreground uppercase tracking-wide">
        {title}
      </h2>
      {count !== undefined && (
        <Badge className={cn("text-[10px] border px-1.5 py-0.5", countColor)}>
          {count}
        </Badge>
      )}
      <Separator className="flex-1 ml-1" />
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
        "flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium",
        highlight
          ? "bg-orange-500/10 border-orange-500/25 text-orange-300"
          : "bg-muted/50 border-border/60 text-muted-foreground"
      )}
    >
      {icon}
      <span className="font-semibold">{value}</span>
      <span>{label}</span>
    </div>
  );
}
