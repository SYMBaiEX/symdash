"use client";

import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id, Doc } from "@/convex/_generated/dataModel";
import { useUIStore } from "@/lib/store";
import {
  ROLE_TEMPLATES,
  roleTemplateByKey,
  type RoleTemplate,
} from "@/lib/catalog";
import { spriteForRole } from "@/lib/sprites";
import { STATE_LABEL, STATE_COLOR, type AgentState } from "@/lib/types";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "motion/react";
import * as Lucide from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function RoleIcon({
  iconName,
  color,
  size = 16,
}: {
  iconName: string;
  color: string;
  size?: number;
}) {
  const Icon = (Lucide as Record<string, unknown>)[iconName] as
    | React.ComponentType<{ size?: number; style?: React.CSSProperties; className?: string }>
    | undefined;
  if (!Icon) {
    const Fallback = Lucide.Box as React.ComponentType<{ size?: number; style?: React.CSSProperties }>;
    return <Fallback size={size} style={{ color }} />;
  }
  return <Icon size={size} style={{ color }} />;
}

function StatePill({ state }: { state: AgentState }) {
  const color = STATE_COLOR[state] ?? "#94a3b8";
  const label = STATE_LABEL[state] ?? state;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide"
      style={{
        background: `${color}1a`,
        color,
        border: `1px solid ${color}44`,
      }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ background: color, boxShadow: `0 0 4px ${color}` }}
      />
      {label}
    </span>
  );
}

function MoraleBar({ morale }: { morale: number }) {
  const pct = Math.max(0, Math.min(100, morale));
  const color =
    pct >= 70 ? "#4ade80" : pct >= 40 ? "#fbbf24" : "#f87171";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="flex items-center gap-1.5">
          <div
            className="h-1 flex-1 rounded-full bg-muted/60 overflow-hidden"
            style={{ minWidth: 48, maxWidth: 72 }}
          >
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${pct}%`, background: color }}
            />
          </div>
          <span className="text-[10px] tabular-nums" style={{ color }}>
            {pct}
          </span>
        </div>
      </TooltipTrigger>
      <TooltipContent side="top">
        <span>Morale {pct}/100</span>
      </TooltipContent>
    </Tooltip>
  );
}

// ---------------------------------------------------------------------------
// Agent card
// ---------------------------------------------------------------------------

function AgentCard({
  agent,
  selected,
  onClick,
}: {
  agent: Doc<"agents">;
  selected: boolean;
  onClick: () => void;
}) {
  const tpl = roleTemplateByKey(agent.roleKey);
  const sprite = spriteForRole(agent.roleKey);
  const state = agent.currentState as AgentState;

  return (
    <motion.button
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.18 }}
      onClick={onClick}
      className={cn(
        "group relative w-full rounded-xl border bg-card text-left transition-all duration-150",
        "hover:border-primary/40 hover:bg-muted/40 hover:shadow-md",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
        selected
          ? "border-primary/60 bg-primary/5 shadow-lg ring-1 ring-primary/30 ring-glow"
          : "border-border",
      )}
      aria-pressed={selected}
      aria-label={`Select agent ${agent.name}`}
    >
      {/* Selected accent bar */}
      {selected && (
        <span className="absolute left-0 top-3 bottom-3 w-0.5 rounded-full bg-primary" />
      )}

      <div className="flex items-start gap-3 p-3">
        {/* Avatar / sprite glyph */}
        <div
          className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-base font-bold shadow-inner"
          style={{
            background: `${sprite.body}22`,
            border: `1.5px solid ${sprite.body}55`,
            color: sprite.accent,
          }}
        >
          <span style={{ textShadow: `0 0 8px ${sprite.accent}` }}>
            {sprite.glyph}
          </span>
          {/* Level badge */}
          <span
            className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold"
            style={{
              background: sprite.body,
              color: sprite.accent,
              border: `1px solid ${sprite.accent}55`,
            }}
          >
            {agent.level}
          </span>
        </div>

        {/* Info */}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold leading-tight text-foreground">
              {agent.name}
            </span>
            {agent.isCeo && (
              <Lucide.Crown size={11} className="shrink-0 text-primary" />
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {tpl && (
              <RoleIcon iconName={tpl.icon} color={sprite.body} size={11} />
            )}
            <span className="truncate text-[11px] uppercase tracking-wide text-muted-foreground">
              {tpl?.name ?? agent.role}
            </span>
          </div>

          <StatePill state={state} />
        </div>

        {/* Right column — morale */}
        <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
          <MoraleBar morale={agent.morale} />
          <span className="text-[10px] uppercase tracking-wide text-muted-foreground/60">
            morale
          </span>
        </div>
      </div>
    </motion.button>
  );
}

// ---------------------------------------------------------------------------
// Hire dialog
// ---------------------------------------------------------------------------

const CATEGORY_ORDER = [
  "leadership",
  "research",
  "creative",
  "growth",
  "ops",
  "finance",
  "technical",
] as const;

const CATEGORY_LABELS: Record<string, string> = {
  leadership: "Leadership",
  research: "Research",
  creative: "Creative",
  growth: "Growth",
  ops: "Ops",
  finance: "Finance",
  technical: "Technical",
};

function HireDialog({
  companyId,
  open,
  onOpenChange,
}: {
  companyId: Id<"companies">;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [customName, setCustomName] = useState("");
  const [loading, setLoading] = useState(false);

  const createFromRole = useMutation(api.agents.createFromRole);
  const { selectAgent } = useUIStore();

  const selectedTpl = selectedKey ? roleTemplateByKey(selectedKey) : null;
  const sprite = selectedKey ? spriteForRole(selectedKey) : null;

  // Group roles by category in defined order
  const grouped = CATEGORY_ORDER.reduce(
    (acc, cat) => {
      const roles = ROLE_TEMPLATES.filter((r) => r.category === cat);
      if (roles.length) acc.push({ cat, roles });
      return acc;
    },
    [] as { cat: string; roles: RoleTemplate[] }[],
  );

  async function handleHire() {
    if (!selectedKey) return;
    setLoading(true);
    try {
      const result = await createFromRole({
        companyId,
        roleKey: selectedKey,
        name: customName.trim() || undefined,
      });
      toast.success(
        `${(customName.trim() || selectedTpl?.name) ?? "Agent"} hired! Ready to work.`,
      );
      selectAgent(result as unknown as string);
      onOpenChange(false);
      setSelectedKey("");
      setCustomName("");
    } catch (err) {
      toast.error("Hire failed — " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-heading flex items-center gap-2">
            <Lucide.UserPlus size={18} className="text-primary" />
            Hire an Agent
          </DialogTitle>
          <DialogDescription>
            Choose a role template to bring a new crew member aboard.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          {/* Role picker */}
          <div className="space-y-1.5">
            <Label htmlFor="role-select">Role</Label>
            <Select value={selectedKey} onValueChange={setSelectedKey}>
              <SelectTrigger id="role-select" className="w-full">
                <SelectValue placeholder="Select a role…" />
              </SelectTrigger>
              <SelectContent>
                {grouped.map(({ cat, roles }) => (
                  <div key={cat}>
                    <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                      {CATEGORY_LABELS[cat]}
                    </div>
                    {roles.map((r) => {
                      const sp = spriteForRole(r.key);
                      return (
                        <SelectItem key={r.key} value={r.key}>
                          <div className="flex items-center gap-2">
                            <span
                              className="flex h-5 w-5 items-center justify-center rounded text-[11px] font-bold"
                              style={{
                                background: `${sp.body}22`,
                                color: sp.accent,
                                border: `1px solid ${sp.body}44`,
                              }}
                            >
                              {sp.glyph}
                            </span>
                            <span>{r.name}</span>
                          </div>
                        </SelectItem>
                      );
                    })}
                    <Separator className="my-1 last:hidden" />
                  </div>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Role preview */}
          <AnimatePresence mode="wait">
            {selectedTpl && sprite && (
              <motion.div
                key={selectedTpl.key}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.15 }}
                className="rounded-lg border border-border bg-muted/30 p-3 space-y-2"
              >
                <div className="flex items-start gap-3">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-lg font-bold"
                    style={{
                      background: `${sprite.body}22`,
                      border: `1.5px solid ${sprite.body}55`,
                      color: sprite.accent,
                    }}
                  >
                    {sprite.glyph}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <RoleIcon iconName={selectedTpl.icon} color={sprite.body} size={13} />
                      <span className="text-sm font-semibold">{selectedTpl.name}</span>
                      <Badge
                        variant="outline"
                        className="ml-auto text-[10px] uppercase tracking-wide"
                      >
                        {selectedTpl.category}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[12px] text-muted-foreground leading-relaxed">
                      {selectedTpl.description}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {selectedTpl.defaultTools.slice(0, 5).map((t) => (
                        <span
                          key={t}
                          className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground"
                        >
                          {t}
                        </span>
                      ))}
                      {selectedTpl.defaultTools.length > 5 && (
                        <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          +{selectedTpl.defaultTools.length - 5}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Custom name */}
          <div className="space-y-1.5">
            <Label htmlFor="agent-name">
              Name{" "}
              <span className="text-muted-foreground text-[11px]">(optional)</span>
            </Label>
            <Input
              id="agent-name"
              placeholder="Leave blank for a random callsign…"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              maxLength={40}
            />
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
              Cancel
            </Button>
            <Button
              onClick={handleHire}
              disabled={!selectedKey || loading}
              className="gap-2"
            >
              {loading ? (
                <Lucide.Loader2 size={14} className="animate-spin" />
              ) : (
                <Lucide.Rocket size={14} />
              )}
              {loading ? "Hiring…" : "Hire Agent"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// AgentRoster
// ---------------------------------------------------------------------------

export function AgentRoster({ companyId }: { companyId: Id<"companies"> }) {
  const agents = useQuery(api.agents.listByCompany, { companyId });
  const { selectedAgentId, selectAgent } = useUIStore();
  const [hireOpen, setHireOpen] = useState(false);

  const isLoading = agents === undefined;

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2">
          <Lucide.Users size={15} className="text-primary" />
          <span className="font-heading text-sm font-semibold uppercase tracking-wide text-foreground">
            Crew
          </span>
          {!isLoading && (
            <Badge variant="outline" className="text-[10px] tabular-nums">
              {agents.length}
            </Badge>
          )}
        </div>
        <Button
          size="sm"
          variant="outline"
          className="h-7 gap-1.5 text-xs border-primary/40 text-primary hover:bg-primary/10 hover:border-primary/60"
          onClick={() => setHireOpen(true)}
          aria-label="Hire a new agent"
        >
          <Lucide.UserPlus size={12} />
          Hire
        </Button>
      </div>

      <Separator className="mx-4" />

      {/* List */}
      <ScrollArea className="flex-1 px-3 pt-2 pb-3">
        <div className="space-y-1.5">
          {isLoading ? (
            // Skeletons
            Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="flex items-start gap-3 rounded-xl border border-border p-3"
              >
                <Skeleton className="h-10 w-10 rounded-lg" />
                <div className="flex-1 space-y-2 pt-0.5">
                  <Skeleton className="h-3 w-3/4 rounded" />
                  <Skeleton className="h-2.5 w-1/2 rounded" />
                  <Skeleton className="h-4 w-20 rounded-full" />
                </div>
              </div>
            ))
          ) : agents.length === 0 ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex flex-col items-center justify-center gap-3 py-12 text-center"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-muted/30 text-2xl">
                🚀
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">No crew yet</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Hire your first agent to get operations running.
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => setHireOpen(true)}
                className="mt-1 gap-1.5"
              >
                <Lucide.UserPlus size={12} />
                Hire First Agent
              </Button>
            </motion.div>
          ) : (
            <AnimatePresence initial={false}>
              {agents.map((agent) => (
                <AgentCard
                  key={agent._id}
                  agent={agent}
                  selected={selectedAgentId === agent._id}
                  onClick={() =>
                    selectAgent(
                      selectedAgentId === agent._id ? null : agent._id,
                    )
                  }
                />
              ))}
            </AnimatePresence>
          )}
        </div>
      </ScrollArea>

      <HireDialog
        companyId={companyId}
        open={hireOpen}
        onOpenChange={setHireOpen}
      />
    </div>
  );
}
