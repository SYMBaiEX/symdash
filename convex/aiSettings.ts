import { generateText } from "ai";
import { v } from "convex/values";
import {
  action,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import {
  hasCompanyAgentManagement,
  requireCompanyAgentManagement,
  tryCompany,
  now,
} from "./lib/access";
import { companyChatModel } from "./lib/ai";
import { companyAiRuntimeOptions } from "./lib/aiRuntime";
import {
  AI_PROVIDERS,
  DEFAULT_AI_MODEL,
  DEFAULT_AI_PROVIDER,
  isAIProviderId,
  isModelForProvider,
  normalizeModelForProvider,
  type AIProviderId,
} from "@/lib/ai-models";

const providerValidator = v.union(
  v.literal("gateway"),
  v.literal("openai"),
  v.literal("anthropic"),
  v.literal("google"),
);

type CredentialMeta = { label?: string; last4?: string };

function safeProviderError(error: unknown): string {
  const raw =
    error instanceof Error ? error.message : "Provider connectivity test failed.";
  return raw
    .replace(/\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]+\b/gi, "[redacted]")
    .replace(/\bAIza[A-Za-z0-9_-]+\b/g, "[redacted]")
    .replace(
      /(api[-_ ]?key["']?\s*[:=]\s*)["']?[^\s"',}]+/gi,
      "$1[redacted]",
    )
    .slice(0, 220);
}

async function providerCredentialSummary(
  ctx: Parameters<typeof hasCompanyAgentManagement>[0],
  companyId: Parameters<typeof hasCompanyAgentManagement>[1],
  integrationKey: string,
) {
  const connection = await ctx.db
    .query("companyIntegrations")
    .withIndex("by_company_key", (q) =>
      q.eq("companyId", companyId).eq("integrationKey", integrationKey),
    )
    .unique();
  const credential = connection?.credentialRef
    ? await ctx.db.get(connection.credentialRef)
    : null;
  const meta = (credential?.meta ?? {}) as CredentialMeta;
  return {
    configured: Boolean(credential?.encrypted),
    label: meta.label ?? null,
    last4: meta.last4 ?? null,
  };
}

/**
 * Owner/Manage-Agents safe configuration DTO. API keys are never returned;
 * only configured state plus the active key's display label and last four.
 */
export const getConfiguration = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    if (!(await tryCompany(ctx, args.companyId))) return null;
    if (!(await hasCompanyAgentManagement(ctx, args.companyId))) return null;
    const company = await ctx.db.get(args.companyId);
    if (!company) return null;

    const provider = isAIProviderId(company.aiProvider)
      ? company.aiProvider
      : DEFAULT_AI_PROVIDER;
    const model = normalizeModelForProvider(provider, company.aiModel);

    const providers = await Promise.all(
      AI_PROVIDERS.map(async (item) => {
        if (!item.credentialKey) {
          return {
            id: item.id,
            configured: true,
            label: "Managed by SYMDash",
            last4: null,
          };
        }
        return {
          id: item.id,
          ...(await providerCredentialSummary(
            ctx,
            args.companyId,
            item.credentialKey,
          )),
        };
      }),
    );

    return {
      canManage: true,
      provider,
      model,
      providers,
    };
  },
});

/** Persist the server-wide provider and model used by inherited AI workloads. */
export const updateDefaults = mutation({
  args: {
    companyId: v.id("companies"),
    provider: providerValidator,
    model: v.string(),
  },
  handler: async (ctx, args) => {
    await requireCompanyAgentManagement(ctx, args.companyId);
    if (!isModelForProvider(args.provider, args.model)) {
      throw new Error("Select a model offered by the chosen AI provider.");
    }

    const provider = AI_PROVIDERS.find((item) => item.id === args.provider);
    if (provider?.credentialKey) {
      const summary = await providerCredentialSummary(
        ctx,
        args.companyId,
        provider.credentialKey,
      );
      if (!summary.configured) {
        throw new Error(
          `Add a ${provider.shortLabel} API key before making it the server default.`,
        );
      }
    }

    await ctx.db.patch(args.companyId, {
      aiProvider: args.provider,
      aiModel: args.model,
      updatedAt: now(),
    });
    return { ok: true };
  },
});

/** Internal runtime DTO used by actions before resolving a model provider. */
export const getRuntimeConfig = internalQuery({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args): Promise<{
    provider: AIProviderId;
    model: string;
  }> => {
    const company = await ctx.db.get(args.companyId);
    if (!company) {
      return { provider: DEFAULT_AI_PROVIDER, model: DEFAULT_AI_MODEL };
    }
    const provider = isAIProviderId(company.aiProvider)
      ? company.aiProvider
      : DEFAULT_AI_PROVIDER;
    return {
      provider,
      model: normalizeModelForProvider(provider, company.aiModel),
    };
  },
});

/** Action auth bridge; actions do not have direct database access. */
export const assertAccess = internalQuery({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    await requireCompanyAgentManagement(ctx, args.companyId);
    return { ok: true };
  },
});

/** Validate a configured provider/key with a tiny direct inference request. */
export const testProvider = action({
  args: {
    companyId: v.id("companies"),
    provider: providerValidator,
    model: v.string(),
  },
  handler: async (ctx, args): Promise<{
    ok: boolean;
    latencyMs: number;
    error?: string;
  }> => {
    await ctx.runQuery(internal.aiSettings.assertAccess, {
      companyId: args.companyId,
    });
    if (!isModelForProvider(args.provider, args.model)) {
      return { ok: false, latencyMs: 0, error: "Unsupported model selection." };
    }

    const startedAt = Date.now();
    try {
      const resolved = await companyChatModel(ctx, args.companyId, {
        provider: args.provider,
        model: args.model,
      });
      await generateText({
        model: resolved.model,
        instructions:
          "You are a connectivity check. Follow the instruction exactly.",
        prompt: "Reply with the single word OK.",
        maxOutputTokens: 8,
        ...companyAiRuntimeOptions(
          ctx,
          resolved,
          {
            functionId: "test_ai_provider",
            companyId: args.companyId,
          },
          { includeFallbacks: false, timeout: "connectivity" },
        ),
      });
      return { ok: true, latencyMs: Date.now() - startedAt };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        error: safeProviderError(error),
      };
    }
  },
});
