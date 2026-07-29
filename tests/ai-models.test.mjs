import assert from "node:assert/strict";
import test from "node:test";

import {
  AI_CREDENTIAL_KEYS,
  AI_MODELS,
  AI_PROVIDERS,
  DEFAULT_AI_MODEL,
  DEFAULT_AI_PROVIDER,
  defaultModelForProvider,
  gatewayFallbackModels,
  isAIProviderId,
  isModelForProvider,
  modelsForProvider,
  nativeModelId,
  normalizeModelForProvider,
  operationalErrorData,
  stableChatToolOrder,
  synthesisReadOnlyTools,
} from "../lib/ai-models.ts";
import { INTEGRATIONS } from "../lib/catalog.ts";

test("every supported provider has a valid default and a non-empty model catalog", () => {
  for (const provider of AI_PROVIDERS) {
    const models = modelsForProvider(provider.id);
    assert.ok(models.length > 0, `${provider.id} must offer at least one model`);
    assert.equal(
      isModelForProvider(provider.id, defaultModelForProvider(provider.id)),
      true,
    );
  }

  assert.equal(DEFAULT_AI_PROVIDER, "gateway");
  assert.equal(
    isModelForProvider(DEFAULT_AI_PROVIDER, DEFAULT_AI_MODEL),
    true,
  );
});

test("model selection is provider-scoped and invalid selections normalize safely", () => {
  assert.equal(isModelForProvider("openai", "openai/gpt-5"), true);
  assert.equal(isModelForProvider("anthropic", "openai/gpt-5"), false);
  assert.equal(
    isModelForProvider("gateway", "mistral/a-future-gateway-model"),
    true,
  );
  assert.equal(
    normalizeModelForProvider("anthropic", "openai/gpt-5"),
    defaultModelForProvider("anthropic"),
  );

  const scopedIds = AI_MODELS.map(
    (model) => `${model.provider}:${model.value}`,
  );
  assert.equal(new Set(scopedIds).size, scopedIds.length);
});

test("only direct BYOK providers declare encrypted credential-vault keys", () => {
  assert.equal(AI_CREDENTIAL_KEYS.has("ai_openai"), true);
  assert.equal(AI_CREDENTIAL_KEYS.has("ai_anthropic"), true);
  assert.equal(AI_CREDENTIAL_KEYS.has("ai_google"), true);
  assert.equal(AI_CREDENTIAL_KEYS.has("gateway"), false);

  for (const provider of AI_PROVIDERS) {
    assert.equal(
      provider.managed,
      provider.credentialKey === null,
      `${provider.id} managed/credential metadata must agree`,
    );
  }
});

test("provider guards and native model ids are deterministic", () => {
  for (const provider of AI_PROVIDERS) {
    assert.equal(isAIProviderId(provider.id), true);
  }
  assert.equal(isAIProviderId("inherit"), false);
  assert.equal(isAIProviderId("unknown"), false);
  assert.equal(nativeModelId("anthropic/claude-sonnet-4"), "claude-sonnet-4");
  assert.equal(nativeModelId("custom-model"), "custom-model");
});

test("Gateway fallback chains are deterministic and never repeat the primary", () => {
  const primary = "anthropic/claude-sonnet-4";
  const first = gatewayFallbackModels(primary);
  const second = gatewayFallbackModels(primary);
  assert.deepEqual(first, second);
  assert.equal(first.includes(primary), false);
  assert.ok(first.length >= 3);

  const custom = gatewayFallbackModels("custom/private-model");
  assert.equal(custom.includes("custom/private-model"), false);
  assert.equal(new Set(custom).size, custom.length);
});

test("chat tool ordering and synthesis mode intersect the tools actually available", () => {
  const available = [
    "create_task",
    "list_tasks",
    "web_search",
    "cancel_task",
    "unknown_plugin_tool",
  ];
  assert.deepEqual(stableChatToolOrder(available), [
    "list_tasks",
    "web_search",
    "create_task",
    "cancel_task",
  ]);
  assert.deepEqual(synthesisReadOnlyTools(available), [
    "list_tasks",
    "web_search",
  ]);
  assert.equal(synthesisReadOnlyTools(available).includes("create_task"), false);
  assert.equal(synthesisReadOnlyTools(available).includes("cancel_task"), false);
});

test("agents can inspect but cannot decide the human approval queue", () => {
  const taskManager = INTEGRATIONS.find(
    (integration) => integration.key === "task_manager",
  );
  assert.ok(taskManager);
  const toolNames = taskManager.toolDefinitions.map((tool) => tool.name);
  assert.equal(toolNames.includes("list_approvals"), true);
  assert.equal(toolNames.includes("decide_approval"), false);

  const available = ["list_approvals", "decide_approval", "create_task"];
  assert.deepEqual(stableChatToolOrder(available), [
    "list_approvals",
    "create_task",
  ]);
  assert.equal(synthesisReadOnlyTools(available).includes("list_approvals"), true);
  assert.equal(
    synthesisReadOnlyTools(available).includes("decide_approval"),
    false,
  );
});

test("operational error telemetry never returns provider messages or secrets", () => {
  class AuthenticationError extends Error {}
  const secret = "sk-proj-super-secret";
  const error = new AuthenticationError(
    `Request failed for ${secret}: private prompt text`,
  );
  const sanitized = operationalErrorData(error);
  assert.deepEqual(sanitized, {
    errorClass: "AuthenticationError",
    message: "authentication_failed",
  });
  assert.equal(JSON.stringify(sanitized).includes(secret), false);
  assert.equal(JSON.stringify(sanitized).includes("private prompt"), false);
});
