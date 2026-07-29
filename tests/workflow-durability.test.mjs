import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const workflows = read("convex/workflows.ts");
const approvals = read("convex/approvals.ts");
const schema = read("convex/schema.ts");
const taskWorkflow = read("convex/taskWorkflow.ts");
const tasks = read("convex/tasks.ts");
const nodeCatalog = read("components/workflows/lib/nodeCatalog.ts");
const validation = read("components/workflows/lib/validation.ts");
const agentTools = read("convex/agentTools.ts");

test("approval is a real graph node with explicit approved and rejected routes", () => {
  assert.match(schema, /workflowNodeType[\s\S]*?v\.literal\("approval"\)/);
  assert.match(
    nodeCatalog,
    /approval:\s*\{[\s\S]*?sourceHandles:\s*\[[\s\S]*?id:\s*"approved"[\s\S]*?id:\s*"rejected"/,
  );
  assert.match(validation, /Connect the Approved branch/);
  assert.match(validation, /Connect the Rejected branch/);
});

test("approval pause payload pins exact workflow version run step and node", () => {
  assert.match(
    workflows,
    /payload:\s*\{[\s\S]*?kind:\s*"workflow_node"[\s\S]*?workflowId:\s*args\.workflowId[\s\S]*?versionId:\s*args\.versionId[\s\S]*?runId:\s*args\.runId[\s\S]*?stepId:\s*args\.stepId[\s\S]*?nodeId:\s*args\.nodeId/,
  );
  assert.match(
    workflows,
    /ctx\.db\.patch\(args\.stepId,\s*\{[\s\S]*?status:\s*"waiting_approval"[\s\S]*?approvalId/,
  );
  assert.match(
    workflows,
    /ctx\.db\.patch\(args\.runId,\s*\{\s*status:\s*"waiting_approval"/,
  );
  assert.match(
    workflows,
    /status:\s*"waiting_approval"\s+as const/,
  );
});

test("admin decision atomically resolves the linked step and resumes the pinned run", () => {
  assert.match(
    approvals,
    /export const decide = mutation\([\s\S]*?requireCompanyRole\([\s\S]*?"admin"/,
  );
  assert.match(approvals, /run\.versionId !== workflowPayload\.versionId/);
  assert.match(approvals, /step\.approvalId !== args\.approvalId/);
  assert.match(
    approvals,
    /status:\s*"succeeded"[\s\S]*?decision:\s*args\.decision[\s\S]*?status:\s*"queued"/,
  );
  assert.match(
    approvals,
    /versionId:\s*workflowRun\.versionId[\s\S]*?resume:\s*true[\s\S]*?approvalId:\s*args\.approvalId/,
  );
});

test("approved and rejected decisions route by matching handle without duplicate effects", () => {
  assert.match(
    workflows,
    /checkpoint\?\.decision === "approved"[\s\S]*?checkpoint\?\.decision === "rejected"/,
  );
  assert.match(
    workflows,
    /edge\.sourceHandle === checkpoint\.decision/,
  );
  assert.match(
    workflows,
    /RESUMABLE_REUSE_TYPES[\s\S]*?"llm_prompt"[\s\S]*?"api_request"[\s\S]*?"action"/,
  );
  assert.match(
    workflows,
    /export const claimApprovalResume[\s\S]*?run\.status !== "queued"[\s\S]*?status:\s*"running"/,
  );
  assert.match(
    workflows,
    /existing\.status === "succeeded"[\s\S]*?existing\.status === "timed_out"[\s\S]*?return;/,
  );
});

test("duplicate workflow decisions are idempotent and agents cannot decide", () => {
  assert.match(
    approvals,
    /workflowPayload[\s\S]*?approval\.status === args\.decision[\s\S]*?deduplicated:\s*true/,
  );
  assert.doesNotMatch(agentTools, /\bdecide_approval\s*:/);
  assert.doesNotMatch(tasks, /export const agentDecideApproval\b/);
});

test("the stale-run reaper ignores intentional approval waits", () => {
  assert.match(
    workflows,
    /\.filter\(\(q\) => q\.eq\(q\.field\("status"\), "running"\)\)/,
  );
  assert.doesNotMatch(
    workflows,
    /\.filter\(\(q\) => q\.eq\(q\.field\("status"\), "waiting_approval"\)\)/,
  );
});

test("task component lifecycle persists ids and uses onComplete status and cancel", () => {
  assert.match(schema, /taskWorkflowId:\s*v\.optional\(v\.string\(\)\)/);
  assert.match(
    taskWorkflow,
    /workflow\.start\([\s\S]*?onComplete:\s*internal\.taskWorkflow\.onTaskWorkflowComplete[\s\S]*?context:\s*\{\s*taskId:\s*args\.taskId\s*\}[\s\S]*?startAsync:\s*true/,
  );
  assert.match(taskWorkflow, /workflow\.status\(/);
  assert.match(taskWorkflow, /workflow\.cancel\(/);
  assert.match(
    taskWorkflow,
    /requireCompanyRole\(ctx,\s*task\.companyId,\s*"admin"\)/,
  );
  assert.match(
    taskWorkflow,
    /task\.taskWorkflowId !== args\.workflowId/,
  );
  assert.match(
    tasks,
    /internal\.taskWorkflow\.cancelTaskWorkflow/,
  );
});
