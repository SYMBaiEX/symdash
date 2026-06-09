/**
 * Pure, isolate-safe 5-field cron matching for the workflow SCHEDULE trigger
 * dispatcher (convex/workflows.ts dispatchScheduledWorkflows). No deps, no
 * eval — just string parsing + Intl for timezone wall-clock conversion.
 *
 * Field order (classic cron, minute granularity — the dispatcher itself runs
 * once a minute, so no seconds field):
 *
 *     minute  hour  day-of-month  month  day-of-week
 *     0-59    0-23  1-31          1-12   0-7 (0 and 7 = Sunday)
 *
 * Supported syntax per field:
 *   • `*`            any value
 *   • `N`            exact value
 *   • `A-B`          inclusive range (no wrap-around — `22-3` never matches)
 *   • `*​/N`, `A-B/N`, `A/N`  steps (every N within the base range; a bare
 *                    `A/N` means "from A to the field max, every N")
 *   • `A,B,C`        lists — each element may itself be a value/range/step
 *
 * Vixie-cron day rule: when BOTH day-of-month and day-of-week are restricted
 * (neither is `*`), the day matches when EITHER matches (`0 9 1 * 1` fires on
 * the 1st of the month AND every Monday). Otherwise both must match (trivially
 * true for the unrestricted `*` side).
 */

/** The wall-clock components cron cares about, in the schedule's timezone. */
export interface WallClockParts {
  minute: number;
  hour: number; // 0-23
  dayOfMonth: number; // 1-31
  month: number; // 1-12
  dayOfWeek: number; // 0-6, Sunday = 0
}

/** Intl weekday short-name → cron day-of-week number (Sunday = 0). */
const WEEKDAY_NUM: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/**
 * Project an instant onto the wall clock of an IANA timezone using Intl (the
 * only tz database available in the isolate). An invalid/blank tz silently
 * falls back to UTC — a schedule with a typo'd timezone still fires, just in
 * UTC, rather than never firing.
 */
export function getWallClockParts(date: Date, tz: string): WallClockParts {
  let formatter: Intl.DateTimeFormat;
  const options: Intl.DateTimeFormatOptions = {
    minute: "numeric",
    hour: "numeric",
    hourCycle: "h23", // midnight is 0, not 24
    day: "numeric",
    month: "numeric",
    weekday: "short",
  };
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      ...options,
      timeZone: tz && tz.trim() ? tz.trim() : "UTC",
    });
  } catch {
    formatter = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
  }

  const parts: WallClockParts = {
    minute: 0,
    hour: 0,
    dayOfMonth: 1,
    month: 1,
    dayOfWeek: 0,
  };
  for (const part of formatter.formatToParts(date)) {
    switch (part.type) {
      case "minute":
        parts.minute = Number(part.value);
        break;
      case "hour":
        parts.hour = Number(part.value);
        break;
      case "day":
        parts.dayOfMonth = Number(part.value);
        break;
      case "month":
        parts.month = Number(part.value);
        break;
      case "weekday":
        parts.dayOfWeek = WEEKDAY_NUM[part.value] ?? 0;
        break;
    }
  }
  return parts;
}

/**
 * Does a 5-field cron expression match a wall-clock instant? Malformed
 * expressions (wrong field count, junk tokens) simply never match — the
 * dispatcher must not throw over one bad node config.
 */
export function cronMatches(expr: string, t: WallClockParts): boolean {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  const [minute, hour, dom, month, dow] = fields;

  const minuteOk = fieldMatches(minute, t.minute, 0, 59);
  const hourOk = fieldMatches(hour, t.hour, 0, 23);
  const monthOk = fieldMatches(month, t.month, 1, 12);

  // Vixie day rule: both restricted → OR; otherwise AND (the `*` side is
  // trivially true, so AND degenerates to the restricted side).
  const domRestricted = dom !== "*";
  const dowRestricted = dow !== "*";
  const domOk = fieldMatches(dom, t.dayOfMonth, 1, 31);
  const dowOk = fieldMatches(dow, t.dayOfWeek, 0, 6, normalizeDow);
  const dayOk =
    domRestricted && dowRestricted ? domOk || dowOk : domOk && dowOk;

  return minuteOk && hourOk && monthOk && dayOk;
}

/** Cron allows 7 for Sunday; normalize onto the 0-6 comparison space. */
function normalizeDow(n: number): number {
  return n === 7 ? 0 : n;
}

/** Match one cron field (possibly a comma list) against a value. */
function fieldMatches(
  field: string,
  value: number,
  min: number,
  max: number,
  normalize?: (n: number) => number,
): boolean {
  for (const part of field.split(",")) {
    const token = part.trim();
    if (token && tokenMatches(token, value, min, max, normalize)) return true;
  }
  return false;
}

/** Match a single list element: `*`, `N`, `A-B`, optionally with `/step`. */
function tokenMatches(
  token: string,
  value: number,
  min: number,
  max: number,
  normalize?: (n: number) => number,
): boolean {
  // Split off an optional /step suffix.
  let base = token;
  let step = 1;
  const slash = token.indexOf("/");
  if (slash >= 0) {
    base = token.slice(0, slash);
    step = Number(token.slice(slash + 1));
    if (!Number.isInteger(step) || step < 1) return false;
  }

  let lo: number;
  let hi: number;
  if (base === "*") {
    lo = min;
    hi = max;
  } else if (base.includes("-")) {
    const [a, b] = base.split("-");
    const loParsed = parseNum(a, min, max, normalize);
    const hiParsed = parseNum(b, min, max, normalize);
    if (loParsed === null || hiParsed === null || loParsed > hiParsed) {
      return false; // no wrap-around ranges
    }
    lo = loParsed;
    hi = hiParsed;
  } else {
    const n = parseNum(base, min, max, normalize);
    if (n === null) return false;
    if (slash < 0) return n === value; // bare exact value
    // `A/step` — vixie semantics: from A up to the field max, every step.
    lo = n;
    hi = max;
  }

  if (value < lo || value > hi) return false;
  return (value - lo) % step === 0;
}

/** Parse + bounds-check one numeric token; null when invalid. */
function parseNum(
  raw: string,
  min: number,
  max: number,
  normalize?: (n: number) => number,
): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  let n = Number(trimmed);
  if (normalize) n = normalize(n);
  if (n < min || n > max) {
    // Tolerate dow=7 (Sunday) pre-normalization; everything else is invalid.
    return null;
  }
  return n;
}
