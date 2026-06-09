/**
 * Pure, isolate-safe expression helpers for the workflow executor
 * (convex/workflows.ts). No Convex `ctx`, no I/O, NO eval / new Function — safe
 * to run in the default Convex V8 runtime.
 *
 * These back the CONDITION node's evaluator and the {{path}} interpolation used
 * by the API_REQUEST node, per the NODE-DATA CONTRACT.
 */

/** A comparator on the condition node (see condition.data.comparator). */
export type Comparator =
  | "eq"
  | "neq"
  | "gt"
  | "lt"
  | "gte"
  | "lte"
  | "contains"
  | "exists"
  | "truthy";

/**
 * Cross-step outputs collected during a run: nodeId → that node's recorded
 * output. When in scope, the path namespace `steps.<nodeId>.output.<path>`
 * resolves into it (the n8n-style "reach back to any prior step" contract used
 * by e.g. the seeded Spotify demo's `{{steps.api-search-1.output.body…}}`).
 */
export type StepOutputs = Record<string, unknown>;

/**
 * resolvePath(payload, "a.b.c", steps?) — read a dot-path into the running
 * payload. Supports nested objects AND arrays (numeric segments index into
 * arrays, e.g. "results.0.title"). Returns `undefined` when any segment is
 * missing so callers can distinguish "absent" from a literal falsy value.
 *
 * When a `steps` map is provided, paths of the form
 * `steps.<nodeId>.output.<rest…>` resolve against that map instead of the
 * payload (the reserved `steps.` namespace wins over a same-named payload key —
 * intentional, it is the cross-step contract). Anything else under `steps.`
 * (unknown nodeId, missing `output` segment) resolves to `undefined`.
 */
export function resolvePath(
  payload: unknown,
  path: string,
  steps?: StepOutputs,
): unknown {
  if (!path) return undefined;
  const segments = path.split(".").map((s) => s.trim());

  // Cross-step namespace: steps.<nodeId>.output.<rest…>
  if (steps && segments[0] === "steps") {
    if (segments.length < 3 || segments[2] !== "output") return undefined;
    const nodeId = segments[1];
    if (!nodeId || !(nodeId in steps)) return undefined;
    return descend(steps[nodeId], segments.slice(3));
  }

  return descend(payload, segments);
}

/** Walk pre-split segments into a value (the original resolvePath loop). */
function descend(root: unknown, segments: string[]): unknown {
  let cur: unknown = root;
  for (const key of segments) {
    if (key === "") return undefined;
    if (cur == null) return undefined;
    if (Array.isArray(cur)) {
      // Numeric index into the array; anything else can't resolve on an array.
      const idx = Number(key);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) {
        return undefined;
      }
      cur = cur[idx];
    } else if (typeof cur === "object") {
      const obj = cur as Record<string, unknown>;
      if (!(key in obj)) return undefined;
      cur = obj[key];
    } else {
      // Primitive can't be descended into.
      return undefined;
    }
  }
  return cur;
}

/**
 * Resolve the LHS of a condition: `expression` is first tried as a dot-path into
 * the payload; if it does NOT resolve (undefined), it is treated as a literal
 * string (per the contract's "literal fallback"). Returns the resolved value
 * plus whether a path actually matched (so the caller can log it).
 */
export function resolveExpression(
  payload: unknown,
  expression: string,
  steps?: StepOutputs,
): { value: unknown; resolvedAsPath: boolean } {
  const resolved = resolvePath(payload, expression, steps);
  if (resolved !== undefined) return { value: resolved, resolvedAsPath: true };
  return { value: expression, resolvedAsPath: false };
}

/** Both operands look numeric (number, or a numeric-looking string). */
function bothNumeric(a: unknown, b: unknown): boolean {
  return isNumericLike(a) && isNumericLike(b);
}

function isNumericLike(v: unknown): boolean {
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "string" && v.trim() !== "") return Number.isFinite(Number(v));
  return false;
}

function toNumber(v: unknown): number {
  return typeof v === "number" ? v : Number(v);
}

/** Loose string form for eq/neq/contains comparisons. */
function toComparableString(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/** Truthiness that treats empty arrays/objects/strings + "false"/"0" as false. */
export function isTruthy(v: unknown): boolean {
  if (v == null) return false;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0 && !Number.isNaN(v);
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (s === "" || s === "false" || s === "0" || s === "no") return false;
    return true;
  }
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v as object).length > 0;
  return Boolean(v);
}

/**
 * Apply a comparator to an already-resolved LHS and a RHS literal.
 *   • eq / neq         → numeric compare when both numeric, else loose string.
 *   • gt / lt / gte/lte→ numeric compare (NaN-safe: non-numeric → false).
 *   • contains         → substring (strings) or membership (arrays).
 *   • exists           → LHS is not null/undefined (RHS ignored).
 *   • truthy           → isTruthy(LHS) (RHS ignored).
 */
export function compare(
  lhs: unknown,
  comparator: Comparator,
  rhs: string,
): boolean {
  switch (comparator) {
    case "exists":
      return lhs !== undefined && lhs !== null;
    case "truthy":
      return isTruthy(lhs);
    case "eq":
      return bothNumeric(lhs, rhs)
        ? toNumber(lhs) === toNumber(rhs)
        : toComparableString(lhs) === rhs;
    case "neq":
      return bothNumeric(lhs, rhs)
        ? toNumber(lhs) !== toNumber(rhs)
        : toComparableString(lhs) !== rhs;
    case "gt":
      return bothNumeric(lhs, rhs) && toNumber(lhs) > toNumber(rhs);
    case "lt":
      return bothNumeric(lhs, rhs) && toNumber(lhs) < toNumber(rhs);
    case "gte":
      return bothNumeric(lhs, rhs) && toNumber(lhs) >= toNumber(rhs);
    case "lte":
      return bothNumeric(lhs, rhs) && toNumber(lhs) <= toNumber(rhs);
    case "contains": {
      if (Array.isArray(lhs)) {
        return lhs.some((item) =>
          bothNumeric(item, rhs)
            ? toNumber(item) === toNumber(rhs)
            : toComparableString(item) === rhs,
        );
      }
      return toComparableString(lhs).includes(rhs);
    }
    default:
      return false;
  }
}

/** A small set of the known comparators, used to validate node config. */
const KNOWN_COMPARATORS: ReadonlySet<string> = new Set([
  "eq",
  "neq",
  "gt",
  "lt",
  "gte",
  "lte",
  "contains",
  "exists",
  "truthy",
]);

/** Narrow an arbitrary comparator string to the union, defaulting to "truthy". */
export function asComparator(value: unknown): Comparator {
  return typeof value === "string" && KNOWN_COMPARATORS.has(value)
    ? (value as Comparator)
    : "truthy";
}

/**
 * Interpolate {{path}} placeholders in a template string with values resolved
 * from the payload via resolvePath. A path that doesn't resolve becomes "" so
 * urls/bodies don't carry a literal "{{…}}" into the request. Object/array
 * values are JSON-stringified (useful when a body interpolates a sub-object).
 * Pass the run's `steps` map to also resolve {{steps.<nodeId>.output.<path>}}.
 */
export function interpolate(
  template: string,
  payload: unknown,
  steps?: StepOutputs,
): string {
  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, rawPath: string) => {
    const value = resolvePath(payload, rawPath.trim(), steps);
    if (value === undefined || value === null) return "";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }
    try {
      return JSON.stringify(value);
    } catch {
      return "";
    }
  });
}
