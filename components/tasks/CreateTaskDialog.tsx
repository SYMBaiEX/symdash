"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { motion, AnimatePresence } from "motion/react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { spriteForRole } from "@/lib/sprites";
import {
  ClipboardList,
  Loader2,
  Zap,
  ShieldAlert,
  UserCircle2,
  ChevronDown,
  Sparkles,
  CheckCircle2,
} from "lucide-react";

// ── Task type catalog ─────────────────────────────────────────────────────────

const TASK_TYPES: { value: string; label: string; icon: string }[] = [
  { value: "research",    label: "Research",         icon: "🔍" },
  { value: "market_scan", label: "Market Scan",      icon: "📊" },
  { value: "news_scan",   label: "News Scan",        icon: "📰" },
  { value: "strategy",    label: "Strategy",         icon: "♟️" },
  { value: "design",      label: "Design",           icon: "🎨" },
  { value: "listing",     label: "Listing",          icon: "📋" },
  { value: "seo",         label: "SEO",              icon: "🔎" },
  { value: "marketing",   label: "Marketing",        icon: "📣" },
  { value: "support",     label: "Support",          icon: "🎧" },
  { value: "finance",     label: "Finance",          icon: "💰" },
  { value: "analytics",   label: "Analytics",        icon: "📈" },
  { value: "integration", label: "Integration",      icon: "🔗" },
  { value: "qa",          label: "QA",               icon: "✅" },
];

const PRIORITY_OPTIONS = [
  { value: "low",      label: "Low",      color: "text-muted-foreground" },
  { value: "normal",   label: "Normal",   color: "text-blue-400" },
  { value: "high",     label: "High",     color: "text-amber-400" },
  { value: "critical", label: "Critical", color: "text-red-400" },
];

const RISK_OPTIONS = [
  { value: "low",    label: "Low",    color: "text-emerald-400" },
  { value: "medium", label: "Medium", color: "text-amber-400" },
  { value: "high",   label: "High",   color: "text-red-400" },
];

// ── Component ─────────────────────────────────────────────────────────────────

interface CreateTaskDialogProps {
  companyId: Id<"companies">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultAgentId?: Id<"agents">;
}

export function CreateTaskDialog({
  companyId,
  open,
  onOpenChange,
  defaultAgentId,
}: CreateTaskDialogProps) {
  const createTask = useMutation(api.tasks.create);
  const agents = useQuery(api.agents.listByCompany, open ? { companyId } : "skip");

  // ── Form state ───────────────────────────────────────────────────────────
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [taskType, setTaskType] = useState<string>("");
  const [assignedAgentId, setAssignedAgentId] = useState<string>(
    defaultAgentId ?? "__unassigned__"
  );
  const [priority, setPriority] = useState<"low" | "normal" | "high" | "urgent">("normal");
  const [riskLevel, setRiskLevel] = useState<"low" | "medium" | "high">("low");
  const [approvalRequired, setApprovalRequired] = useState(false);
  const [autostart, setAutostart] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // ── Helpers ──────────────────────────────────────────────────────────────
  const resetForm = () => {
    setTitle("");
    setGoal("");
    setTaskType("");
    setAssignedAgentId(defaultAgentId ?? "__unassigned__");
    setPriority("normal");
    setRiskLevel("low");
    setApprovalRequired(false);
    setAutostart(true);
  };

  const handleClose = (next: boolean) => {
    if (!next) resetForm();
    onOpenChange(next);
  };

  const isValid = title.trim().length > 0 && goal.trim().length > 0 && taskType !== "";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid || submitting) return;
    setSubmitting(true);
    try {
      const resolvedAgent =
        assignedAgentId && assignedAgentId !== "__unassigned__"
          ? (assignedAgentId as Id<"agents">)
          : undefined;

      await createTask({
        companyId,
        title: title.trim(),
        goal: goal.trim(),
        taskType,
        assignedAgentId: resolvedAgent,
        priority,
        riskLevel,
        approvalRequired,
        autostart,
      });

      const typeLabel = TASK_TYPES.find((t) => t.value === taskType)?.label ?? taskType;
      toast.success("Task created", {
        description: `"${title.trim()}" — ${typeLabel}${autostart ? " · starting now" : ""}`,
        icon: <CheckCircle2 className="w-4 h-4 text-emerald-400" />,
      });
      handleClose(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Something went wrong";
      toast.error("Failed to create task", { description: msg });
    } finally {
      setSubmitting(false);
    }
  };

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-lg bg-card border-border/60 shadow-2xl p-0 overflow-hidden">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-border/40 bg-muted/20">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-heading text-lg">
              <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-primary/15 border border-primary/30">
                <ClipboardList className="w-4 h-4 text-primary" />
              </span>
              New Task
            </DialogTitle>
            <DialogDescription className="text-muted-foreground text-sm mt-1">
              Define a task and assign it to an agent. Tasks run autonomously once started.
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* Body */}
        <form id="create-task-form" onSubmit={handleSubmit}>
          <div className="px-6 py-5 space-y-5 max-h-[60vh] overflow-y-auto">

            {/* Title */}
            <div className="space-y-1.5">
              <Label htmlFor="task-title" className="text-xs uppercase tracking-wide text-muted-foreground">
                Title
              </Label>
              <Input
                id="task-title"
                placeholder="e.g. Competitor pricing analysis"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="bg-muted/30 border-border/50 focus-visible:border-primary/60 focus-visible:ring-primary/20"
                autoComplete="off"
                required
              />
            </div>

            {/* Goal */}
            <div className="space-y-1.5">
              <Label htmlFor="task-goal" className="text-xs uppercase tracking-wide text-muted-foreground">
                Goal
              </Label>
              <Textarea
                id="task-goal"
                placeholder="Describe what the agent should accomplish, output format, any constraints…"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                className="bg-muted/30 border-border/50 focus-visible:border-primary/60 focus-visible:ring-primary/20 min-h-[90px] resize-none"
                required
              />
            </div>

            {/* Task type */}
            <div className="space-y-1.5">
              <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                Task Type
              </Label>
              <Select value={taskType} onValueChange={setTaskType}>
                <SelectTrigger className="bg-muted/30 border-border/50 focus:border-primary/60 focus:ring-primary/20">
                  <SelectValue placeholder="Select a type…" />
                </SelectTrigger>
                <SelectContent className="bg-card border-border/60">
                  {TASK_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      <span className="flex items-center gap-2">
                        <span>{t.icon}</span>
                        <span>{t.label}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Assign agent */}
            <div className="space-y-1.5">
              <Label className="text-xs uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                <UserCircle2 className="w-3 h-3" /> Assign Agent
              </Label>
              <Select value={assignedAgentId} onValueChange={setAssignedAgentId}>
                <SelectTrigger className="bg-muted/30 border-border/50 focus:border-primary/60 focus:ring-primary/20">
                  <SelectValue placeholder="Unassigned (auto-pick)" />
                </SelectTrigger>
                <SelectContent className="bg-card border-border/60">
                  <SelectItem value="__unassigned__">
                    <span className="text-muted-foreground italic">Unassigned</span>
                  </SelectItem>
                  {agents === undefined ? (
                    <SelectItem value="__loading__" disabled>
                      Loading agents…
                    </SelectItem>
                  ) : agents.length === 0 ? (
                    <SelectItem value="__empty__" disabled>
                      No agents yet
                    </SelectItem>
                  ) : (
                    agents.map((agent) => (
                      <SelectItem key={agent._id} value={agent._id}>
                        <span className="flex items-center gap-2">
                          <span className="text-base leading-none">
                            {spriteForRole(agent.roleKey).glyph}
                          </span>
                          <span>{agent.name}</span>
                          <span className="text-muted-foreground text-xs capitalize">
                            {agent.role}
                          </span>
                        </span>
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>

            <Separator className="border-border/30" />

            {/* Priority + Risk row */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  <Zap className="w-3 h-3" /> Priority
                </Label>
                <Select value={priority} onValueChange={(v) => setPriority(v as "low" | "normal" | "high" | "urgent")}>
                  <SelectTrigger className="bg-muted/30 border-border/50 focus:border-primary/60 focus:ring-primary/20">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border/60">
                    {PRIORITY_OPTIONS.map((p) => (
                      <SelectItem key={p.value} value={p.value}>
                        <span className={cn("font-medium", p.color)}>{p.label}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  <ShieldAlert className="w-3 h-3" /> Risk Level
                </Label>
                <Select value={riskLevel} onValueChange={(v) => setRiskLevel(v as "low" | "medium" | "high")}>
                  <SelectTrigger className="bg-muted/30 border-border/50 focus:border-primary/60 focus:ring-primary/20">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border/60">
                    {RISK_OPTIONS.map((r) => (
                      <SelectItem key={r.value} value={r.value}>
                        <span className={cn("font-medium", r.color)}>{r.label}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Toggles */}
            <div className="space-y-3 rounded-xl border border-border/30 bg-muted/10 p-4">
              {/* Approval required */}
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">Require Approval</p>
                  <p className="text-xs text-muted-foreground">
                    Pause before key actions and await your sign-off
                  </p>
                </div>
                <Switch
                  id="approval-required"
                  checked={approvalRequired}
                  onCheckedChange={setApprovalRequired}
                  aria-label="Require approval"
                  className="data-[state=checked]:bg-amber-500"
                />
              </div>

              <Separator className="border-border/20" />

              {/* Autostart */}
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium flex items-center gap-1.5">
                    Auto-start
                    <Badge
                      variant="outline"
                      className="text-[10px] border-emerald-500/30 text-emerald-400 px-1.5 py-0"
                    >
                      recommended
                    </Badge>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Agent begins immediately after creation
                  </p>
                </div>
                <Switch
                  id="autostart"
                  checked={autostart}
                  onCheckedChange={setAutostart}
                  aria-label="Auto-start task"
                  className="data-[state=checked]:bg-primary"
                />
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 pb-6 pt-4 border-t border-border/40 bg-muted/10 flex items-center justify-between gap-3">
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleClose(false)}
              disabled={submitting}
              className="text-muted-foreground hover:text-foreground"
            >
              Cancel
            </Button>

            <Button
              type="submit"
              form="create-task-form"
              disabled={!isValid || submitting}
              className={cn(
                "gap-2 min-w-[130px]",
                isValid && !submitting
                  ? "bg-primary text-primary-foreground hover:bg-primary/90 ring-glow"
                  : ""
              )}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Creating…
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  {autostart ? "Create & Start" : "Create Task"}
                </>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
