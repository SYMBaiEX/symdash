import jsonata from "jsonata";

/**
 * Pure, isolate-safe TRANSFORM execution for the workflow executor
 * (convex/workflows.ts). Backs the `transform` node per the NODE-DATA CONTRACT.
 *
 * jsonata is pure JavaScript (it does NOT use eval / new Function) and bundles
 * cleanly into the default Convex V8 runtime — verified by evaluating it there.
 *
 * `js` mode is NOT supported: a real JS interpreter would need eval /
 * new Function, which are FORBIDDEN in the isolate. The builder no longer
 * offers JavaScript as a language; old saved graphs that still carry
 * language:"js" FAIL the step loudly (a silent passthrough that reported
 * "succeeded" was worse — it hid that the transform never ran).
 */

export type TransformLanguage = "jsonata" | "js";

export type TransformResult =
  | { ok: true; output: unknown; note?: string }
  | { ok: false; error: string };

/**
 * Run a transform against the running payload. On success the returned `output`
 * REPLACES the payload (per the contract). On a jsonata evaluation/parse error
 * — or on the unsupported `js` language — we return `{ ok: false, error }` so
 * the caller marks the step failed with a clear message.
 */
export async function runTransform(
  language: TransformLanguage,
  code: string,
  payload: unknown,
): Promise<TransformResult> {
  // JavaScript transforms cannot run in the isolate — fail LOUDLY so the
  // operator re-authors the node instead of trusting a no-op "success".
  if (language === "js") {
    return {
      ok: false,
      error:
        "JavaScript transforms are not supported (no eval in the workflow " +
        "isolate). Re-author this transform as JSONata.",
    };
  }

  const trimmed = (code ?? "").trim();

  // Empty code is a no-op passthrough — nothing to evaluate, not an error.
  if (!trimmed) {
    return { ok: true, output: payload, note: "Empty transform — passthrough." };
  }

  return evaluateJsonata(trimmed, payload);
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
