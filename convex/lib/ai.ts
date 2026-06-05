import { createGateway } from "@ai-sdk/gateway";

/**
 * Vercel AI Gateway helper. All Space Case inference routes through the
 * gateway (observability, fallbacks, zero data retention). The API key and
 * default model are set as Convex deployment env vars.
 */

export const DEFAULT_MODEL = "deepseek/deepseek-v4-flash";

export function getGateway() {
  const apiKey = process.env.AI_GATEWAY_API_KEY;
  return createGateway(apiKey ? { apiKey } : {});
}

export function resolveModelId(model?: string): string {
  return model || process.env.AI_GATEWAY_MODEL || DEFAULT_MODEL;
}

/** Returns a LanguageModel for AI SDK `generateText` / `generateObject`. */
export function chatModel(model?: string) {
  return getGateway()(resolveModelId(model));
}
