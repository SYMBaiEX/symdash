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
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
      style={{
        background: `${color}1a`,
        color,
        border: `1px solid ${color}44`,
      }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full animate-pulse"
        style={{ background: color, boxShadow: `0 0 5px ${color}` }}
      />
      {label}
    </span>
  );
}

function MoraleBar({ morale }: { morale: number }) {
  const pct = Math.max(0, Math.min(100, morale));
  const color =
    pct >= 70 ? "#4ade80" : pct >= 40 ? "hsl(var(--primary))" : "hsl(var(--destructive))";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="flex items-center gap-1.5">
          <div
            className="h-1 flex-1 rounded-full bg-muted/50 overflow-hidden"
            style={{ minWidth: 44, maxWidth: 68 }}
          >
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${pct}%`, background: color }}
            />
          </div>
          <span className="text-[10px] tabular-nums font-semibold" style={{ color }}>
            {pct}
          </span>
        </div>
      </TooltipTrigger>
      <TooltipContent side="top">Morale {pct}/100</TooltipContent>
    </Tooltip>
  );
}

// ---------------------------------------------------------------------------
// Agent card — .neu tile, lifts on hover, ring-glow when selected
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
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.94 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      whileHover={{ y: -2 }}
      onClick={onClick}
      className={cn(
        "group relative w-full rounded-2xl text-left transition-all duration-150 tactile",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
        selected
          ? "neu-inset ring-2 ring-primary/55 ring-glow bg-primary/8"
          : "neu hover:shadow-lg",
      )}
      aria-pressed={selected}
      aria-label={`Select agent ${agent.name}`}
    >
      {/* Selected left accent bar */}
      {selected && (
        <span className="absolute left-0 top-3 bottom-3 w-0.5 rounded-full bg-primary ring-glow" />
      )}

      <div className="flex items-start gap-3 p-3">
        {/* Sprite avatar with level badge */}
        <div className="relative shrink-0">
          <div
            className="flex h-11 w-11 items-center justify-center rounded-2xl text-lg font-bold"
            style={{
              background: `radial-gradient(circle at 35% 35%, ${sprite.body}44, ${sprite.body}18)`,
              border: `1.5px solid ${sprite.body}55`,
              color: sprite.accent,
              boxShadow: selected ? `0 0 12px ${sprite.body}40` : undefined,
            }}
          >
            <span style={{ textShadow: `0 0 8px ${sprite.accent}` }}>
              {sprite.glyph}
            </span>
          </div>
          {/* Level badge */}
          <span
            className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold ring-2 ring-card"
            style={{
              background: sprite.body,
              color: sprite.accent,
            }}
          >
            {agent.level}
          </span>
        </div>

        {/* Info */}
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-bold leading-tight text-foreground">
              {agent.name}
            </span>
            {agent.isCeo && (
              <Lucide.Crown size={11} className="shrink-0 text-primary text-glow" />
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {tpl && (
              <RoleIcon iconName={tpl.icon} color={sprite.body} size={10} />
            )}
            <span className="truncate text-[11px] uppercase tracking-widest text-muted-foreground">
              {tpl?.name ?? agent.role}
            </span>
          </div>

          <StatePill state={state} />
        </div>

        {/* Right — morale */}
        <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
          <MoraleBar morale={agent.morale} />
          <span className="text-[10px] uppercase tracking-widest text-muted-foreground/50">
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
  "leadership", "research", "creative", "growth", "ops", "finance", "technical",
] as const;

const CATEGORY_LABELS: Record<string, string> = {
  leadership: "Leadership", research: "Research",  creative: "Creative",
  growth: "Growth",         ops: "Ops",            finance: "Finance",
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
      <DialogContent className="max-w-lg glass-panel rounded-3xl border-primary/20">
        <DialogHeader>
          <DialogTitle className="font-heading flex items-center gap-2 text-base">
            <div className="rounded-xl bg-primary/15 ring-1 ring-primary/25 p-1.5">
              <Lucide.UserPlus size={15} className="text-primary" />
            </div>
            Hire an Agent
          </DialogTitle>
          <DialogDescription className="text-muted-foreground text-xs">
            Choose a role template to bring a new crew member aboard.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          {/* Role picker */}
          <div className="space-y-1.5">
            <Label htmlFor="role-select" className="text-xs uppercase tracking-widest text-muted-foreground font-semibold">Role</Label>
            <Select value={selectedKey} onValueChange={setSelectedKey}>
              <SelectTrigger id="role-select" className="w-full rounded-xl glass-inset border-border/40">
                <SelectValue placeholder="Select a role…" />
              </SelectTrigger>
              <SelectContent className="glass-panel rounded-2xl border-border/30">
                {grouped.map(({ cat, roles }) => (
                  <div key={cat}>
                    <div className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-widest text-primary/70">
                      {CATEGORY_LABELS[cat]}
                    </div>
                    {roles.map((r) => {
                      const sp = spriteForRole(r.key);
                      return (
                        <SelectItem key={r.key} value={r.key} className="rounded-xl">
                          <div className="flex items-center gap-2">
                            <span
                              className="flex h-5 w-5 items-center justify-center rounded-lg text-[11px] font-bold"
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
                    <Separator className="my-1 opacity-30 last:hidden" />
                  </div>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Role preview card */}
          <AnimatePresence mode="wait">
            {selectedTpl && sprite && (
              <motion.div
                key={selectedTpl.key}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18 }}
                className="glass-inset rounded-xl p-3 space-y-2"
              >
                <div className="flex items-start gap-3">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-lg font-bold"
                    style={{
                      background: `radial-gradient(circle at 35% 35%, ${sprite.body}44, ${sprite.body}18)`,
                      border: `1.5px solid ${sprite.body}55`,
                      color: sprite.accent,
                    }}
                  >
                    {sprite.glyph}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <RoleIcon iconName={selectedTpl.icon} color={sprite.body} size={13} />
                      <span className="text-sm font-bold text-foreground">{selectedTpl.name}</span>
                      <Badge
                        variant="outline"
                        className="ml-auto text-[9px] uppercase tracking-widest border-primary/30 text-primary/80"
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
                          className="rounded-lg bg-muted/60 border border-border/40 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground"
                        >
                          {t}
                        </span>
                      ))}
                      {selectedTpl.defaultTools.length > 5 && (
                        <span className="rounded-lg bg-muted/60 border border-border/40 px-1.5 py-0.5 text-[10px] text-muted-foreground">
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
            <Label htmlFor="agent-name" className="text-xs uppercase tracking-widest text-muted-foreground font-semibold">
              Name{" "}
              <span className="text-muted-foreground/50 normal-case text-[11px]">(optional)</span>
            </Label>
            <Input
              id="agent-name"
              placeholder="Leave blank for a random callsign…"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              maxLength={40}
              className="rounded-xl glass-inset border-border/40"
            />
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-1">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
              className="rounded-xl border-border/50"
            >
              Cancel
            </Button>
            <Button
              onClick={handleHire}
              disabled={!selectedKey || loading}
              className="gap-2 rounded-xl font-semibold ring-glow"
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
      {/* Header — brushed chrome bar */}
      <div className="brushed flex items-center justify-between px-4 py-3 border-b border-border/40">
        <div className="flex items-center gap-2">
          <div className="rounded-xl bg-primary/10 ring-1 ring-primary/20 p-1">
            <Lucide.Users size={13} className="text-primary" />
          </div>
          <span className="font-heading text-sm font-bold uppercase tracking-wider text-foreground">
            Crew
          </span>
          {!isLoading && (
            <Badge
              variant="outline"
              className="text-[10px] tabular-nums border-primary/30 text-primary/70 rounded-full"
            >
              {agents.length}
            </Badge>
          )}
        </div>
        <Button
          size="sm"
          className="h-7 gap-1.5 text-xs rounded-xl neu border-0 text-primary hover:ring-glow font-semibold"
          onClick={() => setHireOpen(true)}
          aria-label="Hire a new agent"
        >
          <Lucide.UserPlus size={12} />
          Hire
        </Button>
      </div>

      {/* List */}
      <ScrollArea className="flex-1 px-2.5 pt-2 pb-3">
        <div className="space-y-2">
          {isLoading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="neu rounded-2xl flex items-start gap-3 p-3 animate-pulse"
              >
                <Skeleton className="h-11 w-11 rounded-2xl" />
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
              className="flex flex-col items-center justify-center gap-4 py-14 text-center"
            >
              <div className="glass-panel rounded-3xl flex h-16 w-16 items-center justify-center text-2xl ring-1 ring-primary/20">
                🚀
              </div>
              <div>
                <p className="text-sm font-bold text-foreground">No crew yet</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Hire your first agent to get operations running.
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => setHireOpen(true)}
                className="mt-1 gap-1.5 rounded-xl font-semibold ring-glow"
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
