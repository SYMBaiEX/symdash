import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  ADMINISTRATOR,
  MANAGE_AGENTS,
  OWNER_CONTROLLED_PERMISSIONS,
  PERMISSIONS,
  grantsAgentManagement,
} from "../convex/lib/permissions.ts";

const agentToolsSource = readFileSync(
  new URL("../convex/agentTools.ts", import.meta.url),
  "utf8",
);
const approvalsSource = readFileSync(
  new URL("../convex/approvals.ts", import.meta.url),
  "utf8",
);
const tasksSource = readFileSync(
  new URL("../convex/tasks.ts", import.meta.url),
  "utf8",
);

test("only explicit owner-controlled permissions delegate agent management", () => {
  assert.equal(grantsAgentManagement([]), false);
  assert.equal(grantsAgentManagement(["manage_server"]), false);
  assert.equal(grantsAgentManagement(["manage_roles", "moderate_members"]), false);
  assert.equal(grantsAgentManagement([MANAGE_AGENTS]), true);
  assert.equal(grantsAgentManagement([ADMINISTRATOR]), true);
});

test("agent-management grants remain owner controlled and visible in the catalog", () => {
  assert.equal(OWNER_CONTROLLED_PERMISSIONS.has(MANAGE_AGENTS), true);
  assert.equal(OWNER_CONTROLLED_PERMISSIONS.has(ADMINISTRATOR), true);
  assert.equal(
    PERMISSIONS.some(
      (permission) =>
        permission.key === MANAGE_AGENTS &&
        permission.label === "Manage Agents",
    ),
    true,
  );
});

test("approval decisions stay on the authenticated human admin boundary", () => {
  assert.match(
    approvalsSource,
    /export const decide = mutation\([\s\S]*?requireCompanyRole\(\s*ctx,\s*approval\.companyId,\s*"admin"/,
  );
  assert.doesNotMatch(agentToolsSource, /\bdecide_approval\s*:/);
  assert.doesNotMatch(tasksSource, /export const agentDecideApproval\b/);
  assert.doesNotMatch(agentToolsSource, /tasks\.agentDecideApproval\b/);
});

test("custom tool approvals are exact, human-approved, one-time grants", () => {
  assert.match(
    approvalsSource,
    /export const consumeApprovedToolGrant = internalMutation/,
  );
  assert.match(approvalsSource, /approval\.agentId !== args\.agentId/);
  assert.match(approvalsSource, /!approval\.decidedByUserId/);
  assert.match(approvalsSource, /payload\.toolName !== args\.toolName/);
  assert.match(
    approvalsSource,
    /payload\.approvalFingerprint !== args\.fingerprint/,
  );
  assert.match(approvalsSource, /payload\.consumedAt != null/);
  assert.match(approvalsSource, /consumedAt: ts/);
  assert.match(approvalsSource, /consumedByCall: args\.consumedByCall/);
  assert.match(
    approvalsSource,
    /\.eq\("companyId", args\.companyId\)\.eq\("status", "approved"\)/,
  );
});

test("pending custom approval requests deduplicate by agent, tool, and fingerprint", () => {
  assert.match(
    approvalsSource,
    /\.eq\("companyId", args\.companyId\)\.eq\("status", "pending"\)/,
  );
  assert.match(approvalsSource, /approval\.agentId !== args\.agentId/);
  assert.match(
    approvalsSource,
    /existing\?\.approvalFingerprint === payload\.approvalFingerprint/,
  );
  assert.match(approvalsSource, /existing\?\.toolName === payload\.toolName/);
  assert.match(
    agentToolsSource,
    /approvalRequired: true,[\s\S]*?status: "waiting_for_human"/,
  );
  assert.match(agentToolsSource, /will not continue automatically/);
});
