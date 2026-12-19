/**
 * Shared AI provider/model catalog.
 *
 * Provider API keys are company-scoped and stay in the encrypted Convex
 * credential vault. Model values remain canonical `provider/model` ids so
 * usage telemetry and old agent/workflow records continue to be readable.
 */

export const AI_PROVIDER_IDS = [
  "gateway",
  "openai",
  "anthropic",
  "google",
] as const;

export type AIProviderId = (typeof AI_PROVIDER_IDS)[number];
export type AgentAIProvider = "inherit" | AIProviderId;

export interface AIModelOption {
  value: string;
  label: string;
  provider: AIProviderId;
  providerLabel: string;
  hint: string;
}

export interface AIProviderOption {
  id: AIProviderId;
  label: string;
  shortLabel: string;
  description: string;
  credentialKey: string | null;
  docsUrl: string;
  managed: boolean;
}

export const AI_PROVIDERS: readonly AIProviderOption[] = [
  {
    id: "gateway",
    label: "SYMDash AI Gateway",
    shortLabel: "Gateway",
    description:
      "Managed fallback with unified routing. No server-owned provider key required.",
    credentialKey: null,
    docsUrl: "https://vercel.com/docs/ai-gateway",
    managed: true,
  },
  {
    id: "openai",
    label: "OpenAI",
    shortLabel: "OpenAI",
    description: "Use this server's encrypted OpenAI API key for inference.",
    credentialKey: "ai_openai",
    docsUrl: "https://platform.openai.com/api-keys",
    managed: false,
  },
  {
    id: "anthropic",
    label: "Anthropic",
    shortLabel: "Anthropic",
    description: "Use this server's encrypted Anthropic API key for Claude.",
    credentialKey: "ai_anthropic",
    docsUrl: "https://console.anthropic.com/settings/keys",
    managed: false,
  },
  {
    id: "google",
    label: "Google AI",
    shortLabel: "Google",
    description: "Use this server's encrypted Google AI Studio key for Gemini.",
    credentialKey: "ai_google",
    docsUrl: "https://aistudio.google.com/apikey",
    managed: false,
  },
] as const;

export const AI_MODELS: readonly AIModelOption[] = [
  {
    value: "deepseek/deepseek-v4-flash",
    label: "DeepSeek v4 Flash",
    provider: "gateway",
    providerLabel: "Gateway",
    hint: "Fast managed default",
  },
  {
    value: "deepseek/deepseek-v4",
    label: "DeepSeek v4",
    provider: "gateway",
    providerLabel: "Gateway",
    hint: "Managed deep reasoning",
  },
  {
    value: "anthropic/claude-opus-4",
    label: "Claude Opus 4",
    provider: "gateway",
    providerLabel: "Gateway",
    hint: "Managed Anthropic routing",
  },
  {
    value: "anthropic/claude-sonnet-4",
    label: "Claude Sonnet 4",
    provider: "gateway",
    providerLabel: "Gateway",
    hint: "Managed balanced routing",
  },
  {
    value: "openai/gpt-5",
    label: "GPT-5",
    provider: "gateway",
    providerLabel: "Gateway",
    hint: "Managed OpenAI routing",
  },
  {
    value: "openai/gpt-5-mini",
    label: "GPT-5 Mini",
    provider: "gateway",
    providerLabel: "Gateway",
    hint: "Managed fast OpenAI routing",
  },
  {
    value: "google/gemini-3-pro",
    label: "Gemini 3 Pro",
    provider: "gateway",
    providerLabel: "Gateway",
    hint: "Managed Google routing",
  },
  {
    value: "google/gemini-3-flash",
    label: "Gemini 3 Flash",
    provider: "gateway",
    providerLabel: "Gateway",
    hint: "Managed fast Google routing",
  },
  {
    value: "openai/gpt-5",
    label: "GPT-5",
    provider: "openai",
    providerLabel: "OpenAI",
    hint: "Direct with your OpenAI key",
  },
  {
    value: "openai/gpt-5-mini",
    label: "GPT-5 Mini",
    provider: "openai",
    providerLabel: "OpenAI",
    hint: "Direct, faster and lower cost",
  },
  {
    value: "anthropic/claude-opus-4-20250514",
    label: "Claude Opus 4",
    provider: "anthropic",
    providerLabel: "Anthropic",
    hint: "Direct high-capability Claude",
  },
  {
    value: "anthropic/claude-sonnet-4-20250514",
    label: "Claude Sonnet 4",
    provider: "anthropic",
    providerLabel: "Anthropic",
    hint: "Direct balanced Claude",
  },
  {
    value: "google/gemini-2.5-pro",
    label: "Gemini 2.5 Pro",
    provider: "google",
    providerLabel: "Google",
    hint: "Direct advanced Gemini",
  },
  {
    value: "google/gemini-2.5-flash",
    label: "Gemini 2.5 Flash",
    provider: "google",
    providerLabel: "Google",
    hint: "Direct fast Gemini",
  },
] as const;

export const DEFAULT_AI_PROVIDER: AIProviderId = "gateway";
export const DEFAULT_AI_MODEL = "deepseek/deepseek-v4-flash";

/**
 * Cross-provider Gateway fallback order. Keep fast, broadly capable models
 * first so transient provider failures degrade predictably without silently
 * routing direct BYOK requests through the Gateway.
 */
export const GATEWAY_FALLBACK_MODEL_ORDER = [
  "deepseek/deepseek-v4-flash",
  "anthropic/claude-sonnet-4",
  "openai/gpt-5-mini",
  "google/gemini-3-flash",
] as const;

/** Stable tool order improves provider-side prompt-cache reuse. */
export const CHAT_TOOL_ORDER = [
  "list_tasks",
  "get_task_status",
  "list_approvals",
  "list_workflows",
  "get_weather",
  "web_search",
  "create_task",
  "update_task",
  "cancel_task",
  "start_task",
  "retry_task",
  "reassign_task",
  "create_artifact",
  "trigger_workflow",
  "handoff_to_teammate",
] as const;

/** Tools that cannot mutate SYMDash state and remain available for synthesis. */
export const SYNTHESIS_READ_ONLY_TOOL_ORDER = [
  "list_tasks",
  "get_task_status",
  "list_approvals",
  "list_workflows",
  "get_weather",
  "web_search",
] as const;

export function gatewayFallbackModels(primaryModel: string): string[] {
  return GATEWAY_FALLBACK_MODEL_ORDER.filter(
    (model) => model !== primaryModel,
  );
}

function intersectToolOrder(
  availableTools: readonly string[],
  preferredOrder: readonly string[],
): string[] {
  const available = new Set(availableTools);
  return preferredOrder.filter((toolName) => available.has(toolName));
}

export function stableChatToolOrder(availableTools: readonly string[]): string[] {
  return intersectToolOrder(availableTools, CHAT_TOOL_ORDER);
}

export function synthesisReadOnlyTools(
  availableTools: readonly string[],
): string[] {
  return intersectToolOrder(availableTools, SYNTHESIS_READ_ONLY_TOOL_ORDER);
}

const JENNI_READ_ONLY_TOOL_NAMES = [
  "get_weather",
  "web_search",
  "get_current_time",
  "calculator",
  "list_my_servers",
  "list_my_tasks",
  "my_calendar",
] as const;

export type ConversationKind = "dm" | "room" | "voice" | "jenni";

export function conversationPlan(kind: ConversationKind, available: string[]) {
  const spoken = kind === "voice" || kind === "jenni";
  return {
    maxSteps: spoken ? (kind === "jenni" ? 6 : 5) : 12,
    readOnlyFrom: spoken ? 3 : 8,
    toolOrder: stableChatToolOrder(available),
    readOnly: kind === "jenni"
      ? intersectToolOrder(available, JENNI_READ_ONLY_TOOL_NAMES)
      : kind === "voice"
        ? intersectToolOrder(available, [...SYNTHESIS_READ_ONLY_TOOL_ORDER, "get_current_time", "calculator"])
        : synthesisReadOnlyTools(available),
    finish: spoken
      ? "Give a concise, conversational 2–4 sentence answer aloud now."
      : "Deliver a concise final answer now.",
  };
}

export interface OperationalErrorData {
  errorClass: string;
  message:
    | "aborted"
    | "authentication_failed"
    | "invalid_request"
    | "rate_limited"
    | "timed_out"
    | "provider_unavailable";
}

/**
 * Reduce an arbitrary provider error to a fixed operational category. The raw
 * message is deliberately never returned because it may contain prompt or key
 * fragments supplied by an upstream provider.
 */
export function operationalErrorData(error: unknown): OperationalErrorData {
  const rawClass =
    error instanceof Error
      ? error.constructor?.name
      : typeof error === "object" && error !== null
        ? error.constructor?.name
        : typeof error;
  const safeClass = String(rawClass || "UnknownError")
    .replace(/[^A-Za-z0-9_.-]/g, "")
    .slice(0, 80) || "UnknownError";
  const lowerClass = safeClass.toLowerCase();
  const errorClass =
    lowerClass.includes("abort")
      ? "AbortError"
      : lowerClass.includes("auth") ||
          lowerClass.includes("forbidden") ||
          lowerClass.includes("permission")
        ? "AuthenticationError"
        : lowerClass.includes("rate")
          ? "RateLimitError"
          : lowerClass.includes("timeout")
            ? "TimeoutError"
            : lowerClass.includes("invalid") ||
                lowerClass.includes("validation") ||
                lowerClass.includes("schema")
              ? "InvalidRequestError"
              : "ProviderError";
  const message =
    errorClass === "AbortError"
      ? "aborted"
      : errorClass === "AuthenticationError"
        ? "authentication_failed"
        : errorClass === "RateLimitError"
          ? "rate_limited"
          : errorClass === "TimeoutError"
            ? "timed_out"
            : errorClass === "InvalidRequestError"
          ? "invalid_request"
          : "provider_unavailable";
  return { errorClass, message };
}

export function isAIProviderId(value: unknown): value is AIProviderId {
  return (
    typeof value === "string" &&
    (AI_PROVIDER_IDS as readonly string[]).includes(value)
  );
}

export function providerById(
  provider: AIProviderId,
): AIProviderOption {
  return AI_PROVIDERS.find((item) => item.id === provider) ?? AI_PROVIDERS[0];
}

export function modelsForProvider(
  provider: AIProviderId,
): readonly AIModelOption[] {
  return AI_MODELS.filter((model) => model.provider === provider);
}

export function defaultModelForProvider(provider: AIProviderId): string {
  return modelsForProvider(provider)[0]?.value ?? DEFAULT_AI_MODEL;
}

export function isModelForProvider(
  provider: AIProviderId,
  model: string | undefined,
): boolean {
  if (!model) return false;
  // Gateway supports a larger and evolving catalog than the curated picker.
  // Preserve valid legacy/custom Gateway ids while direct BYOK providers stay
  // constrained to models verified for their provider adapter.
  if (provider === "gateway") return model.trim().length > 0;
  return modelsForProvider(provider).some((option) => option.value === model);
}

export function normalizeModelForProvider(
  provider: AIProviderId,
  model: string | undefined,
): string {
  return isModelForProvider(provider, model)
    ? (model as string)
    : defaultModelForProvider(provider);
}

export function nativeModelId(model: string): string {
  const slash = model.indexOf("/");
  return slash >= 0 ? model.slice(slash + 1) : model;
}

export const AI_CREDENTIAL_KEYS = new Set(
  AI_PROVIDERS.flatMap((provider) =>
    provider.credentialKey ? [provider.credentialKey] : [],
  ),
);
