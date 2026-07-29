import type { GatewayProviderOptions } from "@ai-sdk/gateway";
import type {
  JSONObject,
  SharedV4ProviderOptions,
} from "@ai-sdk/provider";
import type {
  GenerateTextStepEndEvent,
  Telemetry,
  TelemetryOptions,
} from "ai";
import type { ActionCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { ResolvedCompanyModel } from "./ai";
import {
  gatewayFallbackModels,
  operationalErrorData,
} from "@/lib/ai-models";

export interface AiRuntimeScope {
  functionId: string;
  companyId?: Id<"companies">;
  agentId?: Id<"agents">;
  taskId?: Id<"tasks">;
}

function compact<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, item]) => item !== undefined),
  ) as T;
}

function usageData(usage: GenerateTextStepEndEvent["usage"]) {
  return compact({
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.totalTokens,
    cacheReadTokens: usage.inputTokenDetails.cacheReadTokens,
    cacheWriteTokens: usage.inputTokenDetails.cacheWriteTokens,
    reasoningTokens: usage.outputTokenDetails.reasoningTokens,
  });
}

/**
 * Custom AI SDK 7 lifecycle integration. It records operational counters only;
 * inputs, outputs, tool arguments/results, and provider error text never enter
 * the event payload.
 */
function privateConvexTelemetry(
  ctx: ActionCtx,
  scope: AiRuntimeScope,
): Telemetry {
  let callId: string | undefined;

  const write = async (
    name: string,
    data: Record<string, unknown>,
    severity: "debug" | "info" | "warn" | "error" = "info",
  ) => {
    try {
      await ctx.runMutation(internal.telemetry.log, {
        companyId: scope.companyId,
        agentId: scope.agentId,
        taskId: scope.taskId,
        type: "ai",
        name,
        data: compact({
          functionId: scope.functionId,
          callId,
          ...data,
        }),
        severity,
      });
    } catch {
      // Telemetry is always best-effort and must never break inference.
    }
  };

  return {
    onStart(event) {
      if ("callId" in event) callId = event.callId;
    },
    async onStepEnd(event: GenerateTextStepEndEvent) {
      callId = event.callId;
      await write("ai_step_completed", {
        stepNumber: event.stepNumber,
        provider: event.model.provider,
        model: event.model.modelId,
        finishReason: event.finishReason,
        latencyMs: event.performance.stepTimeMs,
        toolNames: event.toolCalls.map((call) => call.toolName),
        toolCount: event.toolCalls.length,
        warningsCount: event.warnings?.length ?? 0,
        ...usageData(event.usage),
      });
    },
    async onEnd(event) {
      if (!("steps" in event) || !("finalStep" in event)) return;
      callId = event.callId;
      await write("ai_run_completed", {
        stepNumber: event.stepNumber,
        provider: event.model.provider,
        model: event.model.modelId,
        finishReason: event.finishReason,
        latencyMs: event.steps.reduce(
          (total, step) => total + step.performance.stepTimeMs,
          0,
        ),
        toolNames: Array.from(
          new Set(event.toolCalls.map((call) => call.toolName)),
        ),
        toolCount: event.toolCalls.length,
        warningsCount: event.warnings?.length ?? 0,
        ...usageData(event.usage),
      });
    },
    async onError(error: unknown) {
      await write("ai_run_failed", { ...operationalErrorData(error) }, "error");
    },
  };
}

export function gatewayProviderOptions(
  modelId: string,
  scope: AiRuntimeScope,
  options: { includeFallbacks?: boolean } = {},
): SharedV4ProviderOptions {
  const tags = [
    "symdash",
    `function:${scope.functionId}`,
    scope.companyId ? `company:${scope.companyId}` : undefined,
    scope.agentId ? `agent:${scope.agentId}` : undefined,
    scope.taskId ? `task:${scope.taskId}` : undefined,
  ].filter((tag): tag is string => Boolean(tag));

  const gateway: GatewayProviderOptions = {
    caching: "auto",
    tags,
  };
  // quotaEntityId is intentionally omitted. Vercel only accepts IDs backed by
  // a quota created through its Quotas API; an arbitrary company ID causes the
  // entire inference request to fail with GatewayInvalidRequestError. The
  // company/agent/task tags above retain per-tenant usage attribution without
  // requiring provisioned quota entities.
  if (options.includeFallbacks !== false) {
    gateway.models = gatewayFallbackModels(modelId);
  }
  return { gateway: gateway as unknown as JSONObject };
}

export function privateTelemetry(
  ctx: ActionCtx,
  scope: AiRuntimeScope,
): TelemetryOptions {
  return {
    functionId: scope.functionId,
    recordInputs: false,
    recordOutputs: false,
    integrations: [privateConvexTelemetry(ctx, scope)],
  };
}

export function companyAiRuntimeOptions(
  ctx: ActionCtx,
  resolved: Pick<ResolvedCompanyModel, "provider" | "modelId">,
  scope: AiRuntimeScope,
  options: { includeFallbacks?: boolean } = {},
) {
  return {
    providerOptions:
      resolved.provider === "gateway"
        ? gatewayProviderOptions(resolved.modelId, scope, options)
        : undefined,
    telemetry: privateTelemetry(ctx, scope),
  };
}
