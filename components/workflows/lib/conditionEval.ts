/**
 * conditionEval — a CLIENT mirror of the executor's condition logic, used by the
 * NodeConfigPanel live preview so the operator sees the same true/false the
 * backend will compute.
 *
 * This is a FAITHFUL port of convex/lib/wfExpressions.ts (resolvePath /
 * resolveExpression / compare / isTruthy). Keep the two in lock-step: any change
 * to the executor's comparator semantics must be mirrored here, or the preview
 * will lie about what a run will do.
 *
 * Honors the NODE-DATA CONTRACT for `condition.data`:
 *   expression : a dot-path into the running payload (e.g. "input.value",
 *                "body.status"); if it doesn't resolve, the literal string is
 *                used as the LHS.
 *   comparator : "eq" | "neq" | "gt" | "lt" | "gte" | "lte" | "contains"
 *                | "exists" | "truthy".
 *   value      : RHS literal (ignored for "exists"/"truthy"). Coerced to number
 *                for gt/lt/gte/lte/eq/neq when BOTH sides are numeric.
 *
 * PURE: no server imports, no side effects — safe in the canvas/config panel.
 */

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

export interface ConditionConfig {
  expression: string;
  comparator: Comparator;
  value: string;
}

/**
 * Resolve a dot-path into `payload`. Mirrors the backend's array-first traversal
 * (numeric segments index into arrays; anything else can't resolve on an array).
 * Returns `{ found, value }` so callers can distinguish "absent" from a literal
 * falsy value — `found` is false the moment a segment can't be descended.
 */
export function resolvePath(
  payload: unknown,
  path: string,
): { found: boolean; value: unknown } {
  if (!path) return { found: false, value: undefined };
  const segments = path.split(".");
  let cur: unknown = payload;
  for (const raw of segments) {
    const key = raw.trim();
    if (key === "") return { found: false, value: undefined };
    if (cur == null) return { found: false, value: undefined };
    if (Array.isArray(cur)) {
      const idx = Number(key);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) {
        return { found: false, value: undefined };
      }
      cur = cur[idx];
    } else if (typeof cur === "object") {
      const obj = cur as Record<string, unknown>;
      if (!(key in obj)) return { found: false, value: undefined };
      cur = obj[key];
    } else {
      // Primitive can't be descended into.
      return { found: false, value: undefined };
    }
  }
  return { found: true, value: cur };
}

/** Resolve the LHS: a dot-path into the payload, else the literal string. */
export function resolveLhs(payload: unknown, expression: string): unknown {
  const { found, value } = resolvePath(payload, expression);
  return found ? value : expression;
}

/** Both operands look numeric (number, or a numeric-looking string). */
function isNumericLike(v: unknown): boolean {
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "string" && v.trim() !== "") return Number.isFinite(Number(v));
  return false;
}
function bothNumeric(a: unknown, b: unknown): boolean {
  return isNumericLike(a) && isNumericLike(b);
}
function toNumber(v: unknown): number {
  return typeof v === "number" ? v : Number(v);
}

/** Loose string form for eq/neq/contains comparisons (mirrors the backend). */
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

/** Truthiness that treats empty arrays/objects/strings + "false"/"0"/"no" as false. */
function isTruthy(v: unknown): boolean {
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

/** Evaluate a condition config against a payload → boolean. */
export function evalCondition(
  config: ConditionConfig,
  payload: unknown,
): boolean {
  const expression = config.expression ?? "";
  const rhs = config.value ?? "";
  const lhs = resolveLhs(payload, expression);

  switch (config.comparator) {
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
