"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { STATE_LABEL, type AgentState } from "@/lib/types";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "motion/react";
import * as Lucide from "lucide-react";
import { toast } from "sonner";

import { SPRING_SETTLE, TWEEN_EXIT, STAGGER, TAP } from "@/lib/motion";
import { useIsMobile } from "@/hooks/use-media-query";
import { useLiveFlash } from "@/hooks/use-live-flash";
import { announce } from "@/lib/announce";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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

import { HudMeta, HudValue } from "@/components/ui/hud-panel";
import { NumberRoll } from "@/components/ui/stat";
import { StatusBadge, type StatusKind } from "@/components/ui/status-badge";
import { SegmentedMeter } from "@/components/ui/segmented-meter";
import { EmptyState, ErrorState } from "@/components/common/states";

// ---------------------------------------------------------------------------
// Mappers
// ---------------------------------------------------------------------------

/** Map a canonical agent state onto the color-independent <StatusBadge> set. */
const STATE_TO_STATUS: Record<AgentState, StatusKind> = {
  idle: "idle",
  queued: "queued",
  routing: "working",
  working: "working",
  collaborating: "working",
  waiting_approval: "pending",
  blocked: "blocked",
  resting: "paused",
  completed: "completed",
  failed: "failed",
  paused: "paused",
};

function RoleGlyphIcon({
  iconName,
  className,
}: {
  iconName: string;
  className?: string;
}) {
  type GlyphComponent = React.ComponentType<{
    className?: string;
    "aria-hidden"?: boolean;
  }>;
  const Icon = (Lucide as Record<string, unknown>)[iconName] as
    | GlyphComponent
    | undefined;
  const Resolved = Icon ?? (Lucide.Box as unknown as GlyphComponent);
  return <Resolved aria-hidden className={className} />;
}

// ---------------------------------------------------------------------------
// Crew tile — scoreboard cover card (Apex kill-screen feel, DESIGN_BIBLE §10)
// role=gridcell, roving tabindex, hover/focus lift + glow ring + reveal stats.
// ---------------------------------------------------------------------------

function CrewTile({
  agent,
  selected,
  tabbable,
  onSelect,
  registerRef,
  onKeyDown,
}: {
  agent: Doc<"agents">;
  selected: boolean;
  tabbable: boolean;
  onSelect: () => void;
  registerRef: (el: HTMLButtonElement | null) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const tpl = roleTemplateByKey(agent.roleKey);
  const sprite = spriteForRole(agent.roleKey);
  const state = agent.currentState as AgentState;
  const status = STATE_TO_STATUS[state] ?? "idle";
  const roleName = tpl?.name ?? agent.role;

  const successPct = Math.round((agent.stats?.successRate ?? 0) * 100);
  const completed = agent.stats?.tasksCompleted ?? 0;

  // Live flash when the agent's state changes (Convex push).
  const flash = useLiveFlash(state);

  return (
    <motion.button
      type="button"
      layout
      variants={tileVariants}
      exit={{ opacity: 0, scale: 0.96, transition: TWEEN_EXIT }}
      whileTap={TAP}
      role="gridcell"
      aria-selected={selected}
      aria-label={`${agent.name}, ${roleName}, ${
        STATE_LABEL[state] ?? state
      }, level ${agent.level}, ${successPct}% success`}
      tabIndex={tabbable ? 0 : -1}
      ref={registerRef}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={cn(
        "group/tile relative isolate w-full min-w-0 max-w-full overflow-hidden rounded-2xl text-left",
        "tactile transition-[box-shadow,transform] duration-200 [transition-timing-function:var(--ease-enter)]",
        // luminance-ladder depth: solid surfaces (rows are never glass)
        selected
          ? "neu-inset ring-2 ring-primary/55 ring-glow bg-primary/[0.06]"
          : "neu hover:-translate-y-0.5 hover:ring-1 hover:ring-primary/30",
        flash.className,
      )}
    >
      {/* Selected left accent rail (3px starlight bar, §7 cards). */}
      <AnimatePresence>
        {selected && (
          <motion.span
            layoutId={`crew-accent-${agent._id}`}
            aria-hidden
            className="absolute left-0 top-3 bottom-3 w-[3px] rounded-full bg-primary ring-glow"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: TWEEN_EXIT }}
          />
        )}
      </AnimatePresence>

      <div className="flex flex-col gap-2.5 p-3 @[16rem]/roster:p-3.5">
        {/* Header — avatar + identity + status */}
        <div className="flex min-w-0 items-start gap-3">
          {/* Sprite avatar with level chip */}
          <div className="relative shrink-0">
            <div
              className="flex size-11 items-center justify-center rounded-2xl text-lg font-bold"
              style={{
                background: `radial-gradient(circle at 35% 30%, ${sprite.body}40, ${sprite.body}14)`,
                border: `1.5px solid ${sprite.body}55`,
                color: sprite.accent,
                boxShadow: selected ? `0 0 14px -2px ${sprite.body}55` : undefined,
              }}
            >
              <span style={{ textShadow: `0 0 8px ${sprite.accent}` }}>
                {sprite.glyph}
              </span>
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  className="absolute -bottom-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold tabular-nums ring-2 ring-card"
                  style={{ background: sprite.body, color: "var(--card)" }}
                >
                  {agent.level}
                </span>
              </TooltipTrigger>
              <TooltipContent side="top">Level {agent.level}</TooltipContent>
            </Tooltip>
          </div>

          {/* Identity */}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className={cn(
                  "truncate text-sm font-bold leading-tight",
                  // Active-agent name in starlight/primary (§10).
                  selected ? "text-primary text-glow" : "text-foreground",
                )}
              >
                {agent.name}
              </span>
              {agent.isCeo && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Lucide.Crown
                      aria-label="Founder"
                      className="size-3 shrink-0 text-primary text-glow"
                    />
                  </TooltipTrigger>
                  <TooltipContent side="top">Founder · CEO</TooltipContent>
                </Tooltip>
              )}
            </div>
            <div className="flex min-w-0 items-center gap-1.5">
              <RoleGlyphIcon
                iconName={tpl?.icon ?? "Box"}
                className="size-3 shrink-0 text-muted-foreground"
              />
              <HudMeta className="truncate">{roleName}</HudMeta>
            </div>
          </div>

          <StatusBadge status={status} size="sm" className="shrink-0" />
        </div>

        {/* Scoreboard — UPPER labels, big mono values (Apex kill-screen, §9/§10) */}
        <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-xl glass-inset">
          <ScoreCell label="Level" value={agent.level} flashKey={agent.level} />
          <ScoreCell
            label="Win %"
            value={successPct}
            flashKey={successPct}
            suffix="%"
            verdict={successPct >= 70 ? "good" : successPct < 40 ? "bad" : "flat"}
          />
          <ScoreCell label="Done" value={completed} flashKey={completed} />
        </dl>

        {/* Morale meter — segmented dial (§7) */}
        <SegmentedMeter
          value={agent.morale}
          max={100}
          segments={5}
          label="Morale"
          className="px-0.5"
        />
      </div>
    </motion.button>
  );
}

/** One scoreboard cell: UPPER hud-meta label over a big mono rolling value. */
function ScoreCell({
  label,
  value,
  flashKey,
  suffix,
  verdict = "flat",
}: {
  label: string;
  value: number;
  flashKey: number;
  suffix?: string;
  verdict?: "good" | "bad" | "flat";
}) {
  const flash = useLiveFlash(flashKey);
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-0.5 bg-card/40 px-1 py-2 text-center",
        flash.className,
      )}
    >
      <HudValue
        className={cn(
          "text-base",
          verdict === "good" && "text-[var(--chart-4)]",
          verdict === "bad" && "text-destructive",
          verdict === "flat" && "text-foreground",
        )}
      >
        <NumberRoll value={value} aria-hidden />
        {suffix ? <span className="text-xs opacity-60">{suffix}</span> : null}
      </HudValue>
      <HudMeta className="text-[9px]">{label}</HudMeta>
    </div>
  );
}

const tileVariants = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: SPRING_SETTLE },
};

// ---------------------------------------------------------------------------
// Crew grid — role=grid with XY keyboard nav + roving tabindex (§6)
// ---------------------------------------------------------------------------

function CrewGrid({
  agents,
  selectedAgentId,
  onSelect,
}: {
  agents: Doc<"agents">[];
  selectedAgentId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const tileRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [cols, setCols] = useState(1);
  // Roving tabindex: which tile is the single tab-stop.
  const [activeIndex, setActiveIndex] = useState(0);

  // Track the live column count so arrow-key XY nav matches the visual grid.
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const read = () => {
      const tpl = getComputedStyle(el).gridTemplateColumns;
      const n = tpl ? tpl.split(" ").filter(Boolean).length : 1;
      setCols(Math.max(1, n));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keep the active index in range as the roster grows/shrinks.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clamp the active/focus index when the roster length changes
    setActiveIndex((i) => Math.min(i, Math.max(0, agents.length - 1)));
  }, [agents.length]);

  const focusTile = useCallback((index: number) => {
    const el = tileRefs.current[index];
    if (el) {
      setActiveIndex(index);
      el.focus();
    }
  }, []);

  const handleKeyDown = useCallback(
    (index: number) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
      const last = agents.length - 1;
      let next: number | null = null;
      switch (e.key) {
        case "ArrowRight":
          next = Math.min(last, index + 1);
          break;
        case "ArrowLeft":
          next = Math.max(0, index - 1);
          break;
        case "ArrowDown":
          next = Math.min(last, index + cols);
          break;
        case "ArrowUp":
          next = Math.max(0, index - cols);
          break;
        case "Home":
          next = 0;
          break;
        case "End":
          next = last;
          break;
        default:
          return;
      }
      e.preventDefault();
      if (next !== null && next !== index) focusTile(next);
    },
    [agents.length, cols, focusTile],
  );

  return (
    <motion.div
      ref={gridRef}
      role="grid"
      aria-label="Crew roster"
      aria-rowcount={Math.ceil(agents.length / cols)}
      aria-colcount={cols}
      variants={{ animate: { transition: { staggerChildren: STAGGER.fast } } }}
      initial="initial"
      animate="animate"
      className={cn(
        "grid w-full min-w-0 gap-2.5",
        // Single column in the 240px sidebar; dense grid on the wide /agents page.
        "grid-cols-1 @[30rem]/roster:grid-cols-2 @[46rem]/roster:grid-cols-3 @[62rem]/roster:grid-cols-4",
      )}
    >
      <AnimatePresence initial={false} mode="popLayout">
        {agents.map((agent, i) => (
          <CrewTile
            key={agent._id}
            agent={agent}
            selected={selectedAgentId === agent._id}
            tabbable={i === activeIndex}
            registerRef={(el) => {
              tileRefs.current[i] = el;
            }}
            onSelect={() =>
              onSelect(selectedAgentId === agent._id ? null : agent._id)
            }
            onKeyDown={handleKeyDown(i)}
          />
        ))}
      </AnimatePresence>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Hire dialog — AAA glass surface, bottom-sheet on mobile (§7)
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
  const isMobile = useIsMobile();

  const createFromRole = useMutation(api.agents.createFromRole);
  const { selectAgent } = useUIStore();

  const selectedTpl = selectedKey ? roleTemplateByKey(selectedKey) : null;
  const sprite = selectedKey ? spriteForRole(selectedKey) : null;

  const grouped = useMemo(
    () =>
      CATEGORY_ORDER.reduce(
        (acc, cat) => {
          const roles = ROLE_TEMPLATES.filter((r) => r.category === cat);
          if (roles.length) acc.push({ cat, roles });
          return acc;
        },
        [] as { cat: string; roles: RoleTemplate[] }[],
      ),
    [],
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
      const hiredName = (customName.trim() || selectedTpl?.name) ?? "Agent";
      toast.success(`${hiredName} hired! Ready to work.`);
      announce(`${hiredName} hired and added to the crew.`);
      selectAgent(result as unknown as string);
      onOpenChange(false);
      setSelectedKey("");
      setCustomName("");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error("Hire failed — " + msg);
      announce(`Hire failed. ${msg}`, "assertive");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "glass-panel hud-sheen border-white/[0.14] p-0",
          isMobile
            ? "inset-x-0 bottom-0 top-auto max-w-none translate-x-0 translate-y-0 rounded-b-none rounded-t-3xl"
            : "max-w-lg rounded-3xl",
        )}
      >
        <div className="flex max-h-[85dvh] flex-col">
          <DialogHeader className="space-y-1.5 border-b border-white/[0.06] p-5 pb-4 text-left">
            <DialogTitle className="font-heading flex items-center gap-2.5 text-base">
              <span className="flex size-8 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/25">
                <Lucide.UserPlus aria-hidden className="size-4 text-primary" />
              </span>
              Hire an Agent
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Choose a role template to bring a new crew member aboard.
            </DialogDescription>
          </DialogHeader>

          <ScrollArea className="min-h-0 flex-1">
            <div className="space-y-4 p-5">
              {/* Role picker */}
              <div className="space-y-1.5">
                <Label
                  htmlFor="role-select"
                  className="hud-meta block"
                >
                  Role
                </Label>
                <Select value={selectedKey} onValueChange={setSelectedKey}>
                  <SelectTrigger
                    id="role-select"
                    className="glass-inset w-full rounded-xl border-white/[0.08]"
                  >
                    <SelectValue placeholder="Select a role…" />
                  </SelectTrigger>
                  <SelectContent className="glass-panel rounded-2xl border-white/[0.1]">
                    {grouped.map(({ cat, roles }, gi) => (
                      <div key={cat}>
                        {gi > 0 && (
                          <Separator className="my-1 opacity-30" />
                        )}
                        <div className="px-2 py-1.5">
                          <HudMeta className="text-primary/70">
                            {CATEGORY_LABELS[cat]}
                          </HudMeta>
                        </div>
                        {roles.map((r) => {
                          const sp = spriteForRole(r.key);
                          return (
                            <SelectItem
                              key={r.key}
                              value={r.key}
                              className="rounded-xl"
                            >
                              <span className="flex items-center gap-2">
                                <span
                                  aria-hidden
                                  className="flex size-5 items-center justify-center rounded-lg text-[11px] font-bold"
                                  style={{
                                    background: `${sp.body}22`,
                                    color: sp.accent,
                                    border: `1px solid ${sp.body}44`,
                                  }}
                                >
                                  {sp.glyph}
                                </span>
                                <span>{r.name}</span>
                              </span>
                            </SelectItem>
                          );
                        })}
                      </div>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Role preview — context reveal on selection */}
              <AnimatePresence mode="wait">
                {selectedTpl && sprite && (
                  <motion.div
                    key={selectedTpl.key}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0, transition: SPRING_SETTLE }}
                    exit={{ opacity: 0, y: -4, transition: TWEEN_EXIT }}
                    className="glass-inset space-y-2 rounded-xl p-3.5"
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className="flex size-11 shrink-0 items-center justify-center rounded-2xl text-lg font-bold"
                        style={{
                          background: `radial-gradient(circle at 35% 30%, ${sprite.body}40, ${sprite.body}14)`,
                          border: `1.5px solid ${sprite.body}55`,
                          color: sprite.accent,
                        }}
                      >
                        <span style={{ textShadow: `0 0 8px ${sprite.accent}` }}>
                          {sprite.glyph}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <RoleGlyphIcon
                            iconName={selectedTpl.icon}
                            className="size-3.5 shrink-0 text-primary"
                          />
                          <span className="truncate text-sm font-bold text-foreground">
                            {selectedTpl.name}
                          </span>
                          <Badge
                            variant="outline"
                            className="ml-auto shrink-0 rounded-[4px] border-primary/30 text-[9px] uppercase tracking-widest text-primary/80"
                          >
                            {selectedTpl.category}
                          </Badge>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                          {selectedTpl.description}
                        </p>
                        <div className="mt-2.5 flex flex-wrap gap-1">
                          {selectedTpl.defaultTools.slice(0, 5).map((t) => (
                            <span
                              key={t}
                              className="rounded-[4px] border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                            >
                              {t}
                            </span>
                          ))}
                          {selectedTpl.defaultTools.length > 5 && (
                            <span className="rounded-[4px] border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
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
                <Label htmlFor="agent-name" className="hud-meta block">
                  Name{" "}
                  <span className="text-[10px] font-normal normal-case tracking-normal text-muted-foreground/50">
                    (optional)
                  </span>
                </Label>
                <Input
                  id="agent-name"
                  placeholder="Leave blank for a random callsign…"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  maxLength={40}
                  className="glass-inset rounded-xl border-white/[0.08]"
                />
              </div>
            </div>
          </ScrollArea>

          {/* Actions — solid footer bar */}
          <div className="flex justify-end gap-2 border-t border-white/[0.06] p-5 pt-4">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
              className="h-11 rounded-xl border-white/[0.12] sm:h-9"
            >
              Cancel
            </Button>
            <Button
              onClick={handleHire}
              disabled={!selectedKey || loading}
              className="h-11 gap-2 rounded-xl font-semibold ring-glow sm:h-9"
            >
              {loading ? (
                <Lucide.Loader2 aria-hidden className="size-4 animate-spin" />
              ) : (
                <Lucide.Rocket aria-hidden className="size-4" />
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
// Loading skeleton — preserves the tile footprint (no layout shift, §8)
// ---------------------------------------------------------------------------

function CrewSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className={cn(
        "grid w-full min-w-0 gap-2.5",
        "grid-cols-1 @[30rem]/roster:grid-cols-2 @[46rem]/roster:grid-cols-3 @[62rem]/roster:grid-cols-4",
      )}
    >
      <span className="sr-only">Loading crew…</span>
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="neu space-y-2.5 rounded-2xl p-3">
          <div className="flex items-start gap-3">
            <Shimmer className="size-11 rounded-2xl" />
            <div className="flex-1 space-y-2 pt-0.5">
              <Shimmer className="h-3 w-3/4 rounded" />
              <Shimmer className="h-2.5 w-1/2 rounded" />
            </div>
            <Shimmer className="h-4 w-16 rounded-[4px]" />
          </div>
          <Shimmer className="h-14 w-full rounded-xl" />
          <Shimmer className="h-2.5 w-full rounded" />
        </div>
      ))}
    </div>
  );
}

function Shimmer({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "bg-[length:200%_100%] bg-gradient-to-r from-card via-[color-mix(in_oklch,var(--muted)_85%,var(--primary)_8%)] to-card",
        "motion-safe:animate-[skeleton-shimmer_1.4s_linear_infinite]",
        "motion-reduce:bg-muted/60 motion-reduce:bg-none",
        className,
      )}
    />
  );
}

// ---------------------------------------------------------------------------
// AgentRoster
// ---------------------------------------------------------------------------

export function AgentRoster({ companyId }: { companyId: Id<"companies"> }) {
  const agents = useQuery(api.agents.listByCompany, { companyId });
  const { selectedAgentId, selectAgent } = useUIStore();
  const [hireOpen, setHireOpen] = useState(false);
  // Local nonce to force a re-subscribe on retry (Convex auto-recovers, but this
  // gives the user an explicit recovery affordance without changing the query).
  const [retryNonce, setRetryNonce] = useState(0);

  const isLoading = agents === undefined;
  const count = agents?.length ?? 0;
  const activeCount = useMemo(
    () =>
      (agents ?? []).filter((a) => {
        const s = a.currentState as AgentState;
        return s === "working" || s === "routing" || s === "collaborating";
      }).length,
    [agents],
  );

  return (
    <div className="@container/roster flex h-full min-h-0 flex-col">
      {/* Header — brushed chrome command bar */}
      <header className="brushed flex items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-xl bg-primary/10 ring-1 ring-primary/20">
            <Lucide.Users aria-hidden className="size-3.5 text-primary" />
          </span>
          <span className="font-heading truncate text-sm font-bold uppercase tracking-wider text-foreground">
            Crew
          </span>
          {!isLoading && count > 0 && (
            <span className="flex items-baseline gap-1 rounded-full border border-primary/30 bg-primary/[0.06] px-2 py-0.5">
              <HudValue className="text-xs leading-none text-primary">
                <NumberRoll value={count} aria-hidden />
              </HudValue>
              {activeCount > 0 && (
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  · {activeCount} active
                </span>
              )}
            </span>
          )}
        </div>
        <Button
          size="sm"
          onClick={() => setHireOpen(true)}
          aria-label="Hire a new agent"
          className="neu h-8 shrink-0 gap-1.5 rounded-xl border-0 text-xs font-semibold text-primary hover:ring-glow"
        >
          <Lucide.UserPlus aria-hidden className="size-3.5" />
          <span className="hidden @[14rem]/roster:inline">Hire</span>
        </Button>
      </header>

      {/* List */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-2.5 pb-3 pt-2.5">
          <AnimatePresence mode="wait" initial={false}>
            {isLoading ? (
              <motion.div
                key="loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: TWEEN_EXIT }}
                transition={{ duration: 0.2 }}
              >
                <CrewSkeleton />
              </motion.div>
            ) : agents === null ? (
              <motion.div
                key="error"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: TWEEN_EXIT }}
              >
                <ErrorState
                  title="Crew unavailable"
                  description="We couldn’t reach the roster. Check your connection and try again."
                  onRetry={() => setRetryNonce((n) => n + 1)}
                  key={retryNonce}
                />
              </motion.div>
            ) : count === 0 ? (
              <motion.div
                key="empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: TWEEN_EXIT }}
              >
                <EmptyState
                  icon={Lucide.Rocket}
                  title="No crew yet"
                  description="Hire your first agent to get operations running on the deck."
                  action={
                    <Button
                      onClick={() => setHireOpen(true)}
                      className="gap-1.5 rounded-xl font-semibold ring-glow"
                    >
                      <Lucide.UserPlus aria-hidden className="size-4" />
                      Hire First Agent
                    </Button>
                  }
                />
              </motion.div>
            ) : (
              <motion.div
                key="grid"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: TWEEN_EXIT }}
                transition={{ duration: 0.2 }}
              >
                <CrewGrid
                  agents={agents}
                  selectedAgentId={selectedAgentId}
                  onSelect={selectAgent}
                />
              </motion.div>
            )}
          </AnimatePresence>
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
