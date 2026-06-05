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
  high: "text-rose-400",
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
      <Badge className="bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 text-[10px] uppercase tracking-wide">
        <Lucide.CheckCircle2 className="w-2.5 h-2.5 mr-1" />
        Live
      </Badge>
    );
  }
  if (status === "sandbox") {
    return (
      <Badge className="bg-violet-500/15 text-violet-400 border border-violet-500/30 text-[10px] uppercase tracking-wide">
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
      <DialogContent className="max-w-md bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-heading">
            <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 text-primary">
              {getIcon(integration.icon, "w-4 h-4")}
            </span>
            {integration.name}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground text-sm">
            {integration.description}
          </DialogDescription>
        </DialogHeader>

        {/* Current status */}
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/40 border border-border">
          <span className="text-xs text-muted-foreground uppercase tracking-wide font-medium">Status</span>
          <div className="ml-auto">{statusBadge(integration.status)}</div>
        </div>

        {/* Mode selector */}
        {!isConnected && (
          <div className="space-y-2">
            <p className="text-xs uppercase tracking-wide text-muted-foreground font-medium">Connection mode</p>
            <div className="grid grid-cols-2 gap-2">
              {/* Sandbox */}
              <button
                onClick={() => setMode("sandbox")}
                className={cn(
                  "flex flex-col gap-1.5 p-3 rounded-xl border text-left transition-all",
                  mode === "sandbox"
                    ? "border-violet-500/60 bg-violet-500/10 ring-1 ring-violet-500/30"
                    : "border-border bg-muted/20 hover:border-border/80"
                )}
              >
                <div className="flex items-center gap-1.5">
                  <Lucide.FlaskConical className={cn("w-3.5 h-3.5", mode === "sandbox" ? "text-violet-400" : "text-muted-foreground")} />
                  <span className={cn("text-xs font-semibold", mode === "sandbox" ? "text-violet-300" : "text-foreground")}>Sandbox</span>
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
                  "flex flex-col gap-1.5 p-3 rounded-xl border text-left transition-all",
                  integration.approvalPolicy === "never" && "opacity-40 cursor-not-allowed",
                  mode === "prod"
                    ? "border-cyan-500/60 bg-cyan-500/10 ring-1 ring-cyan-500/30"
                    : "border-border bg-muted/20 hover:border-border/80"
                )}
              >
                <div className="flex items-center gap-1.5">
                  <Lucide.Zap className={cn("w-3.5 h-3.5", mode === "prod" ? "text-cyan-400" : "text-muted-foreground")} />
                  <span className={cn("text-xs font-semibold", mode === "prod" ? "text-cyan-300" : "text-foreground")}>Production</span>
                  <Badge className="ml-auto text-[9px] bg-amber-500/15 text-amber-400 border border-amber-500/30 px-1 py-0 h-4">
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
          <div className="flex gap-2 px-3 py-2.5 rounded-lg bg-amber-500/8 border border-amber-500/25">
            <Lucide.ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-300/90 leading-relaxed">
              Production mode submits an approval request. No agent can use real credentials until a human operator explicitly approves. All agent actions remain sandboxed in the meantime.
            </p>
          </div>
        )}

        {/* Reusable note */}
        <div className="flex gap-2 px-3 py-2.5 rounded-lg bg-muted/30 border border-border">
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

        <Separator className="bg-border/60" />

        <DialogFooter className="gap-2">
          {isConnected ? (
            <>
              <Button variant="outline" onClick={onClose} className="border-border">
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
              <Button variant="outline" onClick={onClose} className="border-border">
                Cancel
              </Button>
              <Button
                onClick={handleConnect}
                disabled={busy}
                className={cn(
                  "gap-2",
                  mode === "prod"
                    ? "bg-cyan-600 hover:bg-cyan-500 text-white"
                    : "bg-primary hover:bg-primary/90 text-primary-foreground"
                )}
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
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
    >
      <Card
        className={cn(
          "relative flex flex-col gap-0 border rounded-xl overflow-hidden transition-all duration-200 group",
          "bg-card border-border hover:border-border/80",
          isConnected && "border-l-2 border-l-cyan-500/60",
          isCore && !isConnected && "border-l-2 border-l-primary/40"
        )}
      >
        {/* Header */}
        <CardHeader className="p-4 pb-3 flex-row items-start gap-3 space-y-0">
          {/* Icon */}
          <div
            className={cn(
              "flex items-center justify-center w-9 h-9 rounded-lg border shrink-0",
              isConnected
                ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-400"
                : isCore
                  ? "bg-primary/10 border-primary/20 text-primary"
                  : "bg-muted/60 border-border text-muted-foreground group-hover:text-foreground transition-colors"
            )}
          >
            {getIcon(integration.icon, "w-4 h-4")}
          </div>

          {/* Name + provider */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-foreground leading-tight truncate">{integration.name}</h3>
              {isCore && (
                <Badge className="text-[9px] bg-primary/10 text-primary border border-primary/20 px-1 py-0 h-4 uppercase tracking-wide">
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
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground/70 font-medium">Scopes</p>
              <div className="flex flex-wrap gap-1">
                {integration.scopes.map((s) => (
                  <Badge
                    key={s}
                    variant="outline"
                    className="text-[10px] px-1.5 py-0 h-4 border-border text-muted-foreground font-mono"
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
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground/70 font-medium">Tools</p>
              <div className="flex flex-wrap gap-1">
                {integration.toolDefinitions.map((t) => (
                  <TooltipProvider key={t.name} delayDuration={200}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Badge
                          className={cn(
                            "text-[10px] px-1.5 py-0 h-4 border cursor-default",
                            t.risk === "high"
                              ? "bg-rose-500/10 text-rose-400 border-rose-500/25"
                              : t.risk === "medium"
                                ? "bg-amber-500/10 text-amber-400 border-amber-500/25"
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
            <div className="flex items-center gap-1 text-[10px] text-muted-foreground/60">
              <Lucide.KeyRound className="w-3 h-3" />
              {AUTH_METHOD_LABELS[integration.authMethod] ?? integration.authMethod}
            </div>
            <div className="ml-auto">
              {companyId ? (
                <Button
                  size="sm"
                  variant={isConnected ? "outline" : "default"}
                  className={cn(
                    "h-7 text-xs gap-1.5",
                    isConnected
                      ? "border-border text-muted-foreground hover:text-foreground"
                      : "bg-primary hover:bg-primary/90 text-primary-foreground"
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
                          className="h-7 text-xs gap-1.5 border-border text-muted-foreground cursor-not-allowed opacity-50"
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
        <h2 className="text-xs uppercase tracking-widest font-semibold text-muted-foreground">
          {CATEGORY_LABELS[category] ?? category}
        </h2>
        <div className="flex-1 h-px bg-border/60" />
        <span className="text-[11px] text-muted-foreground/50">{integrations.length}</span>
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
            <Skeleton className="h-3 w-28 rounded" />
            <div className="flex-1 h-px bg-border/40" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {Array.from({ length: count }).map((_, j) => (
              <Skeleton key={j} className="h-48 rounded-xl" />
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
              <h1 className="font-heading text-lg font-semibold text-foreground flex items-center gap-2">
                <Lucide.Plug className="w-5 h-5 text-primary" />
                Integrations
              </h1>
              <p className="text-xs text-muted-foreground mt-1 max-w-lg">
                Connect APIs and services. Each integration is shared across all agents in your company — wire it once, deploy everywhere.
              </p>
            </div>

            {/* Stats */}
            {companyId && (
              <div className="shrink-0 flex flex-col items-end gap-1">
                {isLoading ? (
                  <Skeleton className="h-5 w-20 rounded" />
                ) : (
                  <>
                    <p className="text-xl font-semibold font-heading text-foreground tabular-nums">
                      {connectedCount}
                      <span className="text-muted-foreground font-normal text-sm">
                        /{mergedIntegrations.length}
                      </span>
                    </p>
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Connected</p>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Search */}
          <div className="relative">
            <Lucide.Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search integrations…"
              className={cn(
                "w-full max-w-sm h-8 pl-8 pr-3 rounded-lg text-sm",
                "bg-muted/40 border border-border",
                "text-foreground placeholder:text-muted-foreground/60",
                "focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 transition-all"
              )}
            />
          </div>

          {/* No-company notice */}
          {!companyId && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/30 border border-border text-xs text-muted-foreground">
              <Lucide.Info className="w-3.5 h-3.5 text-primary/60 shrink-0" />
              Browsing in catalog mode — open a company to connect integrations.
            </div>
          )}
        </div>

        <Separator className="bg-border/60 shrink-0" />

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
                <Lucide.SearchX className="w-8 h-8 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">No integrations match &ldquo;{search}&rdquo;</p>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSearch("")}
                  className="text-xs text-muted-foreground hover:text-foreground"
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
