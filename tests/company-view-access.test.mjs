import assert from "node:assert/strict";
import test from "node:test";

import {
  SERVER_ADMIN_VIEWS,
  canAccessCompanyView,
  isServerAdminView,
} from "../lib/company-view-access.ts";

test("server operational views require owner/admin access", () => {
  assert.deepEqual(SERVER_ADMIN_VIEWS, [
    "tasks",
    "integrations",
    "traces",
    "settings",
  ]);
  for (const view of SERVER_ADMIN_VIEWS) {
    assert.equal(isServerAdminView(view), true);
    assert.equal(
      canAccessCompanyView(view, {
        canManage: false,
        canManageAgents: false,
      }),
      false,
    );
    assert.equal(
      canAccessCompanyView(view, {
        canManage: true,
        canManageAgents: false,
      }),
      true,
    );
  }
});

test("chat remains open while Agent Builder keeps its delegated permission", () => {
  const delegatedAgentManager = {
    canManage: false,
    canManageAgents: true,
  };

  assert.equal(canAccessCompanyView("room", delegatedAgentManager), true);
  assert.equal(canAccessCompanyView("command", delegatedAgentManager), true);
  assert.equal(canAccessCompanyView("agents", delegatedAgentManager), true);
  assert.equal(canAccessCompanyView("tasks", delegatedAgentManager), false);
});
