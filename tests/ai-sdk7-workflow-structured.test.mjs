import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { conversationPlan } from "../lib/ai-models.ts";

const workflowsSource = readFileSync(
  new URL("../convex/workflows.ts", import.meta.url),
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

test("each hosted turn bounds writes and only offers available read tools at the end", () => {
  for (const [kind, max, first] of [["room", 12, 8], ["dm", 12, 8], ["voice", 5, 3], ["jenni", 6, 3]]) {
    const plan = conversationPlan(kind, ["create_task", "list_my_tasks", "web_search"]);
    assert.equal(plan.maxSteps, max);
    assert.equal(plan.readOnlyFrom, first);
    assert.deepEqual(plan.readOnly, kind === "jenni" ? ["web_search", "list_my_tasks"] : ["web_search"]);
    assert.deepEqual(conversationPlan(kind, []).readOnly, []);
    const utilities = conversationPlan(kind, ["calculator", "get_current_time", "trigger_workflow"]);
    assert.deepEqual(utilities.readOnly, first === 3 ? ["get_current_time", "calculator"] : []);
  }
});
