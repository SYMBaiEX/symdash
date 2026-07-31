/**
 * Convex-safe adapters for AI SDK 7 rich message parts.
 *
 * Tool inputs/results can be arbitrarily large and occasionally include
 * credential-shaped fields. Chat cards only need a useful preview, so values
 * are bounded and common secret keys are redacted before they are persisted in
 * `roomMessages.meta.parts`.
 */

const MAX_STRING_LENGTH = 4_000;
const MAX_ARRAY_LENGTH = 24;
const MAX_OBJECT_KEYS = 40;
const MAX_DEPTH = 5;

function isSecretKey(key: string): boolean {
  const normalized = key.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return (
    normalized.includes("apikey") ||
    normalized.includes("authorization") ||
    normalized.includes("cookie") ||
    normalized.includes("credential") ||
    normalized.includes("password") ||
    normalized.includes("privatekey") ||
    normalized.includes("secret") ||
    normalized.endsWith("token")
  );
}

export function safeRichValue(value: unknown, depth = 0): unknown {
  if (
    value == null ||
    typeof value === "boolean" ||
    typeof value === "number"
  ) {
    return value;
  }
  if (typeof value === "string") {
    return value.length > MAX_STRING_LENGTH
      ? `${value.slice(0, MAX_STRING_LENGTH)}…`
      : value;
  }
  if (depth >= MAX_DEPTH) return "[nested value]";
  if (Array.isArray(value)) {
    const items = value
      .slice(0, MAX_ARRAY_LENGTH)
      .map((item) => safeRichValue(item, depth + 1));
    if (value.length > MAX_ARRAY_LENGTH) {
      items.push(`[${value.length - MAX_ARRAY_LENGTH} more items]`);
    }
    return items;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).slice(
      0,
      MAX_OBJECT_KEYS,
    );
    const result: Record<string, unknown> = {};
    for (const [key, item] of entries) {
      result[key] = isSecretKey(key)
        ? "[redacted]"
        : safeRichValue(item, depth + 1);
    }
    if (Object.keys(value as object).length > MAX_OBJECT_KEYS) {
      result._truncated = true;
    }
    return result;
  }
  return String(value);
}

/**
 * Build the durable chat part for a completed AI SDK tool result.
 *
 * Both the live stream adapter and the post-stream recovery path use this
 * helper so a successfully executed tool cannot be left behind as an
 * `input-streaming` placeholder when the provider stream ends abruptly.
 */
export function completedToolResultPart(input: {
  toolCallId: string;
  toolName: string;
  toolInput: unknown;
  toolOutput: unknown;
}): Record<string, unknown> {
  const output = safeRichValue(input.toolOutput);
  const resultRecord =
    output && typeof output === "object"
      ? (output as Record<string, unknown>)
      : null;
  const approvalRequested =
    resultRecord?.approvalRequired === true ||
    resultRecord?.status === "waiting_for_human";
  const taskId =
    resultRecord?.taskId != null ? String(resultRecord.taskId) : undefined;

  return {
    type: "tool",
    toolCallId: input.toolCallId,
    toolName: input.toolName,
    state: approvalRequested ? "approval-requested" : "output-available",
    input: safeRichValue(input.toolInput),
    output,
    ...(taskId ? { taskId } : {}),
  };
}

export interface RichSourceUrl {
  type: "source-url";
  sourceId: string;
  url: string;
  title?: string;
}

export function safeSourceUrl(
  sourceId: string,
  value: string,
  title?: string,
): RichSourceUrl | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return {
      type: "source-url",
      sourceId,
      url: url.href,
      ...(title ? { title: title.slice(0, 240) } : {}),
    };
  } catch {
    return null;
  }
}

/** Promote web-search tool results into the same source parts emitted by
 * provider-native search. Invalid and duplicate URLs are ignored. */
export function sourcePartsFromToolResult(
  toolCallId: string,
  toolName: string,
  output: unknown,
): RichSourceUrl[] {
  if (toolName !== "web_search" || !output || typeof output !== "object") {
    return [];
  }
  const results = (output as { results?: unknown }).results;
  if (!Array.isArray(results)) return [];

  const seen = new Set<string>();
  const sources: RichSourceUrl[] = [];
  for (const [index, item] of results.slice(0, 8).entries()) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as {
      url?: unknown;
      title?: unknown;
      source?: unknown;
    };
    if (typeof candidate.url !== "string") continue;
    const title =
      typeof candidate.title === "string"
        ? candidate.title
        : typeof candidate.source === "string"
          ? candidate.source
          : undefined;
    const source = safeSourceUrl(
      `${toolCallId}:${index}`,
      candidate.url,
      title,
    );
    if (!source || seen.has(source.url)) continue;
    seen.add(source.url);
    sources.push(source);
  }
  return sources;
}
