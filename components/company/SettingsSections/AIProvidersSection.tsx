"use client";

import * as React from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import {
  Check,
  CheckCircle2,
  CircleAlert,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  AI_PROVIDERS,
  defaultModelForProvider,
  modelsForProvider,
  providerById,
  type AIProviderId,
  type AIProviderOption,
} from "@/lib/ai-models";
import { cn } from "@/lib/utils";
import { announce } from "@/lib/announce";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NoAccessNote } from "./NoAccessNote";

type ProviderStatus = {
  id: AIProviderId;
  configured: boolean;
  label: string | null;
  last4: string | null;
};

export function AIProvidersSection({
  companyId,
  canManage,
}: {
  companyId: Id<"companies">;
  canManage: boolean;
}) {
  const configuration = useQuery(api.aiSettings.getConfiguration, { companyId });
  const updateDefaults = useMutation(api.aiSettings.updateDefaults);
  const testProvider = useAction(api.aiSettings.testProvider);

  const [provider, setProvider] = React.useState<AIProviderId>("gateway");
  const [model, setModel] = React.useState(defaultModelForProvider("gateway"));
  const [saving, setSaving] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const hydratedRef = React.useRef(false);

  React.useEffect(() => {
    if (!configuration || hydratedRef.current) return;
    hydratedRef.current = true;
    setProvider(configuration.provider);
    setModel(configuration.model);
  }, [configuration]);

  const providerStatus = React.useMemo(
    () =>
      new Map(
        (configuration?.providers ?? []).map((item) => [
          item.id,
          item as ProviderStatus,
        ]),
      ),
    [configuration],
  );
  const selectedProvider = providerById(provider);
  const selectedStatus = providerStatus.get(provider);
  const selectedConfigured =
    selectedProvider.managed || selectedStatus?.configured === true;
  const providerModels = modelsForProvider(provider);
  const availableModels =
    provider === "gateway" &&
    model &&
    !providerModels.some((item) => item.value === model)
      ? [
          ...providerModels,
          {
            value: model,
            label: model.split("/").pop() ?? model,
            provider: "gateway" as const,
            providerLabel: "Gateway",
            hint: "Saved Gateway model",
          },
        ]
      : providerModels;
  const persisted =
    configuration?.provider === provider && configuration?.model === model;

  const changeProvider = (next: string) => {
    const nextProvider = next as AIProviderId;
    setProvider(nextProvider);
    setModel(defaultModelForProvider(nextProvider));
  };

  const save = async () => {
    if (!selectedConfigured || saving) return;
    setSaving(true);
    try {
      await updateDefaults({ companyId, provider, model });
      toast.success("Server AI defaults updated", {
        description: `${selectedProvider.label} · ${
          availableModels.find((item) => item.value === model)?.label ?? model
        }`,
      });
      announce("Server AI defaults updated.");
    } catch (error) {
      toast.error("Couldn’t update AI defaults", {
        description:
          error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    if (!selectedConfigured || testing) return;
    setTesting(true);
    try {
      const result = await testProvider({ companyId, provider, model });
      if (!result.ok) {
        toast.error(`${selectedProvider.shortLabel} test failed`, {
          description: result.error,
        });
        return;
      }
      toast.success(`${selectedProvider.shortLabel} is connected`, {
        description: `Inference completed in ${result.latencyMs.toLocaleString()} ms.`,
      });
    } catch (error) {
      toast.error(`${selectedProvider.shortLabel} test failed`, {
        description:
          error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setTesting(false);
    }
  };

  if (!canManage) {
    return (
      <NoAccessNote>
        You need permission to manage this server&apos;s agents and AI
        providers.
      </NoAccessNote>
    );
  }

  if (configuration === undefined) {
    return (
      <div className="space-y-4" aria-busy="true" role="status">
        <span className="sr-only">Loading AI provider settings…</span>
        <div className="h-52 animate-pulse rounded-2xl bg-muted/25" />
        <div className="h-44 animate-pulse rounded-2xl bg-muted/25" />
      </div>
    );
  }

  if (configuration === null) {
    return (
      <NoAccessNote>
        AI provider settings are unavailable for this server.
      </NoAccessNote>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-primary/20 bg-primary/[0.06] p-4">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Sparkles className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">
              Bring your own AI key
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Use the managed SYMDash gateway or bill inference directly to
              this server&apos;s OpenAI, Anthropic, or Google account. Direct
              keys are encrypted before storage and are never shown again.
            </p>
          </div>
        </div>
      </div>

      <section
        aria-labelledby="server-ai-defaults"
        className="glass-card space-y-4 rounded-2xl p-4 sm:p-5"
      >
        <div>
          <h2
            id="server-ai-defaults"
            className="text-sm font-semibold text-foreground"
          >
            Server default
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            New agents and workflow AI steps inherit this provider and model
            unless an owner or delegated manager chooses an override.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Provider
            </span>
            <Select value={provider} onValueChange={changeProvider}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Choose a provider…" />
              </SelectTrigger>
              <SelectContent>
                {AI_PROVIDERS.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.label} · {item.managed ? "managed" : "BYOK"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <label className="space-y-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Model
            </span>
            <Select value={model} onValueChange={setModel}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Choose a model…" />
              </SelectTrigger>
              <SelectContent>
                {availableModels.map((item) => (
                  <SelectItem
                    key={`${provider}-${item.value}`}
                    value={item.value}
                  >
                    {item.label} · {item.hint}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        </div>

        {!selectedConfigured ? (
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.08] px-3 py-2.5 text-xs text-amber-200">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Add an active {selectedProvider.shortLabel} API key below before
            using it as the server default.
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <CheckCircle2
              className="size-3.5 shrink-0 text-emerald-400"
              aria-hidden
            />
            {selectedProvider.managed
              ? "Managed routing is ready."
              : `Active key: ${selectedStatus?.label ?? "Default"} · •••• ${
                  selectedStatus?.last4 ?? "????"
                }`}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!selectedConfigured || testing}
            onClick={() => void test()}
          >
            {testing ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <Zap className="size-3.5" aria-hidden />
            )}
            Test provider
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!selectedConfigured || saving || persisted}
            onClick={() => void save()}
          >
            {saving ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <Check className="size-3.5" aria-hidden />
            )}
            Save default
          </Button>
        </div>
      </section>

      <section aria-labelledby="provider-keys" className="space-y-3">
        <div>
          <h2 id="provider-keys" className="text-sm font-semibold text-foreground">
            Provider keys
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Store multiple keys and choose the active credential for each
            provider. Removing a key never affects the provider account itself.
          </p>
        </div>

        {AI_PROVIDERS.filter((item) => !item.managed).map((item) => (
          <ProviderKeyCard
            key={item.id}
            companyId={companyId}
            provider={item}
            onTest={async () => {
              const result = await testProvider({
                companyId,
                provider: item.id,
                model: defaultModelForProvider(item.id),
              });
              if (!result.ok) throw new Error(result.error);
              return result.latencyMs;
            }}
          />
        ))}
      </section>

      <div className="flex items-start gap-2 rounded-xl border border-border/60 bg-muted/15 px-3 py-3">
        <ShieldCheck
          className="mt-0.5 size-4 shrink-0 text-emerald-400"
          aria-hidden
        />
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Only server owners, administrators, and roles explicitly granted
          agent-management access can change AI credentials or routing. Members
          can chat with agents but cannot view or manage provider settings.
        </p>
      </div>
    </div>
  );
}

function ProviderKeyCard({
  companyId,
  provider,
  onTest,
}: {
  companyId: Id<"companies">;
  provider: AIProviderOption;
  onTest: () => Promise<number>;
}) {
  const integrationKey = provider.credentialKey as string;
  const credentials = useQuery(api.credentials.listCredentials, {
    companyId,
    integrationKey,
  });
  const saveCredential = useAction(api.credentials.saveCredential);
  const setActiveCredential = useMutation(
    api.credentials.setActiveCredential,
  );
  const deleteCredential = useMutation(api.credentials.deleteCredential);

  const [label, setLabel] = React.useState("");
  const [apiKey, setApiKey] = React.useState("");
  const [showKey, setShowKey] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const labelId = React.useId();
  const keyId = React.useId();
  const list = credentials ?? [];
  const active = list.find((item) => item.isActive);

  const addKey = async (event: React.FormEvent) => {
    event.preventDefault();
    const key = apiKey.trim();
    if (!key || saving) return;
    setSaving(true);
    try {
      await saveCredential({
        companyId,
        integrationKey,
        label: label.trim() || "Default",
        apiKey: key,
      });
      setLabel("");
      setApiKey("");
      setShowKey(false);
      toast.success(`${provider.shortLabel} key saved`, {
        description: "Encrypted and selected as the active credential.",
      });
      announce(`${provider.shortLabel} API key saved.`);
    } catch (error) {
      toast.error("Couldn’t save API key", {
        description:
          error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  const activate = async (credentialId: Id<"integrationCredentials">) => {
    setBusyId(String(credentialId));
    try {
      await setActiveCredential({
        companyId,
        integrationKey,
        credentialId,
      });
      toast.success(`${provider.shortLabel} active key updated`);
    } catch (error) {
      toast.error("Couldn’t switch the active key", {
        description:
          error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (
    credentialId: Id<"integrationCredentials">,
    credentialLabel: string,
  ) => {
    if (
      !window.confirm(
        `Remove “${credentialLabel}” from this server? This cannot be undone.`,
      )
    ) {
      return;
    }
    setBusyId(String(credentialId));
    try {
      await deleteCredential({ credentialId });
      toast.success(`${provider.shortLabel} key removed`);
    } catch (error) {
      toast.error("Couldn’t remove the key", {
        description:
          error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const test = async () => {
    if (!active || testing) return;
    setTesting(true);
    try {
      const latencyMs = await onTest();
      toast.success(`${provider.shortLabel} is connected`, {
        description: `Inference completed in ${latencyMs.toLocaleString()} ms.`,
      });
    } catch (error) {
      toast.error(`${provider.shortLabel} test failed`, {
        description:
          error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <article className="glass-card rounded-2xl p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted/30 text-primary">
          <KeyRound className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              {provider.label}
            </h3>
            <span
              className={cn(
                "rounded-md border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em]",
                active
                  ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
                  : "border-border/70 bg-muted/25 text-muted-foreground",
              )}
            >
              {active ? "Connected" : "Key required"}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {provider.description}
          </p>
        </div>
        <a
          href={provider.docsUrl}
          target="_blank"
          rel="noreferrer"
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Open ${provider.shortLabel} API key settings`}
        >
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>

      <div className="mt-4 space-y-2">
        {credentials === undefined ? (
          <div className="h-12 animate-pulse rounded-xl bg-muted/25" />
        ) : list.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border/70 px-3 py-3 text-xs text-muted-foreground">
            No {provider.shortLabel} key stored for this server.
          </div>
        ) : (
          <ul
            className="space-y-2"
            role="radiogroup"
            aria-label={`Active ${provider.shortLabel} API key`}
          >
            {list.map((credential) => {
              const busy = busyId === String(credential.id);
              return (
                <li
                  key={String(credential.id)}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border px-3 py-2.5",
                    credential.isActive
                      ? "border-emerald-400/25 bg-emerald-400/[0.07]"
                      : "border-border/60 bg-muted/10",
                  )}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={credential.isActive}
                    aria-label={
                      credential.isActive
                        ? `${credential.label} is active`
                        : `Use ${credential.label}`
                    }
                    disabled={credential.isActive || busy}
                    onClick={() => void activate(credential.id)}
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      credential.isActive
                        ? "border-emerald-400 bg-emerald-400/15"
                        : "border-border hover:border-primary/60",
                    )}
                  >
                    {credential.isActive ? (
                      <span className="size-2 rounded-full bg-emerald-400" />
                    ) : null}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-foreground">
                      {credential.label}
                    </p>
                    <p className="font-mono text-[10px] text-muted-foreground">
                      •••• {credential.last4 || "????"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void remove(credential.id, credential.label)
                    }
                    className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/50"
                    aria-label={`Remove ${credential.label}`}
                  >
                    {busy ? (
                      <Loader2
                        className="size-3.5 animate-spin"
                        aria-hidden
                      />
                    ) : (
                      <Trash2 className="size-3.5" aria-hidden />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <form
        onSubmit={addKey}
        className="mt-3 grid gap-2 rounded-xl border border-border/60 bg-muted/10 p-3 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)_auto]"
      >
        <label className="space-y-1">
          <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Label
          </span>
          <input
            id={labelId}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Production"
            autoComplete="off"
            className="glass-inset h-9 w-full rounded-lg border-0 px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            API key
          </span>
          <span className="relative block">
            <input
              id={keyId}
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder="Paste secret key"
              autoComplete="new-password"
              spellCheck={false}
              className="glass-inset h-9 w-full rounded-lg border-0 px-2.5 pr-9 font-mono text-xs text-foreground outline-none placeholder:font-sans placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
            />
            <button
              type="button"
              onClick={() => setShowKey((current) => !current)}
              className="absolute right-1 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={showKey ? "Hide API key" : "Show API key"}
            >
              {showKey ? (
                <EyeOff className="size-3.5" aria-hidden />
              ) : (
                <Eye className="size-3.5" aria-hidden />
              )}
            </button>
          </span>
        </label>
        <Button
          type="submit"
          size="sm"
          disabled={!apiKey.trim() || saving}
          className="mt-auto h-9"
        >
          {saving ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <Plus className="size-3.5" aria-hidden />
          )}
          Add
        </Button>
      </form>

      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <ShieldCheck className="size-3 text-emerald-400" aria-hidden />
          AES-256-GCM encrypted at rest
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!active || testing}
          onClick={() => void test()}
          className="h-8"
        >
          {testing ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <Zap className="size-3.5" aria-hidden />
          )}
          Test
        </Button>
      </div>
    </article>
  );
}

export default AIProvidersSection;
