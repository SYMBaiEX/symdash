import jsonata from "jsonata";

/**
 * Pure, isolate-safe TRANSFORM execution for the workflow executor
 * (convex/workflows.ts). Backs the `transform` node per the NODE-DATA CONTRACT.
 *
 * jsonata is pure JavaScript (it does NOT use eval / new Function) and bundles
 * cleanly into the default Convex V8 runtime — verified by evaluating it there.
 * We still keep a structured result type so the caller can surface a clean
 * "js transform not supported" warning + passthrough for the `js` language mode.
 */

export type TransformLanguage = "jsonata" | "js";

export type TransformResult =
  | { ok: true; output: unknown; note?: string }
  | { ok: false; error: string };

/**
 * Run a transform against the running payload. On success the returned `output`
 * REPLACES the payload (per the contract). On a jsonata evaluation/parse error
 * we return `{ ok: false, error }` so the caller can mark the step failed with
 * the engine's own message.
 *
 * `js` mode: a real JS interpreter would need eval / new Function, which are
 * FORBIDDEN in the isolate. Per the contract we attempt to evaluate the same
 * code as JSONata (a superset of simple field-mapping expressions covers most
 * "js" transforms authors actually write); only if THAT fails do we passthrough
 * with a clear unsupported note rather than failing the step.
 */
export async function runTransform(
  language: TransformLanguage,
  code: string,
  payload: unknown,
): Promise<TransformResult> {
  const trimmed = (code ?? "").trim();

  // Empty code is a no-op passthrough — nothing to evaluate, not an error.
  if (!trimmed) {
    return { ok: true, output: payload, note: "Empty transform — passthrough." };
  }

  if (language === "jsonata") {
    return evaluateJsonata(trimmed, payload);
  }

  // language === "js": no safe JS evaluation in the isolate. Try JSONata as a
  // best-effort (covers `$.field`-style mappings); on failure → passthrough.
  const attempt = await evaluateJsonata(trimmed, payload);
  if (attempt.ok) {
    return {
      ok: true,
      output: attempt.output,
      note: "js transform evaluated as JSONata (no eval in isolate).",
    };
  }
  return {
    ok: true,
    output: payload,
    note:
      "js transform not supported in isolate — passthrough " +
      "(use JSONata for in-engine transforms).",
  };
}

/** Evaluate a JSONata expression, normalizing the result + errors. */
async function evaluateJsonata(
  code: string,
  payload: unknown,
): Promise<TransformResult> {
  let expression: ReturnType<typeof jsonata>;
  try {
    expression = jsonata(code);
  } catch (err) {
    return { ok: false, error: jsonataMessage(err) };
  }
  try {
    const result = await expression.evaluate(payload);
    // jsonata returns `undefined` when nothing matches; keep that as a
    // JSON-serializable null so the payload + stepOutput stay clean.
    return { ok: true, output: result === undefined ? null : result };
  } catch (err) {
    return { ok: false, error: jsonataMessage(err) };
  }
}

/** Pull a readable message out of a jsonata error (it exposes .message/.code). */
function jsonataMessage(err: unknown): string {
  if (err && typeof err === "object") {
    const e = err as { message?: unknown; code?: unknown };
    const msg = typeof e.message === "string" ? e.message : "JSONata error";
    return typeof e.code === "string" ? `${msg} (${e.code})` : msg;
  }
  return err instanceof Error ? err.message : String(err);
}
