"use client";

import { useState, useMemo } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { INTEGRATIONS, type IntegrationDef } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import * as Lucide from "lucide-react";

import {
  Card,
  CardContent,
  CardHeader,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type IntegrationMode = "sandbox" | "prod";
type ConnectionStatus = "not_connected" | "sandbox" | "connected";

interface MergedIntegration extends IntegrationDef {
  status: ConnectionStatus;
  mode?: IntegrationMode;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CATEGORY_LABELS: Record<string, string> = {
  ai: "AI & Inference",
  search: "Search",
  commerce: "Commerce",
  payments: "Payments",
  files: "Files & Docs",
  comms: "Communications",
  dev: "Developer",
  knowledge: "Knowledge",
  analytics: "Analytics",
  fulfillment: "Fulfillment",
};

const CATEGORY_ORDER = [
  "ai",
  "search",
  "analytics",
  "commerce",
  "payments",
  "fulfillment",
  "comms",
  "files",
  "knowledge",
  "dev",
];

const AUTH_METHOD_LABELS: Record<string, string> = {
  builtin: "Built-in",
  oauth: "OAuth 2.0",
  api_key: "API Key",
  none: "None",
};

const RISK_COLOR: Record<string, string> = {
  low: "text-emerald-400",
  medium: "text-amber-400",
  high: "text-destructive",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getIcon(name: string, className?: string) {
  const Icon = (Lucide as any)[name] ?? Lucide.Plug;
  return <Icon className={className} />;
}

function statusBadge(status: ConnectionStatus) {
  if (status === "connected") {
    return (
      <Badge className="bg-accent/15 text-accent border border-accent/35 text-[10px] uppercase tracking-wide">
        <Lucide.CheckCircle2 className="w-2.5 h-2.5 mr-1" />
        Live
      </Badge>
    );
  }
  if (status === "sandbox") {
    return (
      <Badge className="bg-primary/15 text-primary border border-primary/35 text-[10px] uppercase tracking-wide">
        <Lucide.FlaskConical className="w-2.5 h-2.5 mr-1" />
        Sandbox
      </Badge>
    );
  }
  return (
    <Badge className="bg-muted text-muted-foreground border border-border text-[10px] uppercase tracking-wide">
      <Lucide.Minus className="w-2.5 h-2.5 mr-1" />
      Not connected
    </Badge>
  );
}

// ---------------------------------------------------------------------------
// Connect Dialog
// ---------------------------------------------------------------------------

interface ConnectDialogProps {
  integration: MergedIntegration;
  companyId: Id<"companies">;
  onClose: () => void;
}

function ConnectDialog({ integration, companyId, onClose }: ConnectDialogProps) {
  const [mode, setMode] = useState<IntegrationMode>("sandbox");
  const [busy, setBusy] = useState(false);

  const connect = useMutation(api.integrations.connect);
  const disconnect = useMutation(api.integrations.disconnect);

  const isConnected = integration.status !== "not_connected";

  async function handleConnect() {
    setBusy(true);
    try {
      await connect({ companyId, key: integration.key, mode });
      toast.success(
        mode === "sandbox"
          ? `${integration.name} connected in sandbox mode.`
          : `${integration.name} production connection submitted for approval.`,
        { description: mode === "prod" ? "A human operator must approve before live access is granted." : undefined }
      );
      onClose();
    } catch (err: any) {
      toast.error("Connection failed", { description: err?.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    try {
      await disconnect({ companyId, key: integration.key });
      toast.success(`${integration.name} disconnected.`);
      onClose();
    } catch (err: any) {
      toast.error("Disconnect failed", { description: err?.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md glass-panel border-border/60">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 font-heading">
            <span className="flex items-center justify-center w-9 h-9 rounded-xl bg-primary/10 border border-primary/30 text-primary ring-1 ring-primary/10">
              {getIcon(integration.icon, "w-4 h-4")}
            </span>
            {integration.name}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground text-sm">
            {integration.description}
          </DialogDescription>
        </DialogHeader>

        {/* Current status */}
        <div className="glass-inset flex items-center gap-2 px-3 py-2 rounded-xl border border-border/50">
          <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">Status</span>
          <div className="ml-auto">{statusBadge(integration.status)}</div>
        </div>

        {/* Mode selector */}
        {!isConnected && (
          <div className="space-y-2">
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium pl-0.5">Connection mode</p>
            <div className="grid grid-cols-2 gap-2">
              {/* Sandbox */}
              <button
                onClick={() => setMode("sandbox")}
                className={cn(
                  "flex flex-col gap-1.5 p-3 rounded-xl border text-left transition-all duration-200",
                  mode === "sandbox"
                    ? "border-primary/55 bg-primary/10 ring-1 ring-primary/30 ring-glow"
                    : "border-border bg-muted/20 hover:border-primary/30 hover:bg-primary/5"
                )}
              >
                <div className="flex items-center gap-1.5">
                  <Lucide.FlaskConical className={cn("w-3.5 h-3.5", mode === "sandbox" ? "text-primary" : "text-muted-foreground")} />
                  <span className={cn("text-xs font-semibold", mode === "sandbox" ? "text-primary" : "text-foreground")}>Sandbox</span>
                </div>
                <p className="text-[10px] text-muted-foreground leading-tight">
                  Simulated — no real credentials or external calls. Instant access.
                </p>
              </button>

              {/* Production */}
              <button
                onClick={() => setMode("prod")}
                disabled={integration.approvalPolicy === "never"}
                className={cn(
                  "flex flex-col gap-1.5 p-3 rounded-xl border text-left transition-all duration-200",
                  integration.approvalPolicy === "never" && "opacity-40 cursor-not-allowed",
                  mode === "prod"
                    ? "border-accent/55 bg-accent/10 ring-1 ring-accent/30"
                    : "border-border bg-muted/20 hover:border-accent/30 hover:bg-accent/5"
                )}
              >
                <div className="flex items-center gap-1.5">
                  <Lucide.Zap className={cn("w-3.5 h-3.5", mode === "prod" ? "text-accent" : "text-muted-foreground")} />
                  <span className={cn("text-xs font-semibold", mode === "prod" ? "text-accent" : "text-foreground")}>Production</span>
                  <Badge className="ml-auto text-[9px] bg-primary/15 text-primary border border-primary/30 px-1 py-0 h-4">
                    Approval required
                  </Badge>
                </div>
                <p className="text-[10px] text-muted-foreground leading-tight">
                  Real credentials. Requires human operator approval before agents gain live access.
                </p>
              </button>
            </div>
          </div>
        )}

        {/* Production warning */}
        {!isConnected && mode === "prod" && (
          <div className="flex gap-2 px-3 py-2.5 rounded-xl bg-primary/8 border border-primary/25">
            <Lucide.ShieldAlert className="w-4 h-4 text-primary shrink-0 mt-0.5" />
            <p className="text-xs text-primary/80 leading-relaxed">
              Production mode submits an approval request. No agent can use real credentials until a human operator explicitly approves. All agent actions remain sandboxed in the meantime.
            </p>
          </div>
        )}

        {/* Reusable note */}
        <div className="flex gap-2 px-3 py-2.5 rounded-xl bg-muted/30 border border-border/60">
          <Lucide.Repeat2 className="w-4 h-4 text-primary/70 shrink-0 mt-0.5" />
          <p className="text-xs text-muted-foreground leading-relaxed">
            Once connected, this integration is <span className="text-foreground font-medium">reusable by all agents</span> in your company — no per-agent setup needed.
          </p>
        </div>

        {/* Auth method */}
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Lucide.KeyRound className="w-3 h-3" />
          <span>Auth method:</span>
          <span className="text-foreground font-medium">{AUTH_METHOD_LABELS[integration.authMethod] ?? integration.authMethod}</span>
          {integration.docsUrl && (
            <a
              href={integration.docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-auto flex items-center gap-1 text-primary/70 hover:text-primary transition-colors"
            >
              Docs <Lucide.ExternalLink className="w-2.5 h-2.5" />
            </a>
          )}
        </div>

        <Separator className="bg-border/50" />

        <DialogFooter className="gap-2">
          {isConnected ? (
            <>
              <Button variant="outline" onClick={onClose} className="border-border/60">
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={handleDisconnect}
                disabled={busy}
                className="gap-2"
              >
                {busy ? <Lucide.Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lucide.Unplug className="w-3.5 h-3.5" />}
                Disconnect
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={onClose} className="border-border/60">
                Cancel
              </Button>
              <Button
                onClick={handleConnect}
                disabled={busy}
                className="gap-2 bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {busy ? (
                  <Lucide.Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Lucide.Plug className="w-3.5 h-3.5" />
                )}
                {mode === "prod" ? "Submit for approval" : "Connect sandbox"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Integration Card
// ---------------------------------------------------------------------------

interface IntegrationCardProps {
  integration: MergedIntegration;
  companyId?: Id<"companies">;
  onConnect: (integration: MergedIntegration) => void;
}

function IntegrationCard({ integration, companyId, onConnect }: IntegrationCardProps) {
  const isCore = integration.isCore;
  const isConnected = integration.status !== "not_connected";

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
    >
      <Card
        className={cn(
          "relative flex flex-col gap-0 rounded-2xl overflow-hidden transition-all duration-200 group",
          "glass-panel border border-border/50",
          "hover:-translate-y-0.5 hover:shadow-xl hover:border-primary/30",
          isConnected && "border-l-2 border-l-accent/60",
          isCore && !isConnected && "border-l-2 border-l-primary/50"
        )}
      >
        {/* Specular top edge */}
        <div className="specular" />

        {/* Header */}
        <CardHeader className="p-4 pb-3 flex-row items-start gap-3 space-y-0">
          {/* Brass icon chip */}
          <div
            className={cn(
              "flex items-center justify-center w-10 h-10 rounded-xl border shrink-0 shadow-sm",
              isConnected
                ? "bg-accent/12 border-accent/35 text-accent"
                : isCore
                  ? "bg-primary/12 border-primary/30 text-primary ring-1 ring-primary/10"
                  : "bg-muted/60 border-border text-muted-foreground group-hover:text-primary group-hover:bg-primary/10 group-hover:border-primary/25 transition-all duration-200"
            )}
          >
            {getIcon(integration.icon, "w-4.5 h-4.5")}
          </div>

          {/* Name + provider */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-foreground leading-tight truncate">{integration.name}</h3>
              {isCore && (
                <Badge className="text-[9px] bg-primary/10 text-primary border border-primary/25 px-1 py-0 h-4 uppercase tracking-wide">
                  Core
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{integration.provider}</p>
          </div>

          {/* Status */}
          <div className="shrink-0">{statusBadge(integration.status)}</div>
        </CardHeader>

        <CardContent className="px-4 pb-4 space-y-3">
          {/* Description */}
          <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">{integration.description}</p>

          {/* Scopes */}
          {integration.scopes.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground/70 font-medium">Scopes</p>
              <div className="flex flex-wrap gap-1">
                {integration.scopes.map((s) => (
                  <Badge
                    key={s}
                    variant="outline"
                    className="text-[10px] px-1.5 py-0 h-4 border-border/70 text-muted-foreground font-mono"
                  >
                    {s}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {/* Tools */}
          {integration.toolDefinitions.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground/70 font-medium">Tools</p>
              <div className="flex flex-wrap gap-1">
                {integration.toolDefinitions.map((t) => (
                  <TooltipProvider key={t.name} delayDuration={200}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Badge
                          className={cn(
                            "text-[10px] px-1.5 py-0 h-4 border cursor-default",
                            t.risk === "high"
                              ? "bg-destructive/10 text-destructive border-destructive/25"
                              : t.risk === "medium"
                                ? "bg-primary/10 text-primary border-primary/25"
                                : "bg-emerald-500/10 text-emerald-400 border-emerald-500/25"
                          )}
                        >
                          {t.name}
                        </Badge>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="text-xs max-w-[180px]">
                        <p>{t.description}</p>
                        <p className={cn("mt-0.5 font-medium", RISK_COLOR[t.risk])}>
                          Risk: {t.risk}
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                ))}
              </div>
            </div>
          )}

          {/* Footer row: auth method + connect */}
          <div className="flex items-center gap-2 pt-1">
            <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground/60 bg-muted/30 rounded-lg px-2 py-1 border border-border/40">
              <Lucide.KeyRound className="w-3 h-3" />
              {AUTH_METHOD_LABELS[integration.authMethod] ?? integration.authMethod}
            </div>
            <div className="ml-auto">
              {companyId ? (
                <Button
                  size="sm"
                  variant={isConnected ? "outline" : "default"}
                  className={cn(
                    "h-7 text-xs gap-1.5 rounded-xl tactile",
                    isConnected
                      ? "border-border/60 text-muted-foreground hover:text-foreground hover:border-primary/30"
                      : "bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm"
                  )}
                  onClick={() => onConnect(integration)}
                >
                  {isConnected ? (
                    <>
                      <Lucide.Settings2 className="w-3 h-3" />
                      Manage
                    </>
                  ) : (
                    <>
                      <Lucide.Plug className="w-3 h-3" />
                      Connect
                    </>
                  )}
                </Button>
              ) : (
                <TooltipProvider delayDuration={200}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs gap-1.5 rounded-xl border-border/60 text-muted-foreground cursor-not-allowed opacity-50"
                          disabled
                        >
                          <Lucide.Plug className="w-3 h-3" />
                          Connect
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="text-xs max-w-[160px] text-center">
                      Open a company to connect integrations
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Category Group
// ---------------------------------------------------------------------------

function CategoryGroup({
  category,
  integrations,
  companyId,
  onConnect,
}: {
  category: string;
  integrations: MergedIntegration[];
  companyId?: Id<"companies">;
  onConnect: (i: MergedIntegration) => void;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-3">
        <h2 className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground">
          {CATEGORY_LABELS[category] ?? category}
        </h2>
        <div className="flex-1 h-px bg-border/50" />
        <span className="text-[10px] text-muted-foreground/40 tabular-nums">{integrations.length}</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {integrations.map((integration) => (
          <IntegrationCard
            key={integration.key}
            integration={integration}
            companyId={companyId}
            onConnect={onConnect}
          />
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Loading skeleton
// ---------------------------------------------------------------------------

function LoadingGrid() {
  return (
    <div className="space-y-8">
      {[3, 2, 4].map((count, i) => (
        <section key={i} className="space-y-3">
          <div className="flex items-center gap-3">
            <Skeleton className="h-3 w-28 rounded-full" />
            <div className="flex-1 h-px bg-border/40" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {Array.from({ length: count }).map((_, j) => (
              <Skeleton key={j} className="h-52 rounded-2xl" />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function IntegrationLibrary({ companyId }: { companyId?: Id<"companies"> }) {
  const [dialogTarget, setDialogTarget] = useState<MergedIntegration | null>(null);
  const [search, setSearch] = useState("");

  // Fetch live instances only when we have a company
  const instances = useQuery(
    api.integrations.listForCompany,
    companyId ? { companyId } : "skip"
  );

  // Merge catalog with live data
  const mergedIntegrations = useMemo<MergedIntegration[]>(() => {
    return INTEGRATIONS.map((def) => {
      if (!instances) {
        return { ...def, status: "not_connected" as ConnectionStatus };
      }
      const live = instances.find((i: any) => i.key === def.key);
      if (!live) return { ...def, status: "not_connected" as ConnectionStatus };
      const status: ConnectionStatus =
        live.status === "connected"
          ? live.mode === "prod"
            ? "connected"
            : "sandbox"
          : "not_connected";
      return { ...def, status, mode: live.mode as IntegrationMode | undefined };
    });
  }, [instances]);

  // Filter by search
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return mergedIntegrations;
    return mergedIntegrations.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.provider.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q)
    );
  }, [mergedIntegrations, search]);

  // Group by category
  const grouped = useMemo(() => {
    const map = new Map<string, MergedIntegration[]>();
    for (const cat of CATEGORY_ORDER) {
      const items = filtered.filter((i) => i.category === cat);
      if (items.length) map.set(cat, items);
    }
    // Catch any categories not in CATEGORY_ORDER
    for (const item of filtered) {
      if (!map.has(item.category)) {
        const existing = map.get(item.category) ?? [];
        map.set(item.category, [...existing, item]);
      }
    }
    return map;
  }, [filtered]);

  // Stats
  const connectedCount = mergedIntegrations.filter((i) => i.status !== "not_connected").length;
  const isLoading = companyId && instances === undefined;

  return (
    <TooltipProvider>
      <div className="flex flex-col h-full min-h-0">
        {/* ── Header ─────────────────────────────────────────────────────── */}
        <div className="px-5 pt-5 pb-4 space-y-4 shrink-0">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="font-heading text-lg font-semibold text-foreground flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-xl bg-primary/10 border border-primary/25 flex items-center justify-center text-primary">
                  <Lucide.Plug className="w-3.5 h-3.5" />
                </span>
                Integrations
              </h1>
              <p className="text-xs text-muted-foreground mt-1 max-w-lg">
                Connect APIs and services. Each integration is shared across all agents in your company — wire it once, deploy everywhere.
              </p>
            </div>

            {/* Stats pill */}
            {companyId && (
              <div className="shrink-0 neu flex flex-col items-center gap-0.5 px-4 py-2 rounded-2xl">
                {isLoading ? (
                  <Skeleton className="h-6 w-16 rounded-lg" />
                ) : (
                  <>
                    <p className="text-xl font-semibold font-heading text-foreground tabular-nums leading-none text-glow">
                      {connectedCount}
                      <span className="text-muted-foreground font-normal text-sm">
                        /{mergedIntegrations.length}
                      </span>
                    </p>
                    <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Connected</p>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Search */}
          <div className="relative max-w-sm">
            <Lucide.Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground/60 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search integrations…"
              className={cn(
                "glass-inset w-full h-9 pl-8 pr-3 rounded-xl text-sm",
                "border border-border/60",
                "text-foreground placeholder:text-muted-foreground/50",
                "focus:outline-none focus:ring-1 focus:ring-primary/45 focus:border-primary/45 transition-all"
              )}
            />
          </div>

          {/* No-company notice */}
          {!companyId && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-muted/30 border border-border/60 text-xs text-muted-foreground">
              <Lucide.Info className="w-3.5 h-3.5 text-primary/60 shrink-0" />
              Browsing in catalog mode — open a company to connect integrations.
            </div>
          )}
        </div>

        <Separator className="bg-border/50 shrink-0" />

        {/* ── Content ────────────────────────────────────────────────────── */}
        <ScrollArea className="flex-1 min-h-0">
          <div className="px-5 py-5 space-y-8">
            {isLoading ? (
              <LoadingGrid />
            ) : grouped.size === 0 ? (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col items-center justify-center py-20 gap-3 text-center"
              >
                <div className="w-14 h-14 rounded-2xl glass-panel flex items-center justify-center text-muted-foreground/40">
                  <Lucide.SearchX className="w-7 h-7" />
                </div>
                <p className="text-sm text-muted-foreground">No integrations match &ldquo;{search}&rdquo;</p>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSearch("")}
                  className="text-xs text-muted-foreground hover:text-foreground rounded-xl"
                >
                  Clear search
                </Button>
              </motion.div>
            ) : (
              <AnimatePresence mode="popLayout">
                {Array.from(grouped.entries()).map(([cat, items]) => (
                  <motion.div
                    key={cat}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                  >
                    <CategoryGroup
                      category={cat}
                      integrations={items}
                      companyId={companyId}
                      onConnect={setDialogTarget}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            )}
          </div>
        </ScrollArea>
      </div>

      {/* ── Connect dialog ────────────────────────────────────────────────── */}
      {dialogTarget && companyId && (
        <ConnectDialog
          integration={dialogTarget}
          companyId={companyId}
          onClose={() => setDialogTarget(null)}
        />
      )}
    </TooltipProvider>
  );
}
