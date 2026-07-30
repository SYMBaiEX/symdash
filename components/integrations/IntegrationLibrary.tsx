"use client";

import * as React from "react";
import { useState, useMemo, useId, useEffect } from "react";
import { useQuery, useMutation, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { INTEGRATIONS, integrationByKey, type IntegrationDef } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import * as Lucide from "lucide-react";

import { announce } from "@/lib/announce";
import {
  listContainer,
  listItem,
  fadeRise,
  panelEnter,
  TAP,
} from "@/lib/motion";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";

import { StatusBadge, type StatusKind } from "@/components/ui/status-badge";
import {
  EmptyState,
  ErrorState,
  SkeletonCard,
} from "@/components/common/states";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type IntegrationMode = "sandbox" | "prod";
/**
 * Display status derived from the companyIntegrations row:
 *   connected        — DB status "connected" + mode "prod" (live)
 *   sandbox          — DB status "connected" + mode "sandbox" (simulated)
 *   pending_approval — DB status "sandbox" (a prod request awaits approval)
 *   error            — DB status "error" (lastErrorMessage explains why)
 *   not_connected    — no row / DB status "not_connected"
 */
type ConnectionStatus =
  | "not_connected"
  | "sandbox"
  | "pending_approval"
  | "connected"
  | "error";
type LibraryStatusFilter =
  | "all"
  | "connected"
  | "attention"
  | "available";

interface MergedIntegration extends IntegrationDef {
  status: ConnectionStatus;
  mode?: IntegrationMode;
  /** Why the connection errored (e.g. a rejected prod request). */
  lastErrorMessage?: string | null;
  /** True when an undecided prod-approval row exists for this integration. */
  pendingApproval?: boolean;
  /** OAuth: the connected external account ("@login", workspace name). */
  accountLabel?: string | null;
  /** True for providers registered via registerCustomProvider (DB-backed). */
  _isCustom?: boolean;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CATEGORY_LABELS: Record<string, string> = {
  ai: "AI & Inference",
  ops: "Operations",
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
  "ops",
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

/** Connection status → canonical StatusBadge kind (color + shape + icon + label). */
const STATUS_KIND: Record<ConnectionStatus, StatusKind> = {
  connected: "active", // verdigris circle + check — live in production
  sandbox: "working", // starlight circle + spinner — simulated
  pending_approval: "warning", // amber triangle — prod request awaits a human
  error: "error", // coral octagon — see lastErrorMessage
  not_connected: "idle", // muted square + minus — not connected
};

const STATUS_LABEL: Record<ConnectionStatus, string> = {
  connected: "Live",
  sandbox: "Sandbox",
  pending_approval: "Sandbox / awaiting approval",
  error: "Error",
  not_connected: "Not connected",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getIcon(name: string, className?: string) {
  const Icon = (Lucide as unknown as Record<string, React.ElementType>)[name] ?? Lucide.Plug;
  return <Icon className={className} aria-hidden />;
}

// ---------------------------------------------------------------------------
// Credential Vault — encrypted API keys, stored in Convex (no env vars).
// Add a key, pick the active one from the list, delete keys. Secrets are
// AES-256-GCM encrypted server-side and never returned — only label + last-4.
// ---------------------------------------------------------------------------

function CredentialVault({
  integration,
  companyId,
}: {
  integration: MergedIntegration;
  companyId: Id<"companies">;
}) {
  const credentials = useQuery(api.credentials.listCredentials, {
    companyId,
    integrationKey: integration.key,
  });
  const saveCredential = useAction(api.credentials.saveCredential);
  const setActive = useMutation(api.credentials.setActiveCredential);
  const deleteCred = useMutation(api.credentials.deleteCredential);

  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const labelId = useId();
  const keyId = useId();

  const isLoading = credentials === undefined;
  const list = Array.isArray(credentials) ? credentials : [];

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const key = apiKey.trim();
    if (!key || saving) return;
    setSaving(true);
    try {
      await saveCredential({
        companyId,
        integrationKey: integration.key,
        label: label.trim() || "Default",
        apiKey: key,
      });
      toast.success(`Key saved to ${integration.name}.`, {
        description: "Encrypted and set as the active credential.",
      });
      announce(`API key saved for ${integration.name}.`);
      setLabel("");
      setApiKey("");
      setShowKey(false);
    } catch (err) {
      const detail = err instanceof Error ? err.message : undefined;
      toast.error("Couldn’t save key", { description: detail });
      announce(`Failed to save key for ${integration.name}.`, "assertive");
    } finally {
      setSaving(false);
    }
  }

  async function handleSetActive(id: Id<"integrationCredentials">) {
    setBusyId(id);
    try {
      await setActive({
        companyId,
        integrationKey: integration.key,
        credentialId: id,
      });
      announce("Active credential updated.");
    } catch (err) {
      const detail = err instanceof Error ? err.message : undefined;
      toast.error("Couldn’t switch active key", { description: detail });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: Id<"integrationCredentials">) {
    setBusyId(id);
    try {
      await deleteCred({ credentialId: id });
      toast.success("Key removed.");
      announce("API key removed.");
    } catch (err) {
      const detail = err instanceof Error ? err.message : undefined;
      toast.error("Couldn’t remove key", { description: detail });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <p className="hud-meta text-muted-foreground">API keys</p>
        <div className="h-px flex-1 bg-white/[0.06]" />
        {!isLoading && list.length > 0 && (
          <span className="text-[10px] tabular-nums text-muted-foreground/60">
            {list.length} stored
          </span>
        )}
      </div>

      {/* Stored credentials */}
      {isLoading ? (
        <div className="space-y-2" role="status" aria-busy="true">
          <span className="sr-only">Loading stored keys…</span>
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-11 animate-pulse rounded-xl border border-white/[0.06] bg-white/[0.03]"
            />
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border border-dashed border-white/[0.1] bg-white/[0.02] px-3 py-3 text-xs text-muted-foreground">
          <Lucide.KeyRound aria-hidden className="size-3.5 shrink-0 text-primary/60" />
          No keys yet — add one below to activate {integration.name}.
        </div>
      ) : (
        <ul
          className="space-y-2"
          role="radiogroup"
          aria-label={`Active ${integration.name} key`}
        >
          {list.map((cred) => {
            const rowBusy = busyId === cred.id;
            return (
              <li key={cred.id}>
                <div
                  className={cn(
                    "flex items-center gap-3 rounded-xl border px-3 py-2",
                    "[transition:border-color_var(--dur-fast)_var(--ease-enter),background-color_var(--dur-fast)_var(--ease-enter)]",
                    cred.isActive
                      ? "border-[var(--color-status-running)]/45 bg-[var(--color-status-running)]/[0.08]"
                      : "border-white/[0.08] bg-white/[0.03]",
                  )}
                >
                  {/* Active selector (radio) */}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={cred.isActive}
                    aria-label={
                      cred.isActive
                        ? `${cred.label} is the active key`
                        : `Use ${cred.label} as the active key`
                    }
                    disabled={rowBusy || cred.isActive}
                    onClick={() => handleSetActive(cred.id)}
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full border",
                      "focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:outline-none",
                      cred.isActive
                        ? "border-[var(--color-status-running)] bg-[var(--color-status-running)]/20"
                        : "border-white/20 hover:border-primary/50",
                      rowBusy && "opacity-50",
                    )}
                  >
                    {cred.isActive && (
                      <span className="size-2 rounded-full bg-[var(--color-status-running)]" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-foreground">
                        {cred.label}
                      </span>
                      {cred.isActive && (
                        <span className="inline-flex h-4 shrink-0 items-center rounded-[4px] border border-[var(--color-status-running)]/35 bg-[var(--color-status-running)]/12 px-1 text-[9px] font-semibold tracking-[0.06em] text-[var(--color-status-running)] uppercase">
                          Active
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      ••••&thinsp;{cred.last4 || "????"}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDelete(cred.id)}
                    disabled={rowBusy}
                    aria-label={`Delete ${cred.label}`}
                    className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground",
                      "focus-visible:ring-2 focus-visible:ring-destructive/50 focus-visible:outline-none",
                      "[transition:color_var(--dur-fast)_var(--ease-enter),background-color_var(--dur-fast)_var(--ease-enter)]",
                      "hover:bg-destructive/10 hover:text-destructive",
                      rowBusy && "opacity-50",
                    )}
                  >
                    {rowBusy ? (
                      <Lucide.Loader2 aria-hidden className="size-3.5 animate-spin" />
                    ) : (
                      <Lucide.Trash2 aria-hidden className="size-3.5" />
                    )}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Add-key form */}
      <form
        onSubmit={handleAdd}
        className="space-y-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3"
      >
        <div className="space-y-1.5">
          <label htmlFor={labelId} className="hud-meta text-muted-foreground/80">
            Label
          </label>
          <input
            id={labelId}
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Production key"
            autoComplete="off"
            className={cn(
              "glass-inset h-10 w-full rounded-lg border border-white/[0.08] px-3 text-sm",
              "text-foreground placeholder:text-muted-foreground/50",
              "focus:border-primary/45 focus:ring-1 focus:ring-primary/45 focus:outline-none",
            )}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={keyId} className="hud-meta text-muted-foreground/80">
            API key
          </label>
          <div className="relative">
            <input
              id={keyId}
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Paste the secret key"
              autoComplete="off"
              spellCheck={false}
              className={cn(
                "glass-inset h-10 w-full rounded-lg border border-white/[0.08] pr-10 pl-3 font-mono text-sm",
                "text-foreground placeholder:text-muted-foreground/50 placeholder:font-sans",
                "focus:border-primary/45 focus:ring-1 focus:ring-primary/45 focus:outline-none",
              )}
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              aria-label={showKey ? "Hide key" : "Show key"}
              className={cn(
                "absolute top-1/2 right-1 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground",
                "focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:outline-none hover:text-foreground",
              )}
            >
              {showKey ? (
                <Lucide.EyeOff aria-hidden className="size-3.5" />
              ) : (
                <Lucide.Eye aria-hidden className="size-3.5" />
              )}
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2 pt-0.5">
          <Lucide.ShieldCheck
            aria-hidden
            className="size-3 shrink-0 text-[var(--chart-4)]"
          />
          <p className="text-[10px] leading-tight text-muted-foreground">
            Encrypted at rest. The full key is never shown again.
          </p>
          <Button
            type="submit"
            size="sm"
            disabled={!apiKey.trim() || saving}
            className="ml-auto h-8 gap-1.5 text-xs"
          >
            {saving ? (
              <Lucide.Loader2 aria-hidden className="size-3.5 animate-spin" />
            ) : (
              <Lucide.Plus aria-hidden className="size-3.5" />
            )}
            Add key
          </Button>
        </div>
      </form>
    </div>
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
  const groupId = useId();
  const modeGroupId = useId();

  const connect = useMutation(api.integrations.connect);
  const disconnect = useMutation(api.integrations.disconnect);
  const switchMode = useMutation(api.integrations.setMode);
  const startOAuth = useAction(api.integrations.startOAuth);
  const revokeOAuth = useAction(api.integrations.revokeAndDisconnect);
  const oauthReady = useQuery(api.integrations.oauthAvailability, {});

  const isConnected = integration.status !== "not_connected";
  const prodLocked = integration.approvalPolicy === "never";
  const isApiKey = integration.authMethod === "api_key";
  const isOAuth = integration.authMethod === "oauth";
  // OAuth needs a client id on the deployment; undefined while loading.
  const oauthConfigured = isOAuth ? oauthReady?.[integration.key] === true : true;
  // A prod request is in flight — block duplicate submissions until decided.
  const awaitingApproval =
    integration.status === "pending_approval" ||
    Boolean(integration.pendingApproval);
  const currentMode: IntegrationMode = integration.mode ?? "sandbox";

  async function handleConnect() {
    setBusy(true);
    try {
      // OAuth providers leave the app: mint the state + bounce to the
      // provider's consent screen; /integrations/callback finishes the dance.
      if (isOAuth) {
        const res = await startOAuth({
          companyId,
          integrationKey: integration.key,
          returnOrigin: window.location.origin,
        });
        if (!res.configured) {
          toast.error(`${integration.name} OAuth isn't configured`, {
            description:
              "Set the provider's OAuth client id/secret on the Convex deployment first.",
          });
          setBusy(false);
          return;
        }
        announce(`Redirecting to ${integration.name} to authorize…`);
        window.location.href = res.url;
        return; // navigating away — no further UI updates
      }

      await connect({ companyId, key: integration.key, mode });
      const msg =
        mode === "sandbox"
          ? `${integration.name} connected in sandbox mode.`
          : `${integration.name} production connection submitted for approval.`;
      toast.success(msg, {
        description:
          mode === "prod"
            ? "A human operator must approve before live access is granted."
            : undefined,
      });
      announce(msg);
      onClose();
    } catch (err) {
      const detail = err instanceof Error ? err.message : undefined;
      toast.error("Connection failed", { description: detail });
      announce(`Connection failed for ${integration.name}.`, "assertive");
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    try {
      // OAuth disconnect revokes the grant at the provider too.
      if (isOAuth) {
        await revokeOAuth({ companyId, integrationKey: integration.key });
      } else {
        await disconnect({ companyId, key: integration.key });
      }
      toast.success(`${integration.name} disconnected.`);
      announce(`${integration.name} disconnected.`);
      onClose();
    } catch (err) {
      const detail = err instanceof Error ? err.message : undefined;
      toast.error("Disconnect failed", { description: detail });
      announce(`Disconnect failed for ${integration.name}.`, "assertive");
    } finally {
      setBusy(false);
    }
  }

  /** Sandbox ↔ production switch for an existing connection (setMode). */
  async function handleModeSwitch(next: IntegrationMode) {
    if (busy || next === currentMode) return;
    setBusy(true);
    try {
      await switchMode({ companyId, key: integration.key, mode: next });
      const needsApproval = next === "prod" && !prodLocked;
      const msg = needsApproval
        ? `${integration.name} production access submitted for approval.`
        : `${integration.name} switched to ${next === "prod" ? "production" : "sandbox"} mode.`;
      toast.success(msg, {
        description: needsApproval
          ? "The connection stays sandboxed until a human operator approves."
          : undefined,
      });
      announce(msg);
      onClose();
    } catch (err) {
      const detail = err instanceof Error ? err.message : undefined;
      toast.error("Mode switch failed", { description: detail });
      announce(`Mode switch failed for ${integration.name}.`, "assertive");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="w-[min(100vw,38rem)] gap-0 overflow-hidden p-0 sm:max-w-xl"
      >
        <SheetHeader className="border-b border-white/[0.07] px-4 py-4 pr-14 sm:px-5">
          <SheetTitle className="flex items-center gap-3 font-heading text-lg">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary ring-1 ring-primary/10 [&>svg]:size-4">
              {getIcon(integration.icon)}
            </span>
            <span className="min-w-0 truncate">{integration.name}</span>
          </SheetTitle>
          <SheetDescription className="pl-[3.25rem] text-sm text-muted-foreground">
            {integration.description}
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        {/* Current status */}
        <div className="glass-inset flex items-center gap-2 rounded-xl border border-white/[0.06] px-3 py-2">
          <span className="hud-meta text-muted-foreground">Status</span>
          {integration.accountLabel && (
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              · <span className="font-medium text-foreground">{integration.accountLabel}</span>
            </span>
          )}
          <div className="ml-auto">
            <StatusBadge
              status={STATUS_KIND[integration.status]}
              label={STATUS_LABEL[integration.status]}
            />
          </div>
        </div>

        {/* Connection error — surface lastErrorMessage (e.g. a rejected prod request). */}
        {integration.status === "error" && integration.lastErrorMessage && (
          <div className="flex gap-2 rounded-xl border border-destructive/25 bg-destructive/[0.08] px-3 py-2.5">
            <Lucide.TriangleAlert
              aria-hidden
              className="mt-0.5 size-4 shrink-0 text-destructive"
            />
            <p className="text-xs leading-relaxed text-destructive/90">
              {integration.lastErrorMessage}
            </p>
          </div>
        )}

        {/* Mode switch — sandbox ↔ production for an existing connection. */}
        {isConnected && (
          <div className="space-y-2">
            <p id={modeGroupId} className="hud-meta pl-0.5 text-muted-foreground">
              Mode
            </p>
            <div
              role="radiogroup"
              aria-labelledby={modeGroupId}
              className="grid grid-cols-2 gap-2"
            >
              {/* Sandbox */}
              <motion.button
                type="button"
                role="radio"
                aria-checked={currentMode === "sandbox"}
                whileTap={TAP}
                disabled={busy}
                onClick={() => void handleModeSwitch("sandbox")}
                className={cn(
                  "tactile flex min-h-[44px] flex-col gap-1 rounded-xl border p-3 text-left",
                  "[transition:background-color_var(--dur-fast)_var(--ease-enter),border-color_var(--dur-fast)_var(--ease-enter)]",
                  busy && "opacity-60",
                  currentMode === "sandbox"
                    ? "border-primary/55 bg-primary/10 ring-1 ring-primary/30 ring-glow"
                    : "border-white/[0.08] bg-white/[0.03] hover:border-primary/30 hover:bg-primary/5",
                )}
              >
                <span className="flex items-center gap-1.5">
                  <Lucide.FlaskConical
                    aria-hidden
                    className={cn(
                      "size-3.5",
                      currentMode === "sandbox"
                        ? "text-primary"
                        : "text-muted-foreground",
                    )}
                  />
                  <span
                    className={cn(
                      "text-xs font-semibold",
                      currentMode === "sandbox" ? "text-primary" : "text-foreground",
                    )}
                  >
                    Sandbox
                  </span>
                </span>
                <span className="text-[11px] leading-tight text-muted-foreground">
                  Simulated — no real external calls.
                </span>
              </motion.button>

              {/* Production */}
              <motion.button
                type="button"
                role="radio"
                aria-checked={currentMode === "prod"}
                whileTap={prodLocked || awaitingApproval ? undefined : TAP}
                disabled={busy || prodLocked || awaitingApproval}
                onClick={() => void handleModeSwitch("prod")}
                className={cn(
                  "tactile flex min-h-[44px] flex-col gap-1 rounded-xl border p-3 text-left",
                  "[transition:background-color_var(--dur-fast)_var(--ease-enter),border-color_var(--dur-fast)_var(--ease-enter)]",
                  (busy || prodLocked || awaitingApproval) &&
                    "cursor-not-allowed opacity-50",
                  currentMode === "prod"
                    ? "border-accent/55 bg-accent/10 ring-1 ring-accent/30"
                    : "border-white/[0.08] bg-white/[0.03] hover:border-accent/30 hover:bg-accent/5",
                )}
              >
                <span className="flex items-center gap-1.5">
                  <Lucide.Zap
                    aria-hidden
                    className={cn(
                      "size-3.5",
                      currentMode === "prod" ? "text-accent" : "text-muted-foreground",
                    )}
                  />
                  <span
                    className={cn(
                      "text-xs font-semibold",
                      currentMode === "prod" ? "text-accent" : "text-foreground",
                    )}
                  >
                    Production
                  </span>
                  {awaitingApproval ? (
                    <span className="ml-auto inline-flex h-4 items-center rounded-[4px] border border-[var(--color-status-warning)]/35 bg-[var(--color-status-warning)]/12 px-1 text-[9px] font-semibold tracking-[0.06em] text-[var(--color-status-warning)] uppercase">
                      Pending
                    </span>
                  ) : (
                    !prodLocked &&
                    currentMode !== "prod" && (
                      <span className="ml-auto inline-flex h-4 items-center rounded-[4px] border border-primary/30 bg-primary/12 px-1 text-[9px] font-semibold tracking-[0.06em] text-primary uppercase">
                        Approval
                      </span>
                    )
                  )}
                </span>
                <span className="text-[11px] leading-tight text-muted-foreground">
                  {prodLocked
                    ? "Built-in — sandbox only."
                    : "Real credentials. Needs operator approval."}
                </span>
              </motion.button>
            </div>

            {/* Pending-approval banner — explains why prod is disabled. */}
            {awaitingApproval && (
              <div className="flex gap-2 rounded-xl border border-[var(--color-status-warning)]/25 bg-[var(--color-status-warning)]/[0.08] px-3 py-2.5">
                <Lucide.Hourglass
                  aria-hidden
                  className="mt-0.5 size-4 shrink-0 text-[var(--color-status-warning)]"
                />
                <p className="text-xs leading-relaxed text-[var(--color-status-warning)]/90">
                  A production request is awaiting operator approval. The
                  connection stays sandboxed until it&apos;s decided — you can&apos;t
                  submit another request in the meantime.
                </p>
              </div>
            )}
          </div>
        )}

        {/* API-key vault — store/select/manage encrypted keys (no env vars). */}
        {isApiKey && (
          <CredentialVault integration={integration} companyId={companyId} />
        )}

        {/* OAuth — the connect button leaves for the provider's consent screen;
            production access still goes through the approval ceremony after
            the account is linked. */}
        {isOAuth && !isConnected && (
          <div
            className={cn(
              "flex gap-2 rounded-xl border px-3 py-2.5",
              oauthConfigured
                ? "border-white/[0.06] bg-white/[0.02]"
                : "border-[var(--color-status-warning)]/25 bg-[var(--color-status-warning)]/[0.08]",
            )}
          >
            {oauthConfigured ? (
              <Lucide.ExternalLink aria-hidden className="mt-0.5 size-4 shrink-0 text-primary/70" />
            ) : (
              <Lucide.TriangleAlert
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-[var(--color-status-warning)]"
              />
            )}
            <p className="text-xs leading-relaxed text-muted-foreground">
              {oauthConfigured ? (
                <>
                  You&apos;ll be sent to{" "}
                  <span className="font-medium text-foreground">{integration.provider}</span> to
                  authorize, then returned here. Production access still requires operator
                  approval after the account is linked.
                </>
              ) : (
                <>
                  This deployment has no OAuth app configured for{" "}
                  <span className="font-medium text-foreground">{integration.name}</span>. Set the
                  provider&apos;s client id + secret as Convex environment variables to enable it.
                </>
              )}
            </p>
          </div>
        )}

        {/* Mode selector — radiogroup (color + icon + label, keyboard-reachable).
            OAuth skips it: the post-callback approval ceremony decides prod. */}
        {!isApiKey && !isOAuth && !isConnected && (
          <div className="space-y-2">
            <p id={groupId} className="hud-meta pl-0.5 text-muted-foreground">
              Connection mode
            </p>
            <div
              role="radiogroup"
              aria-labelledby={groupId}
              className="grid grid-cols-2 gap-2"
            >
              {/* Sandbox */}
              <motion.button
                type="button"
                role="radio"
                aria-checked={mode === "sandbox"}
                whileTap={TAP}
                onClick={() => setMode("sandbox")}
                className={cn(
                  "tactile flex min-h-[44px] flex-col gap-1.5 rounded-xl border p-3 text-left",
                  "[transition:background-color_var(--dur-fast)_var(--ease-enter),border-color_var(--dur-fast)_var(--ease-enter)]",
                  mode === "sandbox"
                    ? "border-primary/55 bg-primary/10 ring-1 ring-primary/30 ring-glow"
                    : "border-white/[0.08] bg-white/[0.03] hover:border-primary/30 hover:bg-primary/5",
                )}
              >
                <span className="flex items-center gap-1.5">
                  <Lucide.FlaskConical
                    aria-hidden
                    className={cn(
                      "size-3.5",
                      mode === "sandbox" ? "text-primary" : "text-muted-foreground",
                    )}
                  />
                  <span
                    className={cn(
                      "text-xs font-semibold",
                      mode === "sandbox" ? "text-primary" : "text-foreground",
                    )}
                  >
                    Sandbox
                  </span>
                </span>
                <span className="text-[11px] leading-tight text-muted-foreground">
                  Simulated — no real credentials or external calls. Instant access.
                </span>
              </motion.button>

              {/* Production */}
              <motion.button
                type="button"
                role="radio"
                aria-checked={mode === "prod"}
                whileTap={prodLocked ? undefined : TAP}
                onClick={() => setMode("prod")}
                disabled={prodLocked}
                className={cn(
                  "tactile flex min-h-[44px] flex-col gap-1.5 rounded-xl border p-3 text-left",
                  "[transition:background-color_var(--dur-fast)_var(--ease-enter),border-color_var(--dur-fast)_var(--ease-enter)]",
                  prodLocked && "cursor-not-allowed opacity-40",
                  mode === "prod"
                    ? "border-accent/55 bg-accent/10 ring-1 ring-accent/30"
                    : "border-white/[0.08] bg-white/[0.03] hover:border-accent/30 hover:bg-accent/5",
                )}
              >
                <span className="flex items-center gap-1.5">
                  <Lucide.Zap
                    aria-hidden
                    className={cn(
                      "size-3.5",
                      mode === "prod" ? "text-accent" : "text-muted-foreground",
                    )}
                  />
                  <span
                    className={cn(
                      "text-xs font-semibold",
                      mode === "prod" ? "text-accent" : "text-foreground",
                    )}
                  >
                    Production
                  </span>
                  <span className="ml-auto inline-flex h-4 items-center rounded-[4px] border border-primary/30 bg-primary/12 px-1 text-[9px] font-semibold tracking-[0.06em] text-primary uppercase">
                    Approval
                  </span>
                </span>
                <span className="text-[11px] leading-tight text-muted-foreground">
                  Real credentials. Requires human operator approval before agents gain live
                  access.
                </span>
              </motion.button>
            </div>
          </div>
        )}

        {/* Production warning */}
        <AnimatePresence initial={false}>
          {!isApiKey && !isOAuth && !isConnected && mode === "prod" && (
            <motion.div
              key="prod-warning"
              variants={fadeRise}
              initial="initial"
              animate="animate"
              exit="exit"
              className="flex gap-2 rounded-xl border border-primary/25 bg-primary/[0.08] px-3 py-2.5"
            >
              <Lucide.ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
              <p className="text-xs leading-relaxed text-primary/80">
                Production mode submits an approval request. No agent can use real credentials
                until a human operator explicitly approves. All agent actions remain sandboxed in
                the meantime.
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Reusable note */}
        <div className="flex gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
          <Lucide.Repeat2 aria-hidden className="mt-0.5 size-4 shrink-0 text-primary/70" />
          <p className="text-xs leading-relaxed text-muted-foreground">
            {isApiKey ? (
              <>
                The <span className="font-medium text-foreground">active key</span> is shared by
                every agent and workflow in your company — switch or revoke it here anytime.
              </>
            ) : (
              <>
                Once connected, this integration is{" "}
                <span className="font-medium text-foreground">reusable by all agents</span> in your
                company — no per-agent setup needed.
              </>
            )}
          </p>
        </div>

        {/* Auth method */}
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Lucide.KeyRound aria-hidden className="size-3" />
          <span>Auth method:</span>
          <span className="font-medium text-foreground">
            {AUTH_METHOD_LABELS[integration.authMethod] ?? integration.authMethod}
          </span>
          {integration.docsUrl && (
            <a
              href={integration.docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-auto inline-flex items-center gap-1 rounded-sm text-primary/70 transition-colors hover:text-primary"
            >
              Docs <Lucide.ExternalLink aria-hidden className="size-2.5" />
            </a>
          )}
        </div>

        {(integration.toolDefinitions.length > 0 ||
          integration.scopes.length > 0) && (
          <div className="glass-inset space-y-3 rounded-xl border border-white/[0.06] p-3">
            <div className="flex items-center gap-2">
              <Lucide.WandSparkles
                aria-hidden
                className="size-3.5 text-primary"
              />
              <p className="hud-meta text-foreground">Agent capabilities</p>
              <span className="ml-auto text-[10px] text-muted-foreground">
                {integration.toolDefinitions.length} tool
                {integration.toolDefinitions.length === 1 ? "" : "s"}
              </span>
            </div>
            {integration.toolDefinitions.length > 0 ? (
              <div className="grid gap-1.5 sm:grid-cols-2">
                {integration.toolDefinitions.map((tool) => (
                  <div
                    key={tool.name}
                    className="rounded-lg border border-white/[0.06] bg-white/[0.025] px-2.5 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <p className="truncate font-mono text-[11px] font-medium text-foreground">
                        {tool.name}
                      </p>
                      <span
                        className={cn(
                          "ml-auto size-1.5 shrink-0 rounded-full",
                          tool.risk === "high"
                            ? "bg-destructive"
                            : tool.risk === "medium"
                              ? "bg-amber-400"
                              : "bg-[var(--chart-4)]",
                        )}
                        aria-label={`${tool.risk} risk`}
                      />
                    </div>
                    <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-muted-foreground">
                      {tool.description}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}
            {integration.scopes.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/60">
                  Scopes
                </span>
                {integration.scopes.map((scope) => (
                  <span
                    key={scope}
                    className="rounded-md border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground"
                  >
                    {scope}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        )}

        <Separator className="bg-white/[0.06]" />
        </div>

        <SheetFooter className="flex-row justify-end gap-2 border-t border-white/[0.07] bg-card/65 px-4 py-3 sm:px-5">
          {isApiKey ? (
            <Button type="button" onClick={onClose}>
              <Lucide.Check aria-hidden className="size-3.5" />
              Done
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              {isConnected ? (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={handleDisconnect}
                  disabled={busy}
                >
                  {busy ? (
                    <Lucide.Loader2 aria-hidden className="size-3.5 animate-spin" />
                  ) : (
                    <Lucide.Unplug aria-hidden className="size-3.5" />
                  )}
                  Disconnect
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={handleConnect}
                  // Block duplicate prod requests while one is undecided; OAuth
                  // additionally needs a configured client id.
                  disabled={
                    busy ||
                    (isOAuth && !oauthConfigured) ||
                    (!isOAuth && mode === "prod" && awaitingApproval)
                  }
                >
                  {busy ? (
                    <Lucide.Loader2 aria-hidden className="size-3.5 animate-spin" />
                  ) : (
                    <Lucide.Plug aria-hidden className="size-3.5" />
                  )}
                  {isOAuth
                    ? `Connect with ${integration.provider}`
                    : mode === "prod"
                      ? awaitingApproval
                        ? "Approval pending"
                        : "Submit for approval"
                      : "Connect sandbox"}
                </Button>
              )}
            </>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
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
    <motion.div variants={listItem} className="h-full">
      {/* Solid card surface — luminance-ladder depth, not glass (glass is overlay-only §3). */}
      <article
        className={cn(
          "group/card relative flex h-full flex-col overflow-hidden rounded-2xl",
          "neu border border-white/[0.06]",
          "[transition:transform_var(--dur-normal)_var(--ease-enter),border-color_var(--dur-normal)_var(--ease-enter)]",
          "motion-safe:hover:-translate-y-0.5 hover:border-primary/30",
          // Left luminance rail signals connection state (color + position, never color-alone).
          (integration.status === "connected" ||
            integration.status === "sandbox") &&
            "border-l-2 border-l-[var(--color-status-running)]/60",
          integration.status === "pending_approval" &&
            "border-l-2 border-l-[var(--color-status-warning)]/60",
          integration.status === "error" &&
            "border-l-2 border-l-destructive/60",
          isCore && !isConnected && "border-l-2 border-l-primary/50",
        )}
      >
        {/* Specular top edge — the card's lit hairline. */}
        <div className="specular" aria-hidden />

        {/* Header */}
        <div className="flex items-start gap-3 p-4 pb-3">
          <div
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-xl border [&>svg]:size-[18px]",
              "[transition:color_var(--dur-normal)_var(--ease-enter),background-color_var(--dur-normal)_var(--ease-enter),border-color_var(--dur-normal)_var(--ease-enter)]",
              isConnected
                ? "border-[var(--color-status-running)]/35 bg-[var(--color-status-running)]/12 text-[var(--color-status-running)]"
                : isCore
                  ? "border-primary/30 bg-primary/12 text-primary ring-1 ring-primary/10"
                  : "border-white/[0.08] bg-white/[0.04] text-muted-foreground group-hover/card:border-primary/25 group-hover/card:bg-primary/10 group-hover/card:text-primary",
            )}
          >
            {getIcon(integration.icon)}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-sm leading-tight font-semibold text-foreground">
                {integration.name}
              </h3>
              {isCore && (
                <span className="inline-flex h-4 items-center rounded-[4px] border border-primary/25 bg-primary/10 px-1 text-[9px] font-semibold tracking-[0.08em] text-primary uppercase">
                  Core
                </span>
              )}
              {integration._isCustom && (
                <span className="inline-flex h-4 items-center rounded-[4px] border border-[var(--chart-2)]/30 bg-[var(--chart-2)]/10 px-1 text-[9px] font-semibold tracking-[0.08em] text-[var(--chart-2)] uppercase">
                  Custom
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {integration.provider}
            </p>
          </div>

          <div className="shrink-0">
            {/* Error badges carry the failure reason as a tooltip. */}
            {integration.status === "error" && integration.lastErrorMessage ? (
              <Tooltip delayDuration={200}>
                <TooltipTrigger asChild>
                  <span tabIndex={0}>
                    <StatusBadge
                      size="sm"
                      status={STATUS_KIND[integration.status]}
                      label={STATUS_LABEL[integration.status]}
                    />
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-[220px] text-xs">
                  {integration.lastErrorMessage}
                </TooltipContent>
              </Tooltip>
            ) : (
              <StatusBadge
                size="sm"
                status={STATUS_KIND[integration.status]}
                label={STATUS_LABEL[integration.status]}
              />
            )}
          </div>
        </div>

        <div className="flex flex-1 flex-col gap-3 px-4 pb-4">
          <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
            {integration.description}
          </p>

          {/* Failure subtitle — visible (not tooltip-only) per WCAG. */}
          {integration.status === "error" && integration.lastErrorMessage && (
            <p className="flex items-start gap-1.5 text-[11px] leading-snug text-destructive">
              <Lucide.TriangleAlert
                aria-hidden
                className="mt-px size-3 shrink-0"
              />
              <span className="line-clamp-2">{integration.lastErrorMessage}</span>
            </p>
          )}

          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.06]">
            <div className="bg-card/65 px-2.5 py-2">
              <p className="text-[9px] font-semibold uppercase tracking-[0.13em] text-muted-foreground/55">
                Capabilities
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                <Lucide.WandSparkles
                  aria-hidden
                  className="size-3 text-primary"
                />
                {integration.toolDefinitions.length} tool
                {integration.toolDefinitions.length === 1 ? "" : "s"}
              </p>
            </div>
            <div className="bg-card/65 px-2.5 py-2">
              <p className="text-[9px] font-semibold uppercase tracking-[0.13em] text-muted-foreground/55">
                Access
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                <Lucide.ShieldCheck
                  aria-hidden
                  className="size-3 text-[var(--chart-4)]"
                />
                {integration.scopes.length} scope
                {integration.scopes.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>

          {integration.accountLabel ? (
            <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
              <Lucide.CircleUserRound
                aria-hidden
                className="size-3 shrink-0 text-primary/70"
              />
              <span className="truncate">{integration.accountLabel}</span>
            </p>
          ) : null}

          {/* Footer row: auth method + connect / manage */}
          <div className="mt-auto flex items-center gap-2 pt-1">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.03] px-2 py-1 text-[10px] text-muted-foreground">
              <Lucide.KeyRound aria-hidden className="size-3" />
              {AUTH_METHOD_LABELS[integration.authMethod] ?? integration.authMethod}
            </span>
            <div className="ml-auto">
              {companyId ? (
                <Button
                  type="button"
                  size="sm"
                  variant={isConnected ? "outline" : "default"}
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => onConnect(integration)}
                  aria-label={
                    isConnected
                      ? `Manage ${integration.name} integration`
                      : `Connect ${integration.name} integration`
                  }
                >
                  {isConnected ? (
                    <>
                      <Lucide.Settings2 aria-hidden className="size-3" />
                      Manage
                    </>
                  ) : (
                    <>
                      <Lucide.Plug aria-hidden className="size-3" />
                      Connect
                    </>
                  )}
                </Button>
              ) : (
                <Tooltip delayDuration={200}>
                  <TooltipTrigger asChild>
                    <span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1.5 text-xs opacity-50"
                        disabled
                        aria-label="Open a company to connect this integration"
                      >
                        <Lucide.Plug aria-hidden className="size-3" />
                        Connect
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-[160px] text-center text-xs">
                    Open a company to connect integrations
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
          </div>
        </div>
      </article>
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
  const connected = integrations.filter((i) => i.status !== "not_connected").length;
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-3">
        <h2 className="hud-meta text-foreground">
          {CATEGORY_LABELS[category] ?? category}
        </h2>
        <div className="h-px flex-1 bg-white/[0.06]" />
        <span className="text-[10px] tabular-nums text-muted-foreground/60">
          {connected > 0 ? `${connected}/${integrations.length}` : integrations.length}
        </span>
      </div>
      <motion.div
        variants={listContainer}
        initial="initial"
        animate="animate"
        className="grid grid-cols-1 gap-3 @sm/library:grid-cols-2 @2xl/library:grid-cols-3"
      >
        {integrations.map((integration) => (
          <IntegrationCard
            key={integration.key}
            integration={integration}
            companyId={companyId}
            onConnect={onConnect}
          />
        ))}
      </motion.div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Loading skeleton (matches grid footprint — no layout shift)
// ---------------------------------------------------------------------------

function LoadingGrid() {
  return (
    <div className="space-y-8" role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading integrations…</span>
      {[3, 2, 4].map((count, i) => (
        <section key={i} className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="h-2.5 w-28 rounded-full bg-white/[0.06]" />
            <div className="h-px flex-1 bg-white/[0.06]" />
          </div>
          <div className="grid grid-cols-1 gap-3 @sm/library:grid-cols-2 @2xl/library:grid-cols-3">
            {Array.from({ length: count }).map((_, j) => (
              <SkeletonCard key={j} className="min-h-[208px]" />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Register Custom Provider Dialog (Finding #3)
// ---------------------------------------------------------------------------

/**
 * RegisterCustomProviderDialog — a dialog that calls registerCustomProvider to
 * persist a DB-backed integration provider for a company. Required fields:
 * key, name, provider name, category, auth kind. Optional: baseUrl, description,
 * tool definitions (JSON editor with parse-time validation feedback).
 */
function RegisterCustomProviderDialog({
  companyId,
  onClose,
}: {
  companyId: Id<"companies">;
  onClose: () => void;
}) {
  const register = useMutation(api.integrations.registerCustomProvider);
  const [busy, setBusy] = useState(false);

  // Required fields
  const [providerKey, setProviderKey] = useState("");
  const [name, setName] = useState("");
  const [provider, setProvider] = useState("");
  const [category, setCategory] = useState("ops");
  const [authMethod, setAuthMethod] = useState<"api_key" | "oauth" | "oauth2" | "builtin" | "none">("api_key");
  const [baseUrl, setBaseUrl] = useState("");
  const [description, setDescription] = useState("");
  const [toolsJson, setToolsJson] = useState("");
  const [toolsError, setToolsError] = useState<string | null>(null);

  const keyId = useId();
  const nameId = useId();
  const providerNameId = useId();
  const formId = useId();

  // Validate tools JSON on change
  function handleToolsChange(val: string) {
    setToolsJson(val);
    if (!val.trim()) {
      setToolsError(null);
      return;
    }
    try {
      const parsed = JSON.parse(val);
      if (!Array.isArray(parsed)) {
        setToolsError("Must be a JSON array of tool objects.");
      } else {
        const invalid = parsed.find(
          (t) =>
            typeof t.name !== "string" ||
            typeof t.description !== "string" ||
            !["low", "medium", "high"].includes(t.risk),
        );
        if (invalid) {
          setToolsError('Each tool needs: { name, description, risk: "low"|"medium"|"high" }');
        } else {
          setToolsError(null);
        }
      }
    } catch {
      setToolsError("Invalid JSON.");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || toolsError) return;
    const key = providerKey.trim();
    const nm = name.trim();
    const prov = provider.trim();
    if (!key || !nm || !prov) return;

    let toolDefinitions: Array<{ name: string; description: string; risk: "low" | "medium" | "high" }> | undefined;
    if (toolsJson.trim()) {
      try {
        toolDefinitions = JSON.parse(toolsJson) as typeof toolDefinitions;
      } catch {
        setToolsError("Invalid JSON.");
        return;
      }
    }

    setBusy(true);
    try {
      await register({
        companyId,
        providerKey: key,
        name: nm,
        provider: prov,
        category,
        authMethod,
        baseUrl: baseUrl.trim() || undefined,
        description: description.trim() || undefined,
        toolDefinitions,
      });
      toast.success(`${nm} registered as a custom integration.`, {
        description: "It now appears in the provider library for your company.",
      });
      announce(`Custom integration ${nm} registered.`);
      onClose();
    } catch (err) {
      const detail = err instanceof Error ? err.message : undefined;
      toast.error("Couldn't register provider", { description: detail });
    } finally {
      setBusy(false);
    }
  }

  const isValid =
    providerKey.trim() &&
    name.trim() &&
    provider.trim() &&
    !toolsError;

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="w-[min(100vw,42rem)] gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        <SheetHeader className="border-b border-white/[0.07] px-4 py-4 pr-14 sm:px-5">
          <SheetTitle className="flex items-center gap-3 font-heading text-lg">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary ring-1 ring-primary/10">
              <Lucide.Plug aria-hidden className="size-4" />
            </span>
            Register custom integration
          </SheetTitle>
          <SheetDescription className="pl-12 text-sm text-muted-foreground">
            Add a company-private API integration. Once registered it appears in the
            provider library badged <span className="font-medium text-foreground">Custom</span>.
          </SheetDescription>
        </SheetHeader>

        <form
          id={formId}
          onSubmit={(e) => void handleSubmit(e)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Key + Name row */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <label
                htmlFor={keyId}
                className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground"
              >
                Provider key <span className="text-destructive">*</span>
              </label>
              <input
                id={keyId}
                required
                value={providerKey}
                onChange={(e) => setProviderKey(e.target.value.replace(/\s+/g, "-").toLowerCase())}
                placeholder="my-api"
                aria-label="Unique provider key (slug)"
                className="glass-inset h-10 rounded-xl bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
              />
              <p className="text-[10px] text-muted-foreground/70">Unique slug, no spaces</p>
            </div>
            <div className="grid gap-1.5">
              <label
                htmlFor={nameId}
                className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground"
              >
                Display name <span className="text-destructive">*</span>
              </label>
              <input
                id={nameId}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="My API"
                className="glass-inset h-10 rounded-xl bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>

          {/* Provider name + category */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <label
                htmlFor={providerNameId}
                className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground"
              >
                Provider / company <span className="text-destructive">*</span>
              </label>
              <input
                id={providerNameId}
                required
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                placeholder="Acme Corp"
                className="glass-inset h-10 rounded-xl bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            <div className="grid gap-1.5">
              <label className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="glass-inset h-10 rounded-xl bg-transparent px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [&>option]:bg-card"
                aria-label="Integration category"
              >
                {CATEGORY_ORDER.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c] ?? c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Auth method + base URL */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <label className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Auth method
              </label>
              <select
                value={authMethod}
                onChange={(e) => setAuthMethod(e.target.value as typeof authMethod)}
                className="glass-inset h-10 rounded-xl bg-transparent px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [&>option]:bg-card"
                aria-label="Authentication method"
              >
                <option value="api_key">API Key</option>
                <option value="oauth">OAuth 2.0</option>
                <option value="none">None</option>
                <option value="builtin">Built-in</option>
              </select>
            </div>
            <div className="grid gap-1.5">
              <label className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Base URL
              </label>
              <input
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.example.com"
                aria-label="API base URL (optional)"
                className="glass-inset h-10 rounded-xl bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>

          {/* Description */}
          <div className="grid gap-1.5">
            <label className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Description
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What this integration does…"
              rows={2}
              aria-label="Integration description (optional)"
              className="glass-inset min-h-[64px] w-full resize-y rounded-xl bg-transparent px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          {/* Tool definitions JSON */}
          <div className="grid gap-1.5">
            <label className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Tool definitions{" "}
              <span className="normal-case tracking-normal text-muted-foreground/60">
                (JSON array, optional)
              </span>
            </label>
            <textarea
              value={toolsJson}
              onChange={(e) => handleToolsChange(e.target.value)}
              placeholder={`[\n  { "name": "search", "description": "Search items", "risk": "low" }\n]`}
              rows={4}
              aria-label="Tool definitions JSON array (optional)"
              aria-describedby={toolsError ? "tools-error" : undefined}
              className={cn(
                "glass-inset min-h-[88px] w-full resize-y rounded-xl bg-transparent px-3 py-2 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground/40 focus-visible:ring-2",
                toolsError
                  ? "focus-visible:ring-destructive/50 ring-1 ring-destructive/40"
                  : "focus-visible:ring-ring",
              )}
            />
            {toolsError && (
              <p id="tools-error" role="alert" className="text-[11px] font-medium text-destructive">
                {toolsError}
              </p>
            )}
          </div>
          </div>

          <SheetFooter className="flex-row justify-end gap-2 border-t border-white/[0.07] bg-card/65 px-4 py-3 sm:px-5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={busy}
              className="rounded-xl"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={!isValid || busy}
              className="gap-1.5 rounded-xl"
            >
              {busy ? (
                <Lucide.Loader2 aria-hidden className="size-3.5 animate-spin" />
              ) : (
                <Lucide.Plus aria-hidden className="size-3.5" />
              )}
              {busy ? "Registering…" : "Register integration"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function IntegrationLibrary({ companyId }: { companyId?: Id<"companies"> }) {
  const [dialogTarget, setDialogTarget] = useState<MergedIntegration | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<LibraryStatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [registerOpen, setRegisterOpen] = useState(false);

  // OAuth callback landing: /integrations?connected=<key> or
  // ?integration_error=<msg> (set by the Convex callback redirect). Toast the
  // outcome once, then scrub the params so refreshes don't re-toast.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("connected");
    const error = params.get("integration_error");
    if (!connected && !error) return;
    if (connected) {
      const name = integrationByKey(connected)?.name ?? connected;
      toast.success(`${name} connected.`, {
        description:
          "Production access may still be awaiting operator approval — check the card's status.",
      });
    } else if (error) {
      toast.error("Integration connection failed", { description: error });
    }
    params.delete("connected");
    params.delete("integration_error");
    const qs = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }, []);

  // Fetch live instances only when we have a company.
  // listProviders already merges code catalog ∪ DB-backed custom providers.
  const providers = useQuery(
    api.integrations.listProviders,
    companyId ? { companyId } : "skip",
  );
  // Keep listForCompany as a lightweight fallback for the "no companyId" browse
  // mode — but for the real merge we use listProviders when companyId is set.
  const instances = useQuery(
    api.integrations.listForCompany,
    companyId ? { companyId } : "skip",
  );

  // Undecided approvals — used to flag integrations with a prod request in
  // flight so the dialog can disable duplicate submissions.
  const pendingApprovals = useQuery(
    api.approvals.listPending,
    companyId ? { companyId } : "skip",
  );
  const pendingIntegrationKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const a of Array.isArray(pendingApprovals) ? pendingApprovals : []) {
      if (a.type !== "integration") continue;
      const key = (a.payload as { integrationKey?: string } | undefined)
        ?.integrationKey;
      if (key) keys.add(key);
    }
    return keys;
  }, [pendingApprovals]);

  // Merge catalog with live data. DB status "sandbox" means a prod request is
  // parked awaiting approval (connect/setMode write it that way); "connected"
  // splits into live vs sandbox by mode; "error" carries lastErrorMessage.
  //
  // When we have a companyId, use listProviders (code ∪ DB-backed custom) so
  // that custom providers registered via registerCustomProvider appear in the
  // grid. In browse-only mode (no companyId) fall back to the static catalog.
  const mergedIntegrations = useMemo<MergedIntegration[]>(() => {
    // Helper: map a ProviderEntry (from listProviders) → MergedIntegration.
    function fromProvider(p: {
      providerKey: string;
      name: string;
      provider: string;
      category: string;
      description: string;
      authMethod: string;
      scopes: string[];
      toolDefinitions: Array<{ name: string; description: string; risk: "low" | "medium" | "high"; inputSchema?: unknown }>;
      allowedRoles: string[];
      approvalPolicy: "always" | "production_only" | "never";
      sandboxSupported: boolean;
      isCore: boolean;
      icon: string;
      docsUrl: string;
      source: "builtin" | "custom";
      connectionState: "connected" | "sandbox" | "not_connected";
      instance: { status?: string; mode?: string; lastErrorMessage?: string | null; accountLabel?: string | null } | null;
      mode: "sandbox" | "prod";
    }): MergedIntegration {
      const inst = p.instance;
      const rawStatus = inst?.status;
      const rawMode = inst?.mode ?? p.mode;
      const status: ConnectionStatus =
        rawStatus === "connected"
          ? rawMode === "prod"
            ? "connected"
            : "sandbox"
          : rawStatus === "sandbox"
            ? "pending_approval"
            : rawStatus === "error"
              ? "error"
              : "not_connected";
      return {
        // Map providerKey → key (the IntegrationDef field ConnectDialog expects).
        key: p.providerKey,
        name: p.name,
        provider: p.provider,
        category: p.category,
        description: p.description,
        authMethod: p.authMethod as IntegrationDef["authMethod"],
        scopes: p.scopes,
        toolDefinitions: p.toolDefinitions as IntegrationDef["toolDefinitions"],
        allowedRoles: p.allowedRoles,
        approvalPolicy: p.approvalPolicy,
        sandboxSupported: p.sandboxSupported,
        isCore: p.isCore,
        icon: p.icon,
        docsUrl: p.docsUrl,
        // Extra fields beyond IntegrationDef:
        status,
        mode: rawMode as IntegrationMode,
        lastErrorMessage: inst?.lastErrorMessage ?? null,
        pendingApproval: pendingIntegrationKeys.has(p.providerKey),
        accountLabel: inst?.accountLabel ?? null,
        // Badge custom providers so users know they're DB-defined.
        _isCustom: p.source === "custom",
      } as MergedIntegration & { _isCustom?: boolean };
    }

    if (companyId && providers) {
      // listProviders already unioned code + DB custom; just map + annotate.
      return (providers as Parameters<typeof fromProvider>[0][]).map(fromProvider);
    }

    // Fallback: static catalog (browse mode, no companyId, or still loading).
    return INTEGRATIONS.map((def) => {
      if (!instances) {
        return { ...def, status: "not_connected" as ConnectionStatus };
      }
      const live = instances.find((i: { key: string }) => i.key === def.key);
      if (!live) return { ...def, status: "not_connected" as ConnectionStatus };
      const status: ConnectionStatus =
        live.status === "connected"
          ? live.mode === "prod"
            ? "connected"
            : "sandbox"
          : live.status === "sandbox"
            ? "pending_approval"
            : live.status === "error"
              ? "error"
              : "not_connected";
      return {
        ...def,
        status,
        mode: live.mode as IntegrationMode | undefined,
        lastErrorMessage: live.instance?.lastErrorMessage ?? null,
        pendingApproval: pendingIntegrationKeys.has(def.key),
        accountLabel: live.instance?.accountLabel ?? null,
      };
    });
  }, [companyId, providers, instances, pendingIntegrationKeys]);

  const availableCategories = useMemo(() => {
    const categories = new Set<string>(
      mergedIntegrations.map((item) => item.category),
    );
    return [
      ...CATEGORY_ORDER.filter((category) => categories.has(category)),
      ...Array.from(categories)
        .filter((category) => !CATEGORY_ORDER.includes(category))
        .sort(),
    ];
  }, [mergedIntegrations]);

  // Search, filter, and put active/attention-needed connections before catalog
  // entries so server operators see the systems that matter first.
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const priority: Record<ConnectionStatus, number> = {
      error: 0,
      pending_approval: 1,
      connected: 2,
      sandbox: 3,
      not_connected: 4,
    };
    return mergedIntegrations
      .filter((integration) => {
        const matchesSearch =
          !q ||
          integration.name.toLowerCase().includes(q) ||
          integration.provider.toLowerCase().includes(q) ||
          integration.description.toLowerCase().includes(q) ||
          integration.category.toLowerCase().includes(q);
        const matchesCategory =
          categoryFilter === "all" ||
          integration.category === categoryFilter;
        const matchesStatus =
          statusFilter === "all" ||
          (statusFilter === "connected" &&
            (integration.status === "connected" ||
              integration.status === "sandbox")) ||
          (statusFilter === "attention" &&
            (integration.status === "error" ||
              integration.status === "pending_approval")) ||
          (statusFilter === "available" &&
            integration.status === "not_connected");
        return matchesSearch && matchesCategory && matchesStatus;
      })
      .sort(
        (a, b) =>
          priority[a.status] - priority[b.status] ||
          a.name.localeCompare(b.name),
      );
  }, [mergedIntegrations, search, statusFilter, categoryFilter]);

  // Group by category.
  const grouped = useMemo(() => {
    const map = new Map<string, MergedIntegration[]>();
    for (const cat of CATEGORY_ORDER) {
      const items = filtered.filter((i) => i.category === cat);
      if (items.length) map.set(cat, items);
    }
    // Catch any categories not in CATEGORY_ORDER.
    for (const item of filtered) {
      if (!map.has(item.category)) {
        const existing = map.get(item.category) ?? [];
        map.set(item.category, [...existing, item]);
      }
    }
    return map;
  }, [filtered]);

  // Stats.
  const connectedCount = mergedIntegrations.filter(
    (i) => i.status === "connected" || i.status === "sandbox",
  ).length;
  const liveCount = mergedIntegrations.filter((i) => i.status === "connected").length;
  const attentionCount = mergedIntegrations.filter(
    (i) => i.status === "pending_approval" || i.status === "error",
  ).length;
  const total = mergedIntegrations.length;
  // Loading: either providers (preferred) or instances (fallback) is still pending.
  const isLoading = Boolean(companyId) && (providers === undefined && instances === undefined);
  // Error: a query resolved to a non-array (access failure / server error).
  const isError =
    Boolean(companyId) &&
    ((providers !== undefined && !Array.isArray(providers)) ||
      (providers === undefined && instances !== undefined && !Array.isArray(instances)));

  return (
    <TooltipProvider>
      <div className="@container/library flex h-full min-h-0 flex-col">
        {/* ── Header ─────────────────────────────────────────────────────── */}
        <div className="shrink-0 space-y-4 px-4 pt-5 pb-4 sm:px-5">
          <div className="flex flex-col gap-4 @lg/library:flex-row @lg/library:items-center">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-primary/70">
                Server toolkit
              </p>
              <h1 className="mt-0.5 flex items-center gap-2.5 font-heading text-lg font-semibold text-foreground">
                <span className="flex size-7 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
                  <Lucide.PlugZap aria-hidden className="size-3.5" />
                </span>
                App connections
              </h1>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground">
                Connect once, then grant agents and workflows controlled access
                to the tools this server depends on.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 @lg/library:ml-auto">
              {companyId && !isError ? (
                <div className="flex overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.06]">
                  {[
                    {
                      label: "Connected",
                      value: connectedCount,
                      tone: "text-[var(--chart-4)]",
                    },
                    {
                      label: "Live",
                      value: liveCount,
                      tone: "text-primary",
                    },
                    {
                      label: "Attention",
                      value: attentionCount,
                      tone: "text-amber-400",
                    },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="min-w-20 bg-card/75 px-3 py-2"
                    >
                      <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/55">
                        {stat.label}
                      </p>
                      <p
                        className={cn(
                          "mt-0.5 font-mono text-base font-semibold",
                          stat.tone,
                        )}
                      >
                        {isLoading ? "—" : stat.value}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}
              {companyId ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRegisterOpen(true)}
                  className="h-10 shrink-0 gap-1.5 rounded-xl text-xs"
                  aria-label="Register a custom integration provider"
                >
                  <Lucide.Plus aria-hidden className="size-3.5" />
                  Register custom
                </Button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-2 @md/library:flex-row @md/library:items-center">
            <div className="relative min-w-0 flex-1 @md/library:max-w-sm">
              <Lucide.Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground/60"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search apps, providers, or capabilities…"
                aria-label="Search integrations"
                className={cn(
                  "glass-inset h-11 w-full rounded-xl border border-white/[0.06] pr-3 pl-8 text-sm",
                  "text-foreground placeholder:text-muted-foreground/50",
                  "focus:border-primary/45 focus:ring-1 focus:ring-primary/45 focus:outline-none",
                )}
              />
            </div>

            <div
              className="glass-inset flex min-w-0 items-center gap-1 overflow-x-auto rounded-xl border border-white/[0.06] p-1"
              role="group"
              aria-label="Filter integrations by status"
            >
              {(
                [
                  ["all", "All", total],
                  ["connected", "Connected", connectedCount],
                  ["attention", "Attention", attentionCount],
                  ["available", "Available", total - connectedCount - attentionCount],
                ] as const
              ).map(([value, label, count]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={statusFilter === value}
                  onClick={() => setStatusFilter(value)}
                  className={cn(
                    "flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    statusFilter === value
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground",
                  )}
                >
                  {label}
                  <span className="font-mono text-[9px] opacity-65">{count}</span>
                </button>
              ))}
            </div>
          </div>

          <div
            className="-mx-1 flex items-center gap-1 overflow-x-auto px-1 pb-0.5"
            role="group"
            aria-label="Filter integrations by category"
          >
            <button
              type="button"
              aria-pressed={categoryFilter === "all"}
              onClick={() => setCategoryFilter("all")}
              className={cn(
                "h-7 shrink-0 rounded-lg border px-2.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                categoryFilter === "all"
                  ? "border-primary/25 bg-primary/10 text-primary"
                  : "border-white/[0.06] bg-white/[0.025] text-muted-foreground hover:text-foreground",
              )}
            >
              All categories
            </button>
            {availableCategories.map((category) => (
              <button
                key={category}
                type="button"
                aria-pressed={categoryFilter === category}
                onClick={() => setCategoryFilter(category)}
                className={cn(
                  "h-7 shrink-0 rounded-lg border px-2.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  categoryFilter === category
                    ? "border-primary/25 bg-primary/10 text-primary"
                    : "border-white/[0.06] bg-white/[0.025] text-muted-foreground hover:text-foreground",
                )}
              >
                {CATEGORY_LABELS[category] ?? category}
              </button>
            ))}
          </div>

          {/* No-company notice */}
          {!companyId && (
            <div className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs text-muted-foreground">
              <Lucide.Info aria-hidden className="size-3.5 shrink-0 text-primary/60" />
              Browsing in catalog mode — open a company to connect integrations.
            </div>
          )}
        </div>

        <Separator className="shrink-0 bg-white/[0.06]" />

        {/* ── Content ────────────────────────────────────────────────────── */}
        <ScrollArea className="min-h-0 flex-1">
          <div className="space-y-8 px-5 py-5">
            <AnimatePresence mode="wait" initial={false}>
              {isLoading ? (
                <motion.div
                  key="loading"
                  variants={fadeRise}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                >
                  <LoadingGrid />
                </motion.div>
              ) : isError ? (
                <motion.div
                  key="error"
                  variants={panelEnter}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                >
                  <ErrorState
                    title="Couldn’t load integrations"
                    description="We hit a snag reading this company’s connections. Try again in a moment."
                    onRetry={() => {
                      if (typeof window !== "undefined") window.location.reload();
                    }}
                  />
                </motion.div>
              ) : grouped.size === 0 ? (
                <motion.div
                  key="empty"
                  variants={panelEnter}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                >
                  {search.trim() ||
                  statusFilter !== "all" ||
                  categoryFilter !== "all" ? (
                    <EmptyState
                      icon={Lucide.SearchX}
                      title="No matching integrations"
                      description={
                        search.trim()
                          ? `Nothing matches “${search.trim()}”. Try a different provider, category, or capability.`
                          : "No integrations match the selected filters."
                      }
                      action={
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setSearch("");
                            setStatusFilter("all");
                            setCategoryFilter("all");
                          }}
                        >
                          <Lucide.X aria-hidden className="size-3.5" />
                          Clear filters
                        </Button>
                      }
                    />
                  ) : (
                    <EmptyState
                      icon={Lucide.Plug}
                      title="Connect your first integration"
                      description="Wire up an API or service and it becomes available to every agent in your company."
                      action={
                        companyId ? (
                          <div className="flex flex-wrap justify-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => setSearch("")}
                            >
                              <Lucide.Plug aria-hidden className="size-3.5" />
                              Browse providers
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setRegisterOpen(true)}
                            >
                              <Lucide.Plus aria-hidden className="size-3.5" />
                              Register custom
                            </Button>
                          </div>
                        ) : (
                          <Button type="button" size="sm" disabled>
                            <Lucide.Building2 aria-hidden className="size-3.5" />
                            Open a company first
                          </Button>
                        )
                      }
                    />
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key="grid"
                  variants={fadeRise}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  className="space-y-8"
                >
                  {Array.from(grouped.entries()).map(([cat, items]) => (
                    <CategoryGroup
                      key={cat}
                      category={cat}
                      integrations={items}
                      companyId={companyId}
                      onConnect={setDialogTarget}
                    />
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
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

      {/* ── Register custom provider dialog ───────────────────────────────── */}
      {registerOpen && companyId && (
        <RegisterCustomProviderDialog
          companyId={companyId}
          onClose={() => setRegisterOpen(false)}
        />
      )}
    </TooltipProvider>
  );
}
