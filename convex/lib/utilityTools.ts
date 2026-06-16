import { tool } from "ai";
import { z } from "zod";

/**
 * Pure, no-credential utility tools for the agent runtime (no Convex ctx, no
 * external API). Shared so Jenni + other voice agents can do the small things
 * LLMs are bad at — knowing the real time and doing exact arithmetic — instead
 * of guessing aloud.
 */

export const currentTimeTool = tool({
  description:
    "Get the current real-world date and time. Optionally in a specific IANA time zone (e.g. 'America/New_York', 'Asia/Tokyo', 'Europe/London'). Use for 'what time/day is it', or the time in another city — never guess the current time.",
  inputSchema: z.object({
    time_zone: z
      .string()
      .optional()
      .describe("IANA time zone like 'America/Los_Angeles'. Omit for UTC."),
  }),
  execute: async ({ time_zone }) => {
    const now = new Date();
    try {
      const tz = time_zone || "UTC";
      const formatted = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        dateStyle: "full",
        timeStyle: "long",
      }).format(now);
      return { timeZone: tz, formatted, iso: now.toISOString() };
    } catch {
      return {
        timeZone: "UTC",
        formatted: now.toUTCString(),
        iso: now.toISOString(),
        note: `Unknown time zone "${time_zone}" — showing UTC.`,
      };
    }
  },
});

/**
 * Safe arithmetic evaluator — a tiny recursive-descent parser over
 * + - * / % ^, parentheses, unary +/-, and decimals. NO eval/Function, so an
 * agent (or its prompt-injected input) can never execute arbitrary code.
 */
function evalMath(input: string): number {
  const s = input.replace(/\s+/g, "");
  if (!s) throw new Error("empty expression");
  let i = 0;
  const peek = () => s[i];

  const parseBase = (): number => {
    if (peek() === "(") {
      i++;
      const v = parseExpr();
      if (peek() !== ")") throw new Error("expected ')'");
      i++;
      return v;
    }
    const start = i;
    while (i < s.length && /[0-9.]/.test(s[i])) i++;
    if (i === start) throw new Error(`unexpected '${peek() ?? "end"}'`);
    const n = Number.parseFloat(s.slice(start, i));
    if (Number.isNaN(n)) throw new Error("invalid number");
    return n;
  };

  const parseFactor = (): number => {
    if (peek() === "+") {
      i++;
      return parseFactor();
    }
    if (peek() === "-") {
      i++;
      return -parseFactor();
    }
    let v = parseBase();
    if (peek() === "^") {
      i++;
      v = Math.pow(v, parseFactor()); // right-associative
    }
    return v;
  };

  const parseTerm = (): number => {
    let v = parseFactor();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = s[i++];
      const r = parseFactor();
      v = op === "*" ? v * r : op === "/" ? v / r : v % r;
    }
    return v;
  };

  function parseExpr(): number {
    let v = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = s[i++];
      const r = parseTerm();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  }

  const result = parseExpr();
  if (i !== s.length) throw new Error(`unexpected '${peek()}'`);
  return result;
}

export const calculatorTool = tool({
  description:
    "Evaluate an arithmetic expression exactly: + - * / % ^ (power), parentheses, and decimals. Examples: '(15/100)*240', '2^10', '19.99*3*1.0825'. Use for ANY math rather than computing it in your head.",
  inputSchema: z.object({
    expression: z
      .string()
      .describe("Arithmetic expression, e.g. '3.5 * (2 + 4) - 1'."),
  }),
  execute: async ({ expression }) => {
    try {
      const result = evalMath(expression);
      if (!Number.isFinite(result)) {
        return { error: "Result is not a finite number (e.g. divide by zero)." };
      }
      return { expression, result };
    } catch (e) {
      return {
        error: `Couldn't evaluate: ${e instanceof Error ? e.message : "invalid expression"}`,
      };
    }
  },
});
