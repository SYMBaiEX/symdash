"use client";

import * as React from "react";
import { useUpdateNodeInternals } from "@xyflow/react";
import { useQuery } from "convex/react";
import { motion, AnimatePresence } from "motion/react";
import {
  Plus,
  Trash2,
  Copy,
  SlidersHorizontal,
  X,
  KeyRound,
  CheckCircle2,
  CircleSlash,
  Loader2,
  Check,
  Link2,
} from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { slideInRight } from "@/lib/motion";

import { NODE_SPECS, type ConfigField } from "./lib/nodeCatalog";
import { executableActionsFor } from "@/lib/workflowActions";
import {
  AI_PROVIDERS,
  defaultModelForProvider,
  isAIProviderId,
  modelsForProvider,
  providerById,
  type AgentAIProvider,
  type AIProviderId,
} from "@/lib/ai-models";
import type { AppNode, BaseNodeData, NodeBranch } from "./lib/types";
import { evalCondition, type Comparator } from "./lib/conditionEval";

/** An auth node present in the current graph (for the credential picker). */
export interface AuthNodeRef {
  id: string;
  label: string;
  integrationKey: string;
}

/**
 * Right rail. Edits the selected node's `data` by type. Every field calls
 * `patchNodeData(id, partial)` which the builder applies as an IMMUTABLE
 * replace (`{...n, data:{...n.data,...partial}}`) — React Flow only re-renders a
 * node when its object identity changes. Dynamic-branch types call
 * `useUpdateNodeInternals(id)` after editing `branches` so RF re-measures the
 * handle positions (required or new handles aren't connectable).
 */
export interface NodeConfigPanelProps {
  node: AppNode | null;
  onPatch: (id: string, partial: Partial<BaseNodeData>) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onClose?: () => void;
  readOnly?: boolean;
  className?: string;
  /** Company scope for credential/auth status queries (optional). */
  companyId?: Id<"companies">;
  /** Auth nodes in the current graph, offered by the credential picker. */
  authNodes?: AuthNodeRef[];
  /** The workflow being edited — enables the webhook-URL field (optional). */
  workflowId?: Id<"workflows">;
}

export function NodeConfigPanel({
  node,
  onPatch,
  onDelete,
  onDuplicate,
  onClose,
  readOnly = false,
  className,
  companyId,
  authNodes = [],
  workflowId,
}: NodeConfigPanelProps) {
  const updateNodeInternals = useUpdateNodeInternals();

  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)}>
      <AnimatePresence mode="wait" initial={false}>
        {node ? (
          <motion.div
            key={node.id}
            variants={slideInRight}
            initial="initial"
            animate="animate"
            exit="exit"
            className="flex h-full min-h-0 flex-col"
          >
            <ConfigBody
              node={node}
              readOnly={readOnly}
              onPatch={onPatch}
              onDelete={onDelete}
              onDuplicate={onDuplicate}
              onClose={onClose}
              updateNodeInternals={updateNodeInternals}
              companyId={companyId}
              authNodes={authNodes}
              workflowId={workflowId}
            />
          </motion.div>
        ) : (
          <motion.div
            key="empty"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center"
          >
            <span className="glass-inset flex size-12 items-center justify-center rounded-2xl text-muted-foreground">
              <SlidersHorizontal className="size-5" aria-hidden strokeWidth={1.5} />
            </span>
            <p className="text-sm font-medium text-foreground">No node selected</p>
            <p className="max-w-[26ch] text-[11px] text-muted-foreground">
              Select a node on the canvas to configure its behavior.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ConfigBody({
  node,
  readOnly,
  onPatch,
  onDelete,
  onDuplicate,
  onClose,
  updateNodeInternals,
  companyId,
  authNodes,
  workflowId,
}: {
  node: AppNode;
  readOnly: boolean;
  onPatch: (id: string, partial: Partial<BaseNodeData>) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onClose?: () => void;
  updateNodeInternals: (id: string | string[]) => void;
  companyId?: Id<"companies">;
  authNodes: AuthNodeRef[];
  workflowId?: Id<"workflows">;
}) {
  const spec = NODE_SPECS[node.data.nodeType];
  const Icon = spec.icon;
  const accent = `var(${spec.accentVar})`;
  const data = node.data as Record<string, unknown>;

  const patch = React.useCallback(
    (partial: Partial<BaseNodeData>) => onPatch(node.id, partial),
    [node.id, onPatch],
  );

  return (
    <>
      {/* Header */}
      <div className="flex shrink-0 items-center gap-2.5 border-b border-border/50 px-3 py-3">
        <span
          className="flex size-8 shrink-0 items-center justify-center rounded-lg"
          style={{ background: `color-mix(in oklch, ${accent} 16%, transparent)`, color: accent }}
        >
          <Icon className="size-4" aria-hidden strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            {spec.label}
          </p>
        </div>
        {onClose ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="size-8 shrink-0 lg:hidden"
            aria-label="Close panel"
          >
            <X className="size-4" />
          </Button>
        ) : null}
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 px-3 py-4">
          {/* Label (always editable) */}
          <Field label="Label">
            <Input
              value={node.data.label}
              disabled={readOnly}
              onChange={(e) => patch({ label: e.target.value })}
              placeholder={spec.label}
            />
          </Field>

          {/* Per-type fields. Keyed by index because a few specialized editors
              intentionally reuse an editable field's key. */}
          {spec.fields.map((field, i) => (
            <FieldRenderer
              key={`${field.kind}-${field.key}-${i}`}
              field={field}
              value={data[field.key]}
              data={data}
              disabled={readOnly}
              companyId={companyId}
              authNodes={authNodes}
              onChange={(value) => patch({ [field.key]: value } as Partial<BaseNodeData>)}
              onPatch={patch}
              onBranchesChange={(branches) => {
                patch({ branches } as Partial<BaseNodeData>);
                // Re-measure handles next frame, after the patch lands.
                requestAnimationFrame(() => updateNodeInternals(node.id));
              }}
            />
          ))}

          {/* Webhook triggers surface their live inbound URL (minted on
              publish — see workflows.publishWorkflow / getWorkflowWebhook). */}
          {node.data.nodeType === "webhook" ? (
            <WebhookUrlField workflowId={workflowId} />
          ) : null}

          {/* Notes */}
          <Field label="Notes">
            <Textarea
              value={node.data.notes ?? ""}
              disabled={readOnly}
              onChange={(e) => patch({ notes: e.target.value })}
              placeholder="Operator note…"
              rows={2}
            />
          </Field>
        </div>
      </ScrollArea>

      {/* Footer actions */}
      {!readOnly ? (
        <div className="flex shrink-0 items-center gap-2 border-t border-border/50 px-3 py-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onDuplicate(node.id)}
            className="flex-1"
          >
            <Copy className="size-3.5" aria-hidden />
            Duplicate
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onDelete(node.id)}
            className="flex-1 border-destructive/30 text-destructive hover:bg-destructive/10"
          >
            <Trash2 className="size-3.5" aria-hidden />
            Delete
          </Button>
        </div>
      ) : null}
    </>
  );
}

// ── Field primitives ─────────────────────────────────────────────────────────

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </Label>
      {children}
      {hint ? (
        <p className="text-[10.5px] leading-snug text-muted-foreground/70">{hint}</p>
      ) : null}
    </div>
  );
}

function FieldRenderer({
  field,
  value,
  data,
  disabled,
  companyId,
  authNodes,
  onChange,
  onPatch,
  onBranchesChange,
}: {
  field: ConfigField;
  value: unknown;
  data: Record<string, unknown>;
  disabled: boolean;
  companyId?: Id<"companies">;
  authNodes: AuthNodeRef[];
  onChange: (value: unknown) => void;
  onPatch: (partial: Partial<BaseNodeData>) => void;
  onBranchesChange: (branches: NodeBranch[]) => void;
}) {
  const hint = "hint" in field ? field.hint : undefined;
  switch (field.kind) {
    case "text":
      return (
        <Field label={field.label} hint={hint}>
          <Input
            value={typeof value === "string" ? value : ""}
            disabled={disabled}
            placeholder={field.placeholder}
            onChange={(e) => onChange(e.target.value)}
          />
        </Field>
      );

    case "readonly":
      return (
        <Field label={field.label} hint={hint}>
          <Input
            value={typeof value === "string" ? value : ""}
            readOnly
            className="font-mono text-xs text-muted-foreground"
          />
        </Field>
      );

    case "textarea":
      return (
        <Field label={field.label} hint={hint}>
          <Textarea
            value={typeof value === "string" ? value : ""}
            disabled={disabled}
            placeholder={field.placeholder}
            rows={4}
            onChange={(e) => onChange(e.target.value)}
            className={cn(field.mono && "font-mono text-xs")}
          />
        </Field>
      );

    case "number":
      return (
        <Field label={field.label} hint={hint}>
          <Input
            type="number"
            inputMode="numeric"
            value={typeof value === "number" ? value : ""}
            disabled={disabled}
            min={field.min}
            max={field.max}
            step={field.step}
            onChange={(e) => {
              const n = e.target.value === "" ? "" : Number(e.target.value);
              onChange(n === "" ? undefined : n);
            }}
          />
        </Field>
      );

    case "select":
      return (
        <Field label={field.label} hint={hint}>
          <Select
            value={typeof value === "string" ? value : undefined}
            disabled={disabled}
            onValueChange={(v) => onChange(v)}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Select…" />
            </SelectTrigger>
            <SelectContent>
              {field.options.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      );

    case "switch":
      return (
        <div className="flex items-center justify-between gap-3 py-0.5">
          <Label className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            {field.label}
          </Label>
          <Switch
            checked={value === true}
            disabled={disabled}
            onCheckedChange={(checked) => onChange(checked)}
          />
        </div>
      );

    case "slider": {
      const v = typeof value === "number" ? value : field.min;
      return (
        <Field label={`${field.label} · ${v.toFixed(field.step < 1 ? 1 : 0)}`}>
          <Slider
            value={[v]}
            min={field.min}
            max={field.max}
            step={field.step}
            disabled={disabled}
            onValueChange={([next]) => onChange(next)}
          />
        </Field>
      );
    }

    case "branches":
      return (
        <BranchesField
          value={value}
          disabled={disabled}
          onChange={onBranchesChange}
        />
      );

    case "condition-preview":
      return <ConditionPreview data={data} />;

    case "transform-preview":
      return <TransformPreview data={data} />;

    case "auth-status":
      return <AuthStatusField data={data} companyId={companyId} />;

    case "credential-picker":
      return (
        <CredentialPicker
          data={data}
          companyId={companyId}
          authNodes={authNodes}
          disabled={disabled}
          onPatch={onPatch}
        />
      );

    case "ai-provider":
      return (
        <AIProviderField
          value={value}
          disabled={disabled}
          onPatch={onPatch}
        />
      );

    case "ai-model":
      return (
        <AIModelField
          value={value}
          data={data}
          disabled={disabled}
          companyId={companyId}
          onChange={onChange}
        />
      );

    case "tool-picker":
      return (
        <ToolPicker
          label={field.label}
          value={typeof value === "string" ? value : ""}
          data={data}
          disabled={disabled}
          onPatch={onPatch}
        />
      );

    default:
      return null;
  }
}

// ── Specialized editors ───────────────────────────────────────────────────────

function AIProviderField({
  value,
  disabled,
  onPatch,
}: {
  value: unknown;
  disabled: boolean;
  onPatch: (partial: Partial<BaseNodeData>) => void;
}) {
  const provider: AgentAIProvider =
    value === "inherit" || isAIProviderId(value) ? value : "gateway";
  return (
    <Field
      label="AI provider"
      hint="Inherit follows the server default. Direct providers use the encrypted server key."
    >
      <Select
        value={provider}
        disabled={disabled}
        onValueChange={(next) => {
          const selected = next as AgentAIProvider;
          onPatch(
            selected === "inherit"
              ? { provider: selected }
              : {
                  provider: selected,
                  model: defaultModelForProvider(selected),
                },
          );
        }}
      >
        <SelectTrigger className="w-full">
          <SelectValue placeholder="Select a provider…" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="inherit">Inherit server default</SelectItem>
          {AI_PROVIDERS.map((item) => (
            <SelectItem key={item.id} value={item.id}>
              {item.label} · {item.managed ? "managed" : "BYOK"}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function AIModelField({
  value,
  data,
  disabled,
  companyId,
  onChange,
}: {
  value: unknown;
  data: Record<string, unknown>;
  disabled: boolean;
  companyId?: Id<"companies">;
  onChange: (value: unknown) => void;
}) {
  const config = useQuery(
    api.aiSettings.getConfiguration,
    companyId ? { companyId } : "skip",
  );
  const storedProvider = data.provider;
  const inherits = storedProvider === "inherit";
  const provider: AIProviderId = inherits
    ? (config?.provider ?? "gateway")
    : isAIProviderId(storedProvider)
      ? storedProvider
      : "gateway";
  const providerOptions = modelsForProvider(provider);
  const storedModel = typeof value === "string" ? value : "";
  const options =
    provider === "gateway" &&
    storedModel &&
    !providerOptions.some((option) => option.value === storedModel)
      ? [
          ...providerOptions,
          {
            value: storedModel,
            label: storedModel.split("/").pop() ?? storedModel,
            provider: "gateway" as const,
            providerLabel: "Gateway",
            hint: "Saved Gateway model",
          },
        ]
      : providerOptions;
  const model =
    inherits
      ? (config?.model ?? defaultModelForProvider(provider))
      : storedModel && options.some((option) => option.value === storedModel)
        ? storedModel
        : defaultModelForProvider(provider);

  return (
    <Field
      label="Model"
      hint={
        inherits
          ? `Inherited from ${providerById(provider).label}.`
          : `Runs through ${providerById(provider).label}.`
      }
    >
      <Select
        value={model}
        disabled={disabled || inherits}
        onValueChange={onChange}
      >
        <SelectTrigger className="w-full">
          <SelectValue placeholder="Select a model…" />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem
              key={`${provider}-${option.value}`}
              value={option.value}
            >
              {option.label} · {option.hint}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/**
 * Action-node tool select — options come from the chosen integration's
 * EXECUTABLE tools (lib/workflowActions.ts, mirrored by the engine's dispatch
 * bus), so the builder can only configure calls that actually run. Picking a
 * tool prefills the args editor when it's empty; the selected tool's
 * description, params, and risk render underneath. Unknown legacy
 * integration/tool pairs fall back to a plain text input so old graphs stay
 * editable (the engine fails those steps loudly at run time).
 */
function ToolPicker({
  label,
  value,
  data,
  disabled,
  onPatch,
}: {
  label: string;
  value: string;
  data: Record<string, unknown>;
  disabled: boolean;
  onPatch: (partial: Partial<BaseNodeData>) => void;
}) {
  const integrationKey =
    typeof data.integrationKey === "string" ? data.integrationKey.trim() : "";
  const tools = executableActionsFor(integrationKey);
  const selected = tools.find((t) => t.toolName === value);

  if (!integrationKey || tools.length === 0) {
    return (
      <Field
        label={label}
        hint={
          integrationKey
            ? `${integrationKey} has no executable workflow tools yet — this step will fail at run time.`
            : "Pick an integration first."
        }
      >
        <Input
          value={value}
          disabled={disabled || !integrationKey}
          placeholder="tool name"
          onChange={(e) => onPatch({ toolName: e.target.value } as Partial<BaseNodeData>)}
        />
      </Field>
    );
  }

  return (
    <Field label={label}>
      <Select
        value={selected ? value : undefined}
        disabled={disabled}
        onValueChange={(toolName) => {
          const meta = tools.find((t) => t.toolName === toolName);
          const args = typeof data.args === "string" ? data.args.trim() : "";
          // Prefill the args editor only when it's empty — never clobber
          // hand-written arguments on a tool switch.
          onPatch({
            toolName,
            ...(meta && !args ? { args: meta.argsExample } : {}),
          } as Partial<BaseNodeData>);
        }}
      >
        <SelectTrigger className="w-full">
          <SelectValue placeholder={value ? `${value} (not executable)` : "Select a tool…"} />
        </SelectTrigger>
        <SelectContent>
          {tools.map((t) => (
            <SelectItem key={t.toolName} value={t.toolName}>
              {t.toolName}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {selected ? (
        <div className="space-y-1 rounded-lg bg-muted/20 px-2.5 py-2">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "rounded-sm px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wider",
                selected.risk === "high"
                  ? "bg-destructive/15 text-destructive"
                  : selected.risk === "medium"
                    ? "bg-amber-500/15 text-amber-400"
                    : "bg-emerald-500/15 text-emerald-400",
              )}
            >
              {selected.risk} risk
            </span>
            <span className="text-[10.5px] text-muted-foreground/80">
              {selected.description}
            </span>
          </div>
          <p className="font-mono text-[10px] leading-snug text-muted-foreground/70">
            {selected.argsHint}
          </p>
        </div>
      ) : null}
    </Field>
  );
}

/** Live true/false for a condition node against an editable sample payload. */
function ConditionPreview({ data }: { data: Record<string, unknown> }) {
  const [sample, setSample] = React.useState('{\n  "input": { "value": "" }\n}');

  const { result, error } = React.useMemo(() => {
    let payload: unknown;
    try {
      payload = sample.trim() ? JSON.parse(sample) : {};
    } catch (e) {
      return { result: null, error: e instanceof Error ? e.message : "Invalid JSON" };
    }
    try {
      const res = evalCondition(
        {
          expression: typeof data.expression === "string" ? data.expression : "",
          comparator: (typeof data.comparator === "string"
            ? data.comparator
            : "eq") as Comparator,
          value: typeof data.value === "string" ? data.value : "",
        },
        payload,
      );
      return { result: res, error: null as string | null };
    } catch (e) {
      return { result: null, error: e instanceof Error ? e.message : "Eval error" };
    }
  }, [sample, data.expression, data.comparator, data.value]);

  return (
    <Field label="Live preview" hint="Edit the sample payload to test the condition.">
      <Textarea
        value={sample}
        onChange={(e) => setSample(e.target.value)}
        rows={4}
        className="font-mono text-xs"
        aria-label="Sample payload JSON"
      />
      <div
        role="status"
        aria-live="polite"
        className={cn(
          "mt-1.5 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium",
          error
            ? "bg-destructive/10 text-destructive"
            : result
              ? "bg-[var(--chart-4)]/12 text-[var(--chart-4)]"
              : "bg-muted/40 text-muted-foreground",
        )}
      >
        {error ? (
          <>
            <CircleSlash className="size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{error}</span>
          </>
        ) : (
          <>
            <span
              aria-hidden
              className={cn(
                "size-1.5 rounded-full",
                result ? "bg-[var(--chart-4)]" : "bg-muted-foreground",
              )}
            />
            Evaluates to {String(result)}
          </>
        )}
      </div>
    </Field>
  );
}

/** Live JSONata output for a transform node against editable sample JSON. */
function TransformPreview({ data }: { data: Record<string, unknown> }) {
  const [sample, setSample] = React.useState('{\n  "value": 1\n}');
  // Async (jsonata) result lives in state; the synchronous pre-conditions
  // (empty code, unsupported language, invalid sample JSON) are derived during
  // render so we never call setState synchronously inside the effect
  // (react-hooks/set-state-in-effect). Only the async evaluation touches state,
  // and every write there is guarded by the `cancelled` flag.
  const [asyncOutput, setAsyncOutput] = React.useState<string | null>(null);
  const [asyncError, setAsyncError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  const code = typeof data.code === "string" ? data.code : "";
  const language = typeof data.language === "string" ? data.language : "jsonata";

  // Synchronous gate computed at render time: when it short-circuits, the async
  // effect stays idle and we show this result instead of the async one.
  const gate = React.useMemo<
    | { kind: "idle" }
    | { kind: "blocked"; error: string }
    | { kind: "run"; payload: unknown }
  >(() => {
    if (!code.trim()) return { kind: "idle" };
    if (language === "js") {
      return {
        kind: "blocked",
        error:
          "JavaScript transforms are no longer supported — switch the language to JSONata.",
      };
    }
    try {
      return { kind: "run", payload: sample.trim() ? JSON.parse(sample) : {} };
    } catch (e) {
      return {
        kind: "blocked",
        error: e instanceof Error ? e.message : "Invalid JSON",
      };
    }
  }, [code, language, sample]);

  // Reset the async state at render time whenever the inputs that feed a "run"
  // change, so the effect body never has to call setState synchronously
  // (render-time adjustment:
  // https://react.dev/reference/react/useState#storing-information-from-previous-renders).
  // A non-"run" gate renders synchronously, so its pending flag is forced false.
  const runKey = gate.kind === "run" ? `${code} ${sample}` : null;
  const [prevRunKey, setPrevRunKey] = React.useState(runKey);
  if (runKey !== prevRunKey) {
    setPrevRunKey(runKey);
    setPending(runKey !== null);
  }

  React.useEffect(() => {
    // Only the "run" gate kicks the async evaluator; all other gates render
    // synchronously (above) without any setState in the effect body.
    if (gate.kind !== "run") {
      return;
    }
    let cancelled = false;
    const payload = gate.payload;
    // jsonata is a CJS module (`export = jsonata`) — import lazily so it never
    // enters the SSR bundle and only loads when a transform node is inspected.
    // Interop differs by bundler: the callable may live on the module itself
    // (CJS) or on `.default` (esModuleInterop). Type both as a callable factory.
    type JsonataFactory = (expr: string) => { evaluate: (input: unknown) => Promise<unknown> };
    void (async () => {
      try {
        const mod = (await import("jsonata")) as unknown as
          | JsonataFactory
          | { default: JsonataFactory };
        const jsonata: JsonataFactory =
          typeof mod === "function" ? mod : mod.default;
        const expr = jsonata(code);
        const res = await expr.evaluate(payload);
        if (cancelled) return;
        setAsyncError(null);
        setAsyncOutput(JSON.stringify(res, null, 2));
      } catch (e) {
        if (cancelled) return;
        setAsyncOutput(null);
        setAsyncError(e instanceof Error ? e.message : "Evaluation error");
      } finally {
        if (!cancelled) setPending(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [gate, code]);

  // Resolve what to display: a blocked gate wins (synchronous error); an idle
  // gate clears everything; a running gate shows the latest async result.
  const error = gate.kind === "blocked" ? gate.error : asyncError;
  const output =
    gate.kind === "blocked" || gate.kind === "idle" ? null : asyncOutput;

  return (
    <Field label="Live preview" hint="Edit the sample JSON to test the expression.">
      <Textarea
        value={sample}
        onChange={(e) => setSample(e.target.value)}
        rows={4}
        className="font-mono text-xs"
        aria-label="Sample payload JSON"
      />
      <div className="mt-1.5">
        {pending ? (
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Loader2 className="size-3 animate-spin" aria-hidden />
            Evaluating…
          </p>
        ) : error ? (
          <p className="flex items-start gap-1.5 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
            <CircleSlash className="mt-px size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        ) : output != null ? (
          <pre className="glass-inset max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg px-2.5 py-2 font-mono text-[10.5px] leading-relaxed text-foreground/90">
            {output}
          </pre>
        ) : (
          <p className="text-[11px] text-muted-foreground/70">
            Enter a JSONata expression to preview the result.
          </p>
        )}
      </div>
    </Field>
  );
}

/** Configured/missing credential indicator for an auth node's integrationKey. */
function AuthStatusField({
  data,
  companyId,
}: {
  data: Record<string, unknown>;
  companyId?: Id<"companies">;
}) {
  const integrationKey =
    typeof data.integrationKey === "string" ? data.integrationKey.trim() : "";
  const status = useCredentialStatus(companyId, integrationKey);

  return (
    <Field label="Credential status">
      <CredentialStatusPill integrationKey={integrationKey} status={status} />
    </Field>
  );
}

/**
 * Live inbound URL for a webhook trigger node. The slug is minted when the
 * workflow is PUBLISHED (workflows.publishWorkflow upserts the
 * integrationWebhooks row), so before publish we show a hint instead. The URL
 * targets the Convex HTTP-actions origin: NEXT_PUBLIC_CONVEX_URL with
 * `.convex.cloud` swapped for `.convex.site`, + /workflows/hook/<slug>.
 */
function WebhookUrlField({ workflowId }: { workflowId?: Id<"workflows"> }) {
  const hook = useQuery(
    api.workflows.getWorkflowWebhook,
    workflowId ? { workflowId } : "skip",
  );
  const [copied, setCopied] = React.useState(false);

  const url = React.useMemo(() => {
    if (!hook?.slug) return null;
    const base = (process.env.NEXT_PUBLIC_CONVEX_URL ?? "")
      .replace(".convex.cloud", ".convex.site")
      .replace(/\/$/, "");
    if (!base) return null;
    return `${base}/workflows/hook/${hook.slug}`;
  }, [hook]);

  const copy = React.useCallback(async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Webhook URL copied");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy — select the URL manually");
    }
  }, [url]);

  if (!workflowId) return null;

  return (
    <Field
      label="Webhook URL"
      hint={
        url
          ? hook?.hasSecret
            ? "POST JSON here with the x-webhook-secret header to trigger a run."
            : "POST JSON here to trigger a run."
          : undefined
      }
    >
      {url ? (
        <>
          <div className="flex items-center gap-1.5">
            <Input
              readOnly
              value={url}
              onFocus={(e) => e.currentTarget.select()}
              className="h-9 font-mono text-[11px]"
              aria-label="Webhook URL"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => void copy()}
              className="size-9 shrink-0"
              aria-label="Copy webhook URL"
            >
              {copied ? (
                <Check className="size-3.5 text-[var(--chart-4)]" aria-hidden />
              ) : (
                <Copy className="size-3.5" aria-hidden />
              )}
            </Button>
          </div>
          {hook && !hook.enabled ? (
            <p className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-[var(--color-status-warning)]/12 px-2.5 py-1.5 text-[11px] text-[var(--color-status-warning)]">
              <CircleSlash className="mt-px size-3.5 shrink-0" aria-hidden />
              <span className="min-w-0">
                Disabled — republish with this webhook trigger to re-enable it.
              </span>
            </p>
          ) : null}
        </>
      ) : (
        <p className="flex items-start gap-1.5 rounded-lg bg-muted/40 px-2.5 py-1.5 text-[11px] text-muted-foreground">
          <Link2 className="mt-px size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0">
            Publish this workflow to mint its inbound webhook URL.
          </span>
        </p>
      )}
    </Field>
  );
}

/**
 * Credential picker for api_request nodes: choose an in-graph auth node (sets
 * authRef + clears integrationKey) or a direct company integration (sets
 * integrationKey + clears authRef), or none. Shows which credential resolves.
 */
function CredentialPicker({
  data,
  companyId,
  authNodes,
  disabled,
  onPatch,
}: {
  data: Record<string, unknown>;
  companyId?: Id<"companies">;
  authNodes: AuthNodeRef[];
  disabled: boolean;
  onPatch: (partial: Partial<BaseNodeData>) => void;
}) {
  const authRef = typeof data.authRef === "string" ? data.authRef : "";
  const integrationKey =
    typeof data.integrationKey === "string" ? data.integrationKey : "";

  const NONE = "__none__";
  const value = authRef
    ? `auth:${authRef}`
    : integrationKey
      ? `key:${integrationKey}`
      : NONE;

  // The integrations available to this company (for direct integrationKey).
  const integrations = useQuery(
    api.integrations.listForCompany,
    companyId ? { companyId } : "skip",
  );

  // Resolve which integrationKey the current selection ultimately uses.
  const resolvedKey = authRef
    ? (authNodes.find((a) => a.id === authRef)?.integrationKey ?? "")
    : integrationKey;
  const status = useCredentialStatus(companyId, resolvedKey);

  const onSelect = (next: string) => {
    if (next === NONE) {
      onPatch({ authRef: "", integrationKey: "" } as Partial<BaseNodeData>);
    } else if (next.startsWith("auth:")) {
      onPatch({
        authRef: next.slice(5),
        integrationKey: "",
      } as Partial<BaseNodeData>);
    } else if (next.startsWith("key:")) {
      onPatch({
        integrationKey: next.slice(4),
        authRef: "",
      } as Partial<BaseNodeData>);
    }
  };

  return (
    <Field
      label="Credential"
      hint="Pick an in-graph Auth node or a company integration. Injected as a Bearer token."
    >
      <Select value={value} disabled={disabled} onValueChange={onSelect}>
        <SelectTrigger className="w-full">
          <SelectValue placeholder="No credential" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>No credential</SelectItem>
          {authNodes.length > 0 ? (
            <SelectGroupLabel>Auth nodes</SelectGroupLabel>
          ) : null}
          {authNodes.map((a) => (
            <SelectItem key={a.id} value={`auth:${a.id}`}>
              {a.label}
              {a.integrationKey ? ` · ${a.integrationKey}` : ""}
            </SelectItem>
          ))}
          {integrations && integrations.length > 0 ? (
            <SelectGroupLabel>Integrations</SelectGroupLabel>
          ) : null}
          {(integrations ?? []).map((it) => (
            <SelectItem key={it.key} value={`key:${it.key}`}>
              {it.name ?? it.key}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {resolvedKey ? (
        <div className="mt-1.5">
          <CredentialStatusPill integrationKey={resolvedKey} status={status} />
        </div>
      ) : null}
    </Field>
  );
}

function SelectGroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/60">
      {children}
    </div>
  );
}

type CredStatus = "configured" | "missing" | "unknown" | "loading";

/**
 * Resolve whether a credential exists for an integrationKey in this company.
 * "configured" when listCredentials returns ≥1 api_key row; "missing" otherwise.
 */
function useCredentialStatus(
  companyId: Id<"companies"> | undefined,
  integrationKey: string,
): CredStatus {
  const creds = useQuery(
    api.credentials.listCredentials,
    companyId && integrationKey ? { companyId, integrationKey } : "skip",
  );
  if (!companyId || !integrationKey) return "unknown";
  if (creds === undefined) return "loading";
  return creds.length > 0 ? "configured" : "missing";
}

function CredentialStatusPill({
  integrationKey,
  status,
}: {
  integrationKey: string;
  status: CredStatus;
}) {
  if (!integrationKey) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg bg-muted/40 px-2.5 py-1.5 text-[11px] text-muted-foreground">
        <KeyRound className="size-3.5" aria-hidden />
        No integration set
      </span>
    );
  }
  if (status === "loading" || status === "unknown") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg bg-muted/40 px-2.5 py-1.5 text-[11px] text-muted-foreground">
        {status === "loading" ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
        ) : (
          <KeyRound className="size-3.5" aria-hidden />
        )}
        <span className="font-mono">{integrationKey}</span>
      </span>
    );
  }
  const configured = status === "configured";
  return (
    <span
      role="status"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium",
        configured
          ? "bg-[var(--chart-4)]/12 text-[var(--chart-4)]"
          : "bg-[var(--color-status-warning)]/12 text-[var(--color-status-warning)]",
      )}
    >
      {configured ? (
        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
      ) : (
        <CircleSlash className="size-3.5 shrink-0" aria-hidden />
      )}
      <span className="font-mono">{integrationKey}</span>
      <span>· {configured ? "configured" : "missing"}</span>
    </span>
  );
}

function BranchesField({
  value,
  disabled,
  onChange,
}: {
  value: unknown;
  disabled: boolean;
  onChange: (branches: NodeBranch[]) => void;
}) {
  // Stable per-instance prefix (useId) + a monotonic counter ref. Both are pure,
  // so branch ids stay unique without an impure call (Date.now/Math.random).
  const idPrefix = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const seq = React.useRef(0);
  const branches: NodeBranch[] = Array.isArray(value)
    ? (value as NodeBranch[]).filter(
        (b) => b && typeof b === "object" && typeof b.id === "string",
      )
    : [];

  const addBranch = () => {
    seq.current += 1;
    const id = `branch-${idPrefix}-${seq.current}`;
    onChange([...branches, { id, label: `Path ${branches.length + 1}` }]);
  };
  const removeBranch = (id: string) => onChange(branches.filter((b) => b.id !== id));
  const renameBranch = (id: string, label: string) =>
    onChange(branches.map((b) => (b.id === id ? { ...b, label } : b)));

  return (
    <Field label="Branches">
      <div className="space-y-1.5">
        {branches.map((b) => (
          <div key={b.id} className="flex items-center gap-1.5">
            <Input
              value={b.label}
              disabled={disabled}
              onChange={(e) => renameBranch(b.id, e.target.value)}
              className="h-9"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={disabled || branches.length <= 1}
              onClick={() => removeBranch(b.id)}
              className="size-9 shrink-0 text-muted-foreground hover:text-destructive"
              aria-label={`Remove ${b.label}`}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))}
        {!disabled ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addBranch}
            className="w-full"
          >
            <Plus className="size-3.5" aria-hidden />
            Add branch
          </Button>
        ) : null}
      </div>
    </Field>
  );
}

export default NodeConfigPanel;
