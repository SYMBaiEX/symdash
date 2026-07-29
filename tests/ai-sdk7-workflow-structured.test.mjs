import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workflowsSource = readFileSync(
  new URL("../convex/workflows.ts", import.meta.url),
  "utf8",
);
const jenniSource = readFileSync(
  new URL("../convex/jenni.ts", import.meta.url),
  "utf8",
);

test("workflow JSON and branch routing use AI SDK 7 structured outputs", () => {
  assert.match(workflowsSource, /output:\s*Output\.json\(\)/);
  assert.match(workflowsSource, /output:\s*Output\.choice\(\{/);
  assert.doesNotMatch(workflowsSource, /\bgenerateObject\s*\(/);
  assert.doesNotMatch(workflowsSource, /\bstepCountIs\s*\(/);
});

test("both workflow inference nodes use shared company runtime options", () => {
  assert.match(
    workflowsSource,
    /companyAiRuntimeOptions\([\s\S]*?functionId:\s*"workflow_llm_prompt"/,
  );
  assert.match(
    workflowsSource,
    /companyAiRuntimeOptions\([\s\S]*?functionId:\s*"workflow_agent_decision"/,
  );
});

test("structured failures are sanitized and have one bounded fallback", () => {
  assert.match(
    workflowsSource,
    /Structured JSON output failed[\s\S]*?operationalErrorData\(structuredError\)/,
  );
  assert.match(
    workflowsSource,
    /Structured decision output failed[\s\S]*?operationalErrorData\(structuredError\)/,
  );
  assert.ok(
    (workflowsSource.match(/maxAttempts:\s*1/g) ?? []).length >= 2,
    "JSON and decision compatibility fallbacks must each be a single call",
  );
  assert.doesNotMatch(
    workflowsSource,
    /structuredError instanceof Error\s*\?\s*structuredError\.message/,
  );
});

test("Jenni switches to bounded spoken synthesis with actual read-only tools", () => {
  assert.match(jenniSource, /JENNI_READ_ONLY_TOOL_NAMES\.filter/);
  assert.match(jenniSource, /availableToolSet\.has\(toolName\)/);
  assert.match(jenniSource, /activeTools:\s*synthesisTools/);
  assert.match(jenniSource, /if \(stepNumber < 3\) return undefined/);
  assert.match(jenniSource, /concise, conversational 2–4 sentence/);
});
