import assert from "node:assert/strict";
import test from "node:test";

import {
  COMPANY_VIEWS,
  SERVER_ADMIN_VIEWS,
  canAccessCompanyView,
  isCompanyView,
  isServerAdminView,
} from "../lib/company-view-access.ts";

test("the company route catalog only exposes current SYMDash surfaces", () => {
  assert.deepEqual(COMPANY_VIEWS, [
    "command",
    "room",
    "tasks",
    "agents",
    "integrations",
    "traces",
    "settings",
  ]);
  assert.equal(isCompanyView("room"), true);
  assert.equal(isCompanyView("ledger"), false);
  assert.equal(isCompanyView(null), false);
});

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
