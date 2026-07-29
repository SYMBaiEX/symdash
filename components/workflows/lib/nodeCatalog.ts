import type { LucideIcon } from "lucide-react";
import {
  Play,
  Zap,
  GitBranch,
  Shuffle,
  Globe,
  KeyRound,
  ShieldCheck,
  Brain,
  Sparkles,
  Webhook,
  Clock,
  RotateCw,
  FileDown,
} from "lucide-react";
import type { AppNode, BaseNodeData, WorkflowNodeType } from "./types";
import { executableIntegrations } from "@/lib/workflowActions";
import { DEFAULT_AI_MODEL } from "@/lib/ai-models";

/**
 * PURE DATA layer for the workflow builder — taxonomy, default node data, the
 * per-type config-field schema, icon + Starlight accent token, and handle
 * topology. No server imports (mirrors lib/catalog.ts discipline) so it is safe
 * in both the canvas and the config panel.
 *
 * Accents are referenced as CSS-var token names so nothing new enters the
 * palette; consumers wrap them in `color-mix(...)` as needed.
 */

/** Default model for llm/agent nodes — matches lib/catalog.ts DEFAULT_MODEL. */
export const DEFAULT_MODEL = DEFAULT_AI_MODEL;

/**
 * Common to every field. `required` is consumed by lib/validation.ts to flag a
 * node whose config is incomplete (a missing required value → warning ring).
 */
interface ConfigFieldBase {
  key: string;
  label: string;
  /** When true, an empty/missing value marks the node invalid (validation.ts). */
  required?: boolean;
  /** Short helper text rendered under the field in the config panel. */
  hint?: string;
}

/** A single editable config field rendered by NodeConfigPanel. */
export type ConfigField =
  | (ConfigFieldBase & { kind: "text"; placeholder?: string })
  | (ConfigFieldBase & { kind: "textarea"; placeholder?: string; mono?: boolean })
  | (ConfigFieldBase & {
      kind: "select";
      options: Array<{ value: string; label: string }>;
    })
  | (ConfigFieldBase & { kind: "switch" })
  | (ConfigFieldBase & { kind: "slider"; min: number; max: number; step: number })
  | (ConfigFieldBase & { kind: "number"; min?: number; max?: number; step?: number })
  | (ConfigFieldBase & { kind: "branches" })
  | (ConfigFieldBase & { kind: "readonly" })
  // Specialized editors (rendered by NodeConfigPanel, validated by required).
  | (ConfigFieldBase & { kind: "condition-preview" })
  | (ConfigFieldBase & { kind: "transform-preview" })
  | (ConfigFieldBase & { kind: "auth-status" })
  | (ConfigFieldBase & { kind: "credential-picker" })
  | (ConfigFieldBase & { kind: "ai-provider" })
  | (ConfigFieldBase & { kind: "ai-model" })
  // Action node: tool select driven by the chosen integration's EXECUTABLE
  // tools (lib/workflowActions.ts); picking a tool prefills the args editor.
  | (ConfigFieldBase & { kind: "tool-picker" });

export interface NodeSpec {
  type: WorkflowNodeType;
  label: string;
  /** One-line palette description. */
  blurb: string;
  icon: LucideIcon;
  /** A Starlight CSS-var token name, e.g. "--primary". */
  accentVar: string;
  /** Grouping for the palette. */
  group: "triggers" | "logic" | "actions" | "ai" | "io";
  /** Handle topology. */
  hasTarget: boolean;
  hasSource: boolean;
  /** Static labeled source handles (e.g. condition true/false). */
  sourceHandles?: Array<{ id: string; label: string }>;
  /** When true, source handles come from `data.branches` at render time. */
  dynamicBranches?: boolean;
  /** Default `data` for a freshly-dropped node (merged with base). */
  defaultData: Omit<BaseNodeData, "nodeType" | "label">;
  /** Fields the config panel renders for this type. */
  fields: ConfigField[];
}

export const NODE_SPECS: Record<WorkflowNodeType, NodeSpec> = {
  trigger: {
    type: "trigger",
    label: "Trigger",
    blurb: "Starts the workflow",
    icon: Play,
    accentVar: "--primary",
    group: "triggers",
    hasTarget: false,
    hasSource: true,
    defaultData: { triggerKind: "manual", companyEvent: "" },
    fields: [
      {
        key: "triggerKind",
        label: "Trigger kind",
        kind: "select",
        options: [
          { value: "manual", label: "Manual" },
          { value: "event", label: "Company event" },
          { value: "task_created", label: "Task created" },
          { value: "approval", label: "Approval granted" },
        ],
      },
      { key: "companyEvent", label: "Event name", kind: "text", placeholder: "e.g. task.completed" },
    ],
  },
  schedule: {
    type: "schedule",
    label: "Schedule",
    blurb: "Runs on a cron cadence",
    icon: Clock,
    accentVar: "--primary",
    group: "triggers",
    hasTarget: false,
    hasSource: true,
    defaultData: { cron: "0 9 * * *", tz: "UTC", enabled: true },
    fields: [
      { key: "cron", label: "Cron expression", kind: "text", placeholder: "0 9 * * *" },
      { key: "tz", label: "Timezone", kind: "text", placeholder: "UTC" },
      { key: "enabled", label: "Enabled", kind: "switch" },
    ],
  },
  webhook: {
    type: "webhook",
    label: "Webhook",
    blurb: "Inbound HTTP trigger",
    icon: Webhook,
    accentVar: "--accent",
    group: "triggers",
    hasTarget: false,
    hasSource: true,
    defaultData: { method: "POST", path: "/hooks/new", secret: "" },
    fields: [
      {
        key: "method",
        label: "Method",
        kind: "select",
        options: [
          { value: "GET", label: "GET" },
          { value: "POST", label: "POST" },
        ],
      },
      { key: "path", label: "Path", kind: "text", placeholder: "/hooks/new" },
      { key: "secret", label: "Signing secret ref", kind: "text", placeholder: "secret://…" },
    ],
  },
  action: {
    type: "action",
    label: "Action",
    blurb: "Calls an integration tool",
    icon: Zap,
    accentVar: "--accent",
    group: "actions",
    hasTarget: true,
    hasSource: true,
    defaultData: { integrationKey: "", toolName: "", args: "" },
    fields: [
      {
        key: "integrationKey",
        label: "Integration",
        kind: "select",
        // Only integrations the dispatch bus can actually execute — a saved
        // legacy key outside this list renders via the picker's fallback.
        options: executableIntegrations().map((i) => ({
          value: i.key,
          label: i.name,
        })),
        required: true,
      },
      {
        key: "toolName",
        label: "Tool",
        kind: "tool-picker",
        required: true,
      },
      {
        key: "args",
        label: "Arguments (JSON)",
        kind: "textarea",
        placeholder: '{ "query": "{{input.query}}" }',
        mono: true,
        hint: "Tool argument map. {{path}} and {{steps.<nodeId>.output.<path>}} interpolations resolve before the call.",
      },
    ],
  },
  api_request: {
    type: "api_request",
    label: "API request",
    blurb: "HTTP call to any URL",
    icon: Globe,
    accentVar: "--accent",
    group: "actions",
    hasTarget: true,
    hasSource: true,
    defaultData: {
      method: "GET",
      url: "",
      body: "",
      headers: "",
      authRef: "",
      integrationKey: "",
    },
    fields: [
      {
        key: "method",
        label: "Method",
        kind: "select",
        options: [
          { value: "GET", label: "GET" },
          { value: "POST", label: "POST" },
          { value: "PUT", label: "PUT" },
          { value: "PATCH", label: "PATCH" },
          { value: "DELETE", label: "DELETE" },
        ],
      },
      {
        key: "url",
        label: "URL",
        kind: "text",
        placeholder: "https://api.example.com/…",
        required: true,
        hint: "Supports {{path}} interpolation from the running payload.",
      },
      {
        key: "headers",
        label: "Headers (JSON)",
        kind: "textarea",
        placeholder: '{ "Content-Type": "application/json" }',
        mono: true,
      },
      {
        key: "body",
        label: "Body (JSON)",
        kind: "textarea",
        placeholder: "{ }",
        mono: true,
        hint: "Sent for non-GET methods. {{path}} interpolation supported.",
      },
      // Credential picker resolves to authRef (an in-graph auth node) OR a
      // company integration key. Rendered by NodeConfigPanel.
      { key: "authRef", label: "Credential", kind: "credential-picker" },
    ],
  },
  auth: {
    type: "auth",
    label: "Auth",
    blurb: "Provides integration credentials",
    icon: KeyRound,
    accentVar: "--glow",
    group: "actions",
    hasTarget: false,
    hasSource: true,
    defaultData: { integrationKey: "", mode: "sandbox" },
    fields: [
      {
        key: "integrationKey",
        label: "Integration",
        kind: "text",
        placeholder: "e.g. spotify",
        required: true,
      },
      {
        key: "mode",
        label: "Mode",
        kind: "select",
        options: [
          { value: "sandbox", label: "Sandbox" },
          { value: "prod", label: "Production" },
        ],
      },
      // Live configured/missing indicator for integrationKey (NodeConfigPanel).
      { key: "_authStatus", label: "Credential status", kind: "auth-status" },
    ],
  },
  approval: {
    type: "approval",
    label: "Human approval",
    blurb: "Pause for an operator decision",
    icon: ShieldCheck,
    accentVar: "--primary",
    group: "logic",
    hasTarget: true,
    hasSource: false,
    sourceHandles: [
      { id: "approved", label: "Approved" },
      { id: "rejected", label: "Rejected" },
    ],
    defaultData: {
      title: "Workflow approval",
      description: "Review this workflow step before it continues.",
      riskLevel: "medium",
    },
    fields: [
      {
        key: "title",
        label: "Request title",
        kind: "text",
        placeholder: "Approve this action",
        required: true,
      },
      {
        key: "description",
        label: "Decision context",
        kind: "textarea",
        placeholder: "Explain what the operator is approving…",
        required: true,
      },
      {
        key: "riskLevel",
        label: "Risk",
        kind: "select",
        options: [
          { value: "low", label: "Low" },
          { value: "medium", label: "Medium" },
          { value: "high", label: "High" },
        ],
      },
    ],
  },
  condition: {
    type: "condition",
    label: "Condition",
    blurb: "Branch on an expression",
    icon: GitBranch,
    accentVar: "--primary",
    group: "logic",
    hasTarget: true,
    hasSource: false,
    sourceHandles: [
      { id: "true", label: "True" },
      { id: "false", label: "False" },
    ],
    defaultData: { expression: "input.value", comparator: "eq", value: "" },
    fields: [
      {
        key: "expression",
        label: "Left expression",
        kind: "text",
        placeholder: "input.value",
        required: true,
        hint: "Dot-path into the payload; if it doesn't resolve, used as a literal.",
      },
      {
        key: "comparator",
        label: "Comparator",
        kind: "select",
        options: [
          { value: "eq", label: "equals" },
          { value: "neq", label: "not equals" },
          { value: "gt", label: "greater than" },
          { value: "lt", label: "less than" },
          { value: "gte", label: "greater or equal" },
          { value: "lte", label: "less or equal" },
          { value: "contains", label: "contains" },
          { value: "exists", label: "exists" },
          { value: "truthy", label: "is truthy" },
        ],
      },
      { key: "value", label: "Right value", kind: "text", placeholder: "expected…" },
      // Live true/false against an editable sample payload (NodeConfigPanel).
      { key: "_conditionPreview", label: "Live preview", kind: "condition-preview" },
    ],
  },
  transform: {
    type: "transform",
    label: "Transform",
    blurb: "Reshape the payload",
    icon: Shuffle,
    accentVar: "--muted-foreground",
    group: "logic",
    hasTarget: true,
    hasSource: true,
    defaultData: { language: "jsonata", code: "" },
    fields: [
      {
        key: "language",
        label: "Language",
        kind: "select",
        // JavaScript was removed: the engine cannot eval JS in the Convex
        // isolate (old graphs saved with language:"js" now FAIL the step
        // loudly instead of silently passing through).
        options: [{ value: "jsonata", label: "JSONata" }],
      },
      {
        key: "code",
        label: "Code",
        kind: "textarea",
        placeholder: "$.field",
        mono: true,
        required: true,
        hint: "JSONata expression; the result REPLACES the payload.",
      },
      // Live transformed output against editable sample JSON (NodeConfigPanel).
      { key: "_transformPreview", label: "Live preview", kind: "transform-preview" },
    ],
  },
  agent_decision: {
    type: "agent_decision",
    label: "Agent decision",
    blurb: "Route via an agent",
    icon: Brain,
    accentVar: "--primary",
    group: "ai",
    hasTarget: true,
    hasSource: false,
    dynamicBranches: true,
    defaultData: {
      agentRoleKey: "ceo",
      provider: "inherit",
      model: DEFAULT_MODEL,
      prompt: "",
      branches: [
        { id: "branch-a", label: "Path A" },
        { id: "branch-b", label: "Path B" },
      ],
    },
    fields: [
      { key: "agentRoleKey", label: "Agent role", kind: "text", placeholder: "e.g. ceo", required: true },
      { key: "provider", label: "AI provider", kind: "ai-provider" },
      { key: "model", label: "Model", kind: "ai-model" },
      {
        key: "prompt",
        label: "Routing prompt",
        kind: "textarea",
        placeholder: "Decide which path…",
        required: true,
      },
      { key: "branches", label: "Branches", kind: "branches" },
    ],
  },
  llm_prompt: {
    type: "llm_prompt",
    label: "LLM prompt",
    blurb: "Run an inference step",
    icon: Sparkles,
    accentVar: "--glow",
    group: "ai",
    hasTarget: true,
    hasSource: true,
    defaultData: {
      provider: "inherit",
      model: DEFAULT_MODEL,
      system: "",
      prompt: "",
      temperature: 0.7,
      outputMode: "text",
    },
    fields: [
      { key: "provider", label: "AI provider", kind: "ai-provider" },
      { key: "model", label: "Model", kind: "ai-model" },
      { key: "system", label: "System prompt", kind: "textarea", placeholder: "You are…" },
      { key: "prompt", label: "Prompt", kind: "textarea", placeholder: "Instruction…", required: true },
      { key: "temperature", label: "Temperature", kind: "slider", min: 0, max: 2, step: 0.1 },
      {
        key: "outputMode",
        label: "Output",
        kind: "select",
        options: [
          { value: "text", label: "Text" },
          { value: "json", label: "JSON" },
        ],
      },
    ],
  },
  retry: {
    type: "retry",
    label: "Retry",
    blurb: "Re-run on failure",
    icon: RotateCw,
    accentVar: "--destructive",
    group: "logic",
    hasTarget: true,
    hasSource: true,
    sourceHandles: [
      { id: "out", label: "Next" },
      { id: "exhausted", label: "Exhausted" },
    ],
    defaultData: { maxAttempts: 3, backoffMs: 1000, backoff: "exponential" },
    fields: [
      { key: "maxAttempts", label: "Max attempts", kind: "number", min: 1, max: 10, step: 1 },
      { key: "backoffMs", label: "Base delay (ms)", kind: "number", min: 0, step: 100 },
      {
        key: "backoff",
        label: "Strategy",
        kind: "select",
        options: [
          { value: "fixed", label: "Fixed" },
          { value: "exponential", label: "Exponential" },
        ],
      },
    ],
  },
  output: {
    type: "output",
    label: "Output",
    blurb: "Collect the result",
    icon: FileDown,
    accentVar: "--primary",
    group: "io",
    hasTarget: true,
    hasSource: false,
    defaultData: { artifactKind: "json", title: "Result" },
    fields: [
      {
        key: "artifactKind",
        label: "Artifact kind",
        kind: "select",
        options: [
          { value: "text", label: "Text" },
          { value: "json", label: "JSON" },
          { value: "markdown", label: "Markdown" },
          { value: "url", label: "URL" },
          { value: "report", label: "Report" },
        ],
      },
      { key: "title", label: "Title", kind: "text", placeholder: "Result" },
    ],
  },
};

/** Ordered palette groups with display labels. */
export const PALETTE_GROUPS: Array<{
  key: NodeSpec["group"];
  label: string;
  types: WorkflowNodeType[];
}> = [
  { key: "triggers", label: "Triggers", types: ["trigger", "schedule", "webhook"] },
  {
    key: "logic",
    label: "Logic",
    types: ["condition", "approval", "transform", "retry"],
  },
  { key: "ai", label: "Intelligence", types: ["agent_decision", "llm_prompt"] },
  { key: "actions", label: "Actions", types: ["action", "api_request", "auth"] },
  { key: "io", label: "Output", types: ["output"] },
];

/** Quick accent lookup (used by the MiniMap node coloring). */
export const NODE_ACCENT: Record<WorkflowNodeType, string> = Object.fromEntries(
  (Object.keys(NODE_SPECS) as WorkflowNodeType[]).map((t) => [t, NODE_SPECS[t].accentVar]),
) as Record<WorkflowNodeType, string>;

/**
 * Required config keys per node type, derived from NODE_SPECS (fields flagged
 * `required`). Used by lib/validation.ts so the rule set stays in one place.
 * De-duped because a few specialized editors reuse an editable field's key.
 */
export const REQUIRED_KEYS: Record<WorkflowNodeType, string[]> = Object.fromEntries(
  (Object.keys(NODE_SPECS) as WorkflowNodeType[]).map((t) => [
    t,
    Array.from(
      new Set(
        NODE_SPECS[t].fields
          .filter((f) => "required" in f && f.required)
          .map((f) => f.key),
      ),
    ),
  ]),
) as Record<WorkflowNodeType, string[]>;

let nodeSeq = 0;
/** Monotonic, collision-resistant id for a freshly-created node. */
export function nextNodeId(type: WorkflowNodeType): string {
  nodeSeq += 1;
  return `${type}-${Date.now().toString(36)}-${nodeSeq}`;
}

/** Build a fresh AppNode of `type` at `position` with its default data. */
export function makeNode(
  type: WorkflowNodeType,
  position: { x: number; y: number },
): AppNode {
  const spec = NODE_SPECS[type];
  return {
    id: nextNodeId(type),
    type,
    position,
    data: {
      nodeType: type,
      label: spec.label,
      status: "idle",
      ...structuredCloneSafe(spec.defaultData),
    },
  };
}

/** structuredClone with a JSON fallback for older runtimes. */
function structuredCloneSafe<T>(value: T): T {
  try {
    return structuredClone(value);
  } catch {
    return JSON.parse(JSON.stringify(value)) as T;
  }
}
