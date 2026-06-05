"use client";

import { useState, useCallback } from "react";
import { useAction, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { motion, AnimatePresence } from "motion/react";
import * as Lucide from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

import { ARCHETYPES, type Archetype } from "@/lib/catalog";
import type { CompanyPlan, ProposedRole, ProposedTask } from "@/lib/types";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface WizardProps {
  workspaceId: Id<"workspaces">;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: (id: Id<"companies">) => void;
}

type Step = 1 | 2 | 3 | 4;

const STEP_LABELS: Record<Step, string> = {
  1: "Archetype",
  2: "Details",
  3: "Crew Plan",
  4: "Confirm",
};

const RISK_OPTIONS = [
  { value: "low", label: "Low — play it safe", icon: "Shield" },
  { value: "medium", label: "Medium — calculated bets", icon: "TrendingUp" },
  { value: "high", label: "High — full throttle", icon: "Flame" },
] as const;

const AUTONOMY_OPTIONS = [
  { value: "manual", label: "Manual — I approve everything", icon: "Hand" },
  { value: "approval_gated", label: "Approval-gated — gate risky actions", icon: "BadgeCheck" },
  { value: "supervised_auto", label: "Supervised auto — mostly hands-off", icon: "Bot" },
] as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function RiskBadge({ risk }: { risk: string }) {
  const color =
    risk === "high"
      ? "bg-red-500/15 text-red-400 border-red-500/30"
      : risk === "medium"
        ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
        : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
  return (
    <span className={cn("inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide border", color)}>
      {risk}
    </span>
  );
}

function StepDots({ current, total }: { current: Step; total: number }) {
  return (
    <div className="flex items-center gap-2">
      {Array.from({ length: total }, (_, i) => {
        const step = (i + 1) as Step;
        const done = step < current;
        const active = step === current;
        return (
          <div
            key={step}
            className={cn(
              "h-1.5 rounded-full transition-all duration-300",
              active ? "w-6 bg-primary" : done ? "w-2 bg-primary/50" : "w-2 bg-border"
            )}
          />
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 1 — Archetype picker
// ---------------------------------------------------------------------------

function StepArchetype({
  selected,
  onSelect,
}: {
  selected: Archetype | null;
  onSelect: (a: Archetype) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Choose the kind of company you&apos;re building. Each archetype comes with a
        pre-wired crew and goal.
      </p>
      <div className="grid grid-cols-2 gap-2.5">
        {ARCHETYPES.map((arch) => {
          const Icon = (Lucide as any)[arch.icon] ?? Lucide.Box;
          const isSelected = selected?.key === arch.key;
          return (
            <button
              key={arch.key}
              onClick={() => onSelect(arch)}
              className={cn(
                "tactile group relative flex flex-col gap-2.5 rounded-2xl border p-4 text-left",
                "hover:border-white/20 hover:bg-white/[0.05]",
                isSelected
                  ? "glass-inset border-primary/40 bg-primary/10 ring-2 ring-primary/60 ring-glow"
                  : "glass-inset border-transparent"
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
                    isSelected
                      ? "border-primary/30 bg-primary/20 text-primary"
                      : "border-white/10 bg-white/[0.06] text-muted-foreground"
                  )}
                >
                  <Icon className="h-4 w-4" />
                </div>
                {isSelected ? (
                  <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Lucide.Check className="h-3 w-3" />
                  </div>
                ) : (
                  <div className="h-5 w-5 shrink-0 rounded-full border border-white/10" />
                )}
              </div>
              <div>
                <p className="font-heading text-sm font-semibold leading-tight">{arch.name}</p>
                <p className="mt-1 text-[11px] text-muted-foreground leading-snug">
                  {arch.tagline}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 2 — Details form
// ---------------------------------------------------------------------------

interface DetailsFormState {
  name: string;
  goal: string;
  budgetDollars: string;
  riskTolerance: "low" | "medium" | "high";
  autonomyLevel: "manual" | "approval_gated" | "supervised_auto";
}

function StepDetails({
  archetype,
  form,
  onChange,
}: {
  archetype: Archetype;
  form: DetailsFormState;
  onChange: (patch: Partial<DetailsFormState>) => void;
}) {
  const ArchIcon = (Lucide as any)[archetype.icon] ?? Lucide.Box;

  return (
    <div className="flex flex-col gap-4">
      {/* Archetype chip */}
      <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
        <ArchIcon className="h-4 w-4 text-primary" />
        <span className="text-sm font-medium text-primary">{archetype.name}</span>
      </div>

      <div className="flex flex-col gap-3">
        {/* Name */}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="company-name" className="text-xs uppercase tracking-wide text-muted-foreground">
            Company name
          </Label>
          <Input
            id="company-name"
            placeholder="e.g. Midnight Printables Co."
            value={form.name}
            onChange={(e) => onChange({ name: e.target.value })}
            className="bg-background"
          />
        </div>

        {/* Goal */}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="company-goal" className="text-xs uppercase tracking-wide text-muted-foreground">
            Mission goal
          </Label>
          <Textarea
            id="company-goal"
            placeholder="What does success look like?"
            value={form.goal}
            onChange={(e) => onChange({ goal: e.target.value })}
            className="min-h-[72px] resize-none bg-background text-sm"
          />
        </div>

        {/* Budget */}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="company-budget" className="text-xs uppercase tracking-wide text-muted-foreground">
            Starting budget (USD)
          </Label>
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
              $
            </span>
            <Input
              id="company-budget"
              type="number"
              min={1}
              step={1}
              value={form.budgetDollars}
              onChange={(e) => onChange({ budgetDollars: e.target.value })}
              className="bg-background pl-7"
            />
          </div>
        </div>

        {/* Risk tolerance */}
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground">
            Risk tolerance
          </Label>
          <Select
            value={form.riskTolerance}
            onValueChange={(v) => onChange({ riskTolerance: v as DetailsFormState["riskTolerance"] })}
          >
            <SelectTrigger className="bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RISK_OPTIONS.map((o) => {
                const Icon = (Lucide as any)[o.icon] ?? Lucide.Box;
                return (
                  <SelectItem key={o.value} value={o.value}>
                    <span className="flex items-center gap-2">
                      <Icon className="h-3.5 w-3.5" />
                      {o.label}
                    </span>
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        {/* Autonomy level */}
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground">
            Autonomy level
          </Label>
          <Select
            value={form.autonomyLevel}
            onValueChange={(v) => onChange({ autonomyLevel: v as DetailsFormState["autonomyLevel"] })}
          >
            <SelectTrigger className="bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AUTONOMY_OPTIONS.map((o) => {
                const Icon = (Lucide as any)[o.icon] ?? Lucide.Box;
                return (
                  <SelectItem key={o.value} value={o.value}>
                    <span className="flex items-center gap-2">
                      <Icon className="h-3.5 w-3.5" />
                      {o.label}
                    </span>
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 3 — Crew plan (loading + review)
// ---------------------------------------------------------------------------

function PlanLoadingState() {
  const lines = [
    "Scanning market opportunities...",
    "Drafting crew manifest...",
    "Assigning stations...",
    "Filing charter...",
  ];
  const [lineIdx, setLineIdx] = useState(0);

  // cycle through lines every ~1.5s
  useState(() => {
    const id = setInterval(() => setLineIdx((i) => (i + 1) % lines.length), 1500);
    return () => clearInterval(id);
  });

  return (
    <div className="flex flex-col items-center gap-6 py-8">
      <div className="relative">
        <div className="h-16 w-16 rounded-full border-2 border-primary/20 bg-primary/5 flex items-center justify-center">
          <Lucide.Bot className="h-7 w-7 text-primary animate-pulse" />
        </div>
        <div className="absolute inset-0 rounded-full border-2 border-primary/40 border-t-primary animate-spin" />
      </div>
      <div className="flex flex-col items-center gap-1 text-center">
        <p className="font-heading text-sm font-medium text-foreground">
          CEO agent is drafting the plan&hellip;
        </p>
        <AnimatePresence mode="wait">
          <motion.p
            key={lineIdx}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.25 }}
            className="text-xs text-muted-foreground"
          >
            {lines[lineIdx]}
          </motion.p>
        </AnimatePresence>
      </div>
      <Progress value={undefined} className="w-48 [&>[data-slot=progress-indicator]]:animate-pulse" />
    </div>
  );
}

function StepCrewPlan({
  plan,
  approvedRoleKeys,
  onToggleRole,
}: {
  plan: CompanyPlan;
  approvedRoleKeys: Set<string>;
  onToggleRole: (roleKey: string) => void;
}) {
  return (
    <ScrollArea className="h-[380px] pr-1">
      <div className="flex flex-col gap-5 pb-2">
        {/* Charter */}
        <div className="flex flex-col gap-1.5">
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium">
            Charter
          </p>
          <p className="rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-sm leading-relaxed text-foreground">
            {plan.charter}
          </p>
        </div>

        {/* Strategy */}
        <div className="flex flex-col gap-1.5">
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium">
            Strategy
          </p>
          <p className="rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-sm leading-relaxed text-foreground">
            {plan.strategy}
          </p>
        </div>

        <Separator />

        {/* Proposed roles */}
        <div className="flex flex-col gap-2">
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium">
            Proposed crew ({plan.proposedRoles.length} agents)
          </p>
          <div className="flex flex-col gap-2">
            {plan.proposedRoles.map((role: ProposedRole) => {
              const Icon = (Lucide as any)[
                // find icon from ROLE_TEMPLATES if available, else default
                role.roleKey
              ] ?? Lucide.User;
              const checked = approvedRoleKeys.has(role.roleKey);
              return (
                <label
                  key={role.roleKey}
                  className={cn(
                    "tactile flex cursor-pointer items-start gap-3 rounded-2xl border p-4",
                    "hover:border-white/20 hover:bg-white/[0.05]",
                    checked
                      ? "glass-inset border-primary/40 bg-primary/10 ring-2 ring-primary/60 ring-glow"
                      : "glass-inset border-transparent"
                  )}
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={() => onToggleRole(role.roleKey)}
                    className="mt-0.5 shrink-0"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <span className="font-heading text-sm font-medium">{role.name}</span>
                      <RiskBadge risk={role.riskLevel} />
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-snug">{role.reason}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {role.expectedTasks.slice(0, 3).map((t) => (
                        <Badge key={t} variant="secondary" className="text-[10px] py-0 px-1.5">
                          {t}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="text-xs text-muted-foreground">
                      ~${Math.round(role.estimatedMonthlyCostCents / 100)}/mo
                    </span>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <Separator />

        {/* Starter tasks */}
        <div className="flex flex-col gap-2">
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium">
            Starter missions ({plan.starterTasks.length})
          </p>
          <div className="flex flex-col gap-1.5">
            {plan.starterTasks.map((task: ProposedTask, i: number) => (
              <div
                key={i}
                className="flex items-start gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2"
              >
                <Lucide.Rocket className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/70" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium leading-tight">{task.title}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{task.goal}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <RiskBadge risk={task.riskLevel} />
                  {task.approvalRequired && (
                    <Badge variant="outline" className="text-[10px] py-0 px-1.5 border-amber-500/40 text-amber-400">
                      approval
                    </Badge>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Budget summary */}
        <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-sm">
          <span className="text-muted-foreground">Estimated monthly</span>
          <span className="font-heading font-semibold text-primary">
            ${Math.round(plan.estimatedModelCostCents / 100)}/mo
          </span>
        </div>
      </div>
    </ScrollArea>
  );
}

// ---------------------------------------------------------------------------
// Step 4 — Final confirm summary
// ---------------------------------------------------------------------------

function StepConfirm({
  archetype,
  form,
  plan,
  approvedRoleKeys,
}: {
  archetype: Archetype;
  form: DetailsFormState;
  plan: CompanyPlan;
  approvedRoleKeys: Set<string>;
}) {
  const ArchIcon = (Lucide as any)[archetype.icon] ?? Lucide.Box;
  const approvedRoles = plan.proposedRoles.filter((r) => approvedRoleKeys.has(r.roleKey));

  return (
    <div className="flex flex-col gap-4">
      {/* Header card */}
      <div className="rounded-xl border border-primary/30 bg-primary/5 p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/20 text-primary">
            <ArchIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-heading text-base font-semibold">{form.name}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{archetype.name}</p>
          </div>
        </div>
        <p className="mt-3 text-sm text-muted-foreground leading-relaxed">{form.goal}</p>
      </div>

      {/* Stats grid */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: "Budget", value: `$${Number(form.budgetDollars).toLocaleString()}`, icon: "DollarSign" },
          { label: "Crew", value: `${approvedRoles.length} agents`, icon: "Users" },
          { label: "Missions", value: `${plan.starterTasks.length} queued`, icon: "Rocket" },
        ].map(({ label, value, icon }) => {
          const Icon = (Lucide as any)[icon] ?? Lucide.Box;
          return (
            <div key={label} className="flex flex-col gap-1 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
              <span className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</span>
              <div className="flex items-center gap-1.5">
                <Icon className="h-3.5 w-3.5 text-primary/70" />
                <span className="font-heading text-sm font-semibold">{value}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Crew list */}
      <div className="flex flex-col gap-1.5">
        <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium">
          Crew manifest
        </p>
        <div className="flex flex-wrap gap-1.5">
          {approvedRoles.map((r) => (
            <Badge key={r.roleKey} variant="secondary" className="text-xs gap-1.5">
              <Lucide.UserCheck className="h-3 w-3" />
              {r.name}
            </Badge>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5">
        <p className="text-[11px] text-amber-400/90 leading-relaxed">
          <Lucide.Zap className="inline mr-1 h-3 w-3" />
          Your company will launch immediately. Agents will be hired and the first missions queued.
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main wizard
// ---------------------------------------------------------------------------

export function CreateCompanyWizard({
  workspaceId,
  open,
  onOpenChange,
  onCreated,
}: WizardProps) {
  // ---- wizard step state ----
  const [step, setStep] = useState<Step>(1);

  // ---- step 1 ----
  const [selectedArchetype, setSelectedArchetype] = useState<Archetype | null>(null);

  // ---- step 2 ----
  const [form, setForm] = useState<DetailsFormState>({
    name: "",
    goal: "",
    budgetDollars: "100",
    riskTolerance: "medium",
    autonomyLevel: "approval_gated",
  });

  // ---- step 3 ----
  const [plan, setPlan] = useState<CompanyPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [approvedRoleKeys, setApprovedRoleKeys] = useState<Set<string>>(new Set());

  // ---- step 4 ----
  const [creating, setCreating] = useState(false);

  // ---- convex ----
  const generatePlan = useAction(api.ai.generateCompanyPlan);
  const createCompany = useMutation(api.companies.create);

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------

  const handleArchetypeSelect = useCallback((arch: Archetype) => {
    setSelectedArchetype(arch);
    setForm((f) => ({
      ...f,
      goal: f.goal || arch.defaultGoal,
      budgetDollars: String(Math.round(arch.startingBudgetCents / 100)),
    }));
  }, []);

  const handleFormChange = useCallback((patch: Partial<DetailsFormState>) => {
    setForm((f) => ({ ...f, ...patch }));
  }, []);

  const handleToggleRole = useCallback((roleKey: string) => {
    setApprovedRoleKeys((prev) => {
      const next = new Set(prev);
      if (next.has(roleKey)) next.delete(roleKey);
      else next.add(roleKey);
      return next;
    });
  }, []);

  const fetchPlan = useCallback(async () => {
    if (!selectedArchetype) return;
    setPlanLoading(true);
    setPlanError(null);
    try {
      const result = await generatePlan({
        archetype: selectedArchetype.key,
        goal: form.goal,
        name: form.name,
        budgetCents: Math.round(Number(form.budgetDollars) * 100),
        riskTolerance: form.riskTolerance,
      });
      setPlan(result as CompanyPlan);
      setApprovedRoleKeys(new Set((result as CompanyPlan).proposedRoles.map((r) => r.roleKey)));
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : "Failed to generate plan");
    } finally {
      setPlanLoading(false);
    }
  }, [selectedArchetype, form, generatePlan]);

  const handleNext = useCallback(async () => {
    if (step === 1 && selectedArchetype) {
      setStep(2);
    } else if (step === 2) {
      setStep(3);
      if (!plan) await fetchPlan();
    } else if (step === 3 && plan) {
      setStep(4);
    }
  }, [step, selectedArchetype, plan, fetchPlan]);

  const handleBack = useCallback(() => {
    if (step > 1) setStep((s) => (s - 1) as Step);
  }, [step]);

  const handleConfirm = useCallback(async () => {
    if (!selectedArchetype || !plan) return;
    setCreating(true);
    try {
      const result = await createCompany({
        workspaceId,
        name: form.name,
        archetype: selectedArchetype.key,
        goal: form.goal,
        riskTolerance: form.riskTolerance,
        autonomyLevel: form.autonomyLevel,
        budgetCents: Math.round(Number(form.budgetDollars) * 100),
        roles: plan.proposedRoles
          .filter((r) => approvedRoleKeys.has(r.roleKey))
          .map((r) => r.roleKey),
        tasks: plan.starterTasks,
      });
      toast.success(`${form.name} is open for business!`, {
        description: `${approvedRoleKeys.size} agents hired, ${plan.starterTasks.length} missions queued.`,
        icon: "🚀",
      });
      onCreated(result.companyId);
      onOpenChange(false);
      // reset
      setStep(1);
      setSelectedArchetype(null);
      setForm({ name: "", goal: "", budgetDollars: "100", riskTolerance: "medium", autonomyLevel: "approval_gated" });
      setPlan(null);
      setApprovedRoleKeys(new Set());
    } catch (err) {
      toast.error("Launch failed", {
        description: err instanceof Error ? err.message : "Something went wrong",
      });
    } finally {
      setCreating(false);
    }
  }, [
    selectedArchetype,
    plan,
    form,
    approvedRoleKeys,
    workspaceId,
    createCompany,
    onCreated,
    onOpenChange,
  ]);

  // ---------------------------------------------------------------------------
  // Validation
  // ---------------------------------------------------------------------------

  const canNext =
    step === 1
      ? !!selectedArchetype
      : step === 2
        ? !!form.name.trim() && !!form.goal.trim() && Number(form.budgetDollars) > 0
        : step === 3
          ? !!plan && !planLoading && approvedRoleKeys.size > 0
          : false;

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  const stepTitles: Record<Step, string> = {
    1: "Choose an archetype",
    2: "Company details",
    3: "Hire the crew",
    4: "Ready to launch",
  };

  const stepDescriptions: Record<Step, string> = {
    1: "What kind of operation are we running, cowboy?",
    2: "Name your company and set the mission parameters.",
    3: "Review the CEO's proposed crew and starter missions.",
    4: "Everything checks out — fire the engines.",
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-lg p-0 gap-0 overflow-hidden"
        showCloseButton={false}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-border bg-muted/20 px-5 py-4">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center gap-2">
              <Lucide.Rocket className="h-4 w-4 text-primary" />
              <DialogTitle className="text-sm font-semibold tracking-tight">
                {stepTitles[step]}
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              {stepDescriptions[step]}
            </DialogDescription>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <StepDots current={step} total={4} />
            <span className="text-[10px] uppercase tracking-widest text-muted-foreground">
              Step {step} of 4
            </span>
          </div>
        </div>

        {/* Body */}
        <div className="px-5 py-4">
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ duration: 0.18 }}
            >
              {step === 1 && (
                <StepArchetype
                  selected={selectedArchetype}
                  onSelect={handleArchetypeSelect}
                />
              )}
              {step === 2 && selectedArchetype && (
                <StepDetails
                  archetype={selectedArchetype}
                  form={form}
                  onChange={handleFormChange}
                />
              )}
              {step === 3 && (
                <>
                  {planLoading && <PlanLoadingState />}
                  {planError && !planLoading && (
                    <div className="flex flex-col items-center gap-4 py-8 text-center">
                      <Lucide.AlertTriangle className="h-8 w-8 text-destructive" />
                      <div className="flex flex-col gap-1">
                        <p className="font-heading text-sm font-medium">Plan generation failed</p>
                        <p className="text-xs text-muted-foreground">{planError}</p>
                      </div>
                      <Button variant="outline" size="sm" onClick={fetchPlan}>
                        <Lucide.RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                        Try again
                      </Button>
                    </div>
                  )}
                  {plan && !planLoading && (
                    <StepCrewPlan
                      plan={plan}
                      approvedRoleKeys={approvedRoleKeys}
                      onToggleRole={handleToggleRole}
                    />
                  )}
                </>
              )}
              {step === 4 && selectedArchetype && plan && (
                <StepConfirm
                  archetype={selectedArchetype}
                  form={form}
                  plan={plan}
                  approvedRoleKeys={approvedRoleKeys}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Footer */}
        <DialogFooter className="flex-row items-center justify-between gap-2 px-5 pb-4">
          <div>
            {step > 1 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleBack}
                disabled={planLoading || creating}
              >
                <Lucide.ChevronLeft className="mr-1 h-3.5 w-3.5" />
                Back
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={creating}
            >
              Cancel
            </Button>
            {step < 4 ? (
              <Button
                size="sm"
                onClick={handleNext}
                disabled={!canNext || planLoading}
              >
                {planLoading ? (
                  <>
                    <Lucide.Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Planning...
                  </>
                ) : (
                  <>
                    Next
                    <Lucide.ChevronRight className="ml-1 h-3.5 w-3.5" />
                  </>
                )}
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={handleConfirm}
                disabled={creating}
                className="gap-1.5"
              >
                {creating ? (
                  <>
                    <Lucide.Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Launching...
                  </>
                ) : (
                  <>
                    <Lucide.Rocket className="h-3.5 w-3.5" />
                    Launch company
                  </>
                )}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
