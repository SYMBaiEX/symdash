/**
 * Canonical semantic retrieval contract shared by Convex actions and focused
 * tests. Provider credentials never cross this boundary: routing is expressed
 * only as a non-secret capability choice.
 */
export const SEMANTIC_EMBEDDING_DIMENSIONS = 1536;
export const SEMANTIC_EMBEDDING_MODEL = "openai/text-embedding-3-small";
export const SEMANTIC_EMBEDDING_VERSION = "2026-07-29.v1";
export const SEMANTIC_MAX_SOURCE_CHARS = 12_000;

export type SemanticSourceType = "agentMemory" | "roomMessage" | "artifact";
export type SemanticEmbeddingRoute =
  | "direct-openai"
  | "managed-gateway"
  | "unavailable";

export function chooseSemanticEmbeddingRoute(
  provider: string,
  hasOpenAiKey: boolean,
  hasManagedGateway: boolean,
): SemanticEmbeddingRoute {
  if (provider === "openai" && hasOpenAiKey) return "direct-openai";
  if (hasManagedGateway) return "managed-gateway";
  return "unavailable";
}

export function normalizeSemanticText(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, SEMANTIC_MAX_SOURCE_CHARS);
}

export async function semanticSourceHash(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(normalizeSemanticText(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function isCanonicalEmbedding(value: readonly number[]): boolean {
  return (
    value.length === SEMANTIC_EMBEDDING_DIMENSIONS &&
    value.every(Number.isFinite)
  );
}

export function memoryRecallScore(input: {
  semantic: number;
  importance: number;
  createdAt: number;
  now: number;
}): number {
  const ageDays = Math.max(0, input.now - input.createdAt) / 86_400_000;
  const recency = 1 / (1 + ageDays / 30);
  return input.semantic * 0.62 + input.importance * 0.25 + recency * 0.13;
}
