import { interpolate, type StepOutputs } from "./wfExpressions";
import { assertPublicHttpUrl } from "./ssrfGuard";

/**
 * Pure, isolate-safe HTTP helpers for the workflow executor
 * (convex/workflows.ts). Back the `api_request` node per the NODE-DATA CONTRACT.
 * `fetch` is allowed in the default Convex V8 runtime; nothing here uses
 * eval / new Function.
 */

export type HttpMethod = "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE";

const KNOWN_METHODS: ReadonlySet<string> = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);

/** Narrow an arbitrary method string to the union, defaulting to GET. */
export function asMethod(value: unknown): HttpMethod {
  if (typeof value === "string") {
    const upper = value.toUpperCase();
    if (KNOWN_METHODS.has(upper)) return upper as HttpMethod;
  }
  return "GET";
}

/**
 * Parse an OPTIONAL JSON string of headers into a flat record. Returns {} on a
 * missing/blank/invalid value (the caller logs a warning for invalid JSON).
 */
export function parseHeaders(raw: unknown): {
  headers: Record<string, string>;
  error?: string;
} {
  if (typeof raw !== "string" || raw.trim() === "") return { headers: {} };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const out: Record<string, string> = {};
      for (const [k, val] of Object.entries(parsed as Record<string, unknown>)) {
        out[k] = typeof val === "string" ? val : String(val);
      }
      return { headers: out };
    }
    return { headers: {}, error: "headers JSON must be an object" };
  } catch (err) {
    return {
      headers: {},
      error: err instanceof Error ? err.message : "invalid headers JSON",
    };
  }
}

export type HttpRequestResult = {
  status: number;
  ok: boolean;
  body: unknown;
  url: string;
  method: HttpMethod;
};

/**
 * Build + send an HTTP request for an api_request node.
 *   • `url` and `body` are interpolated with {{path}} values from the payload
 *     (and, when `steps` is provided, {{steps.<nodeId>.output.<path>}} values
 *     from prior step outputs).
 *   • `query`, when present, is appended to the URL as search params (string
 *     values are interpolated; objects/arrays are JSON-stringified) — this is
 *     how a node like the seeded Spotify search carries
 *     `query: { type: "track", q: "{{input.query}}", limit: 1 }`.
 *   • For non-GET methods a JSON `body` is sent (Content-Type defaults to
 *     application/json unless overridden in `headers`).
 *   • `bearerToken`, when present, is injected as Authorization: Bearer <token>
 *     (unless the caller's custom headers already set Authorization).
 * Records { status, ok, body, url, method }; the JSON/text body keeps the
 * response serializable. Network errors throw (the caller marks the step
 * failed with the message) — as does an invalid URL when query params must
 * be appended.
 */
export async function sendHttpRequest(opts: {
  method: HttpMethod;
  url: string;
  body?: string;
  headers?: Record<string, string>;
  bearerToken?: string;
  payload: unknown;
  /** Prior node outputs for {{steps.<nodeId>.output.<path>}} interpolation. */
  steps?: StepOutputs;
  /** Optional search-param map appended to the URL after interpolation. */
  query?: Record<string, unknown>;
}): Promise<HttpRequestResult> {
  let url = interpolate(opts.url, opts.payload, opts.steps);

  // Append node-configured query params. `new URL` throws on a malformed URL —
  // intentionally surfaced as a failed step rather than silently dropping them.
  if (opts.query && Object.keys(opts.query).length > 0) {
    const u = new URL(url);
    for (const [key, raw] of Object.entries(opts.query)) {
      if (raw === undefined || raw === null) continue;
      const value =
        typeof raw === "string"
          ? interpolate(raw, opts.payload, opts.steps)
          : typeof raw === "number" || typeof raw === "boolean"
            ? String(raw)
            : JSON.stringify(raw);
      u.searchParams.set(key, value);
    }
    url = u.toString();
  }

  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  const hasAuthHeader = Object.keys(headers).some(
    (h) => h.toLowerCase() === "authorization",
  );
  if (opts.bearerToken && !hasAuthHeader) {
    headers["Authorization"] = `Bearer ${opts.bearerToken}`;
  }

  // redirect: "error" — never follow a 3xx, so an allowed public host can't
  // 302 us onward to an internal/metadata address (the SSRF guard only validated
  // the first URL).
  const init: RequestInit = { method: opts.method, headers, redirect: "error" };

  // Attach a JSON body for body-bearing methods when one is configured.
  if (
    opts.method !== "GET" &&
    opts.method !== "HEAD" &&
    typeof opts.body === "string" &&
    opts.body.trim()
  ) {
    init.body = interpolate(opts.body, opts.payload, opts.steps);
    const hasContentType = Object.keys(headers).some(
      (h) => h.toLowerCase() === "content-type",
    );
    if (!hasContentType) headers["Content-Type"] = "application/json";
  }

  // SSRF guard: `url` is user-configured on the api_request node and
  // {{interpolated}} from the run payload / prior outputs, so block
  // internal/loopback/link-local/metadata targets before we make the request.
  assertPublicHttpUrl(url);

  const res = await fetch(url, init);
  const contentType = res.headers.get("content-type") ?? "";
  const body = contentType.includes("application/json")
    ? await res.json().catch(() => null)
    : (await res.text().catch(() => "")).slice(0, 8000);

  return { status: res.status, ok: res.ok, body, url, method: opts.method };
}
