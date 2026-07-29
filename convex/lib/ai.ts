import { createGateway } from "@ai-sdk/gateway";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import type { ActionCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { resolveApiKey } from "./integrationAuth";
import {
  DEFAULT_AI_MODEL,
  DEFAULT_AI_PROVIDER,
  isAIProviderId,
  nativeModelId,
  normalizeModelForProvider,
  type AgentAIProvider,
  type AIProviderId,
} from "@/lib/ai-models";

/**
 * AI model resolution.
 *
 * Legacy/global workloads may still use the managed Vercel AI Gateway. Company
 * workloads resolve the server default plus any per-agent/workflow override,
 * then use an encrypted company API key for OpenAI, Anthropic, or Google.
 */

export const DEFAULT_MODEL = DEFAULT_AI_MODEL;

export function getGateway() {
  const apiKey = process.env.AI_GATEWAY_API_KEY;
  return createGateway(apiKey ? { apiKey } : {});
}

export function resolveModelId(model?: string): string {
  return model || process.env.AI_GATEWAY_MODEL || DEFAULT_MODEL;
}

/** Returns an AI SDK 7 LanguageModelV4 for managed Gateway inference. */
export function chatModel(model?: string): LanguageModelV4 {
  return getGateway()(resolveModelId(model));
}

export interface CompanyModelSelection {
  provider?: AgentAIProvider;
  model?: string;
}

export interface ResolvedCompanyModel {
  provider: AIProviderId;
  modelId: string;
  model: LanguageModelV4;
}

/**
 * Resolve a company-scoped model. Undefined provider plus an explicit model is
 * treated as legacy Gateway routing; new agents/workflows store "inherit" when
 * they should follow the server default.
 */
export async function companyChatModel(
  ctx: ActionCtx,
  companyId: Id<"companies">,
  selection: CompanyModelSelection = {},
): Promise<ResolvedCompanyModel> {
  const companyDefault = await ctx.runQuery(
    internal.aiSettings.getRuntimeConfig,
    { companyId },
  );

  let provider: AIProviderId;
  let modelId: string;
  if (selection.provider === "inherit") {
    provider = companyDefault.provider;
    modelId = companyDefault.model;
  } else if (isAIProviderId(selection.provider)) {
    provider = selection.provider;
    modelId =
      provider === "gateway"
        ? resolveModelId(selection.model)
        : normalizeModelForProvider(provider, selection.model);
  } else if (selection.model) {
    // Backward compatibility for agents/workflow nodes saved before provider
    // selection existed: their canonical model id ran through the Gateway.
    provider = "gateway";
    modelId = resolveModelId(selection.model);
  } else {
    provider = companyDefault.provider ?? DEFAULT_AI_PROVIDER;
    modelId = companyDefault.model;
  }

  if (provider === "gateway") {
    return { provider, modelId, model: getGateway()(modelId) };
  }

  const integrationKey = `ai_${provider}`;
  const envName =
    provider === "openai"
      ? "OPENAI_API_KEY"
      : provider === "anthropic"
        ? "ANTHROPIC_API_KEY"
        : "GOOGLE_GENERATIVE_AI_API_KEY";
  const apiKey = await resolveApiKey(
    ctx,
    companyId,
    integrationKey,
    envName,
  );
  if (!apiKey) {
    throw new Error(
      `AI_PROVIDER_KEY_MISSING: Add a ${provider} API key in Server Settings → AI Providers.`,
    );
  }

  const nativeId = nativeModelId(modelId);
  if (provider === "openai") {
    return {
      provider,
      modelId,
      model: createOpenAI({ apiKey })(nativeId),
    };
  }
  if (provider === "anthropic") {
    return {
      provider,
      modelId,
      model: createAnthropic({ apiKey })(nativeId),
    };
  }
  return {
    provider,
    modelId,
    model: createGoogleGenerativeAI({ apiKey })(nativeId),
  };
}
