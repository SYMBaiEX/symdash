import assert from "node:assert/strict";
import test from "node:test";

import {
  AI_CREDENTIAL_KEYS,
  AI_MODELS,
  AI_PROVIDERS,
  DEFAULT_AI_MODEL,
  DEFAULT_AI_PROVIDER,
  defaultModelForProvider,
  isAIProviderId,
  isModelForProvider,
  modelsForProvider,
  nativeModelId,
  normalizeModelForProvider,
} from "../lib/ai-models.ts";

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
