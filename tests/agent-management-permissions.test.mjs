import assert from "node:assert/strict";
import test from "node:test";

import {
  ADMINISTRATOR,
  MANAGE_AGENTS,
  OWNER_CONTROLLED_PERMISSIONS,
  PERMISSIONS,
  grantsAgentManagement,
} from "../convex/lib/permissions.ts";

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
