import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  chooseSemanticEmbeddingRoute,
  isCanonicalEmbedding,
  semanticSourceHash,
  SEMANTIC_EMBEDDING_DIMENSIONS,
  SEMANTIC_EMBEDDING_MODEL,
} from "../lib/semantic-contract.ts";

const [semanticSource, schemaSource, roomsSource, artifactsSource] =
  await Promise.all([
    readFile(new URL("../convex/semantic.ts", import.meta.url), "utf8"),
    readFile(new URL("../convex/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../convex/rooms.ts", import.meta.url), "utf8"),
    readFile(new URL("../convex/artifacts.ts", import.meta.url), "utf8"),
  ]);

test("uses one enforced 1536-dimension embedding contract", () => {
  assert.equal(SEMANTIC_EMBEDDING_DIMENSIONS, 1536);
  assert.equal(SEMANTIC_EMBEDDING_MODEL, "openai/text-embedding-3-small");
  assert.equal(isCanonicalEmbedding(Array(1536).fill(0)), true);
  assert.equal(isCanonicalEmbedding(Array(1535).fill(0)), false);
  assert.match(
    schemaSource,
    /\.vectorIndex\("by_embedding",[\s\S]*?dimensions: 1536/,
  );
});

test("provider routing exposes capability only and fails closed", () => {
  assert.equal(
    chooseSemanticEmbeddingRoute("openai", true, true),
    "direct-openai",
  );
  assert.equal(
    chooseSemanticEmbeddingRoute("anthropic", false, true),
    "managed-gateway",
  );
  assert.equal(
    chooseSemanticEmbeddingRoute("google", false, false),
    "unavailable",
  );
  assert.doesNotMatch(
    JSON.stringify(
      chooseSemanticEmbeddingRoute("openai", true, true),
    ),
    /sk-|api.?key/i,
  );
});

test("normalizes source hashes and skips current vectors", async () => {
  assert.equal(
    await semanticSourceHash("one   two\nthree"),
    await semanticSourceHash("one two three"),
  );
  assert.match(
    semanticSource,
    /source\.existing\?\.sourceHash === hash[\s\S]*?SEMANTIC_EMBEDDING_VERSION/,
  );
});

test("deleted sources are neither persisted nor hydrated", () => {
  assert.match(
    semanticSource,
    /if \(message\.deletedAt != null\) return null/,
  );
  assert.match(
    semanticSource,
    /if \(artifact\.deletedAt != null\) return null/,
  );
  assert.match(
    semanticSource,
    /!currentText \|\| currentText !== args\.sourceText[\s\S]*?ctx\.db\.delete/,
  );
  assert.match(roomsSource, /removeSemanticEmbedding\(ctx, "roomMessage"/);
  assert.match(artifactsSource, /removeSemanticEmbedding\(ctx, "artifact"/);
});

test("vector hits are prefiltered then rechecked through source ACLs", () => {
  assert.match(semanticSource, /filter: \(q\) =>[\s\S]*?semanticScopeKey/);
  assert.match(
    semanticSource,
    /tryCompany\(ctx, args\.companyId\)[\s\S]*?viewerCanAccessChannel\(ctx, room\)/,
  );
  assert.match(
    semanticSource,
    /canAccessCompany[\s\S]*?tryCompany\(ctx, args\.companyId\)/,
  );
  assert.match(
    semanticSource,
    /semantic\.companyId !== args\.companyId[\s\S]*?message\.companyId !== args\.companyId/,
  );
});

test("hybrid search and recall preserve deterministic fallbacks", () => {
  assert.match(
    semanticSource,
    /const lexical:[\s\S]*?api\.rooms\.searchMessages/,
  );
  assert.match(semanticSource, /if \(!vector\) return lexical/);
  assert.match(semanticSource, /catch \{[\s\S]*?return lexical/);
  assert.match(
    semanticSource,
    /internal\.agentMemory\.recallForAgent[\s\S]*?if \(!vector\) return fallback/,
  );
});

test("backfill and status are cursor-bounded and admin-triggered", () => {
  assert.match(semanticSource, /const MAX_BACKFILL_PAGE = 50/);
  assert.match(
    semanticSource,
    /requestBackfill = mutation[\s\S]*?requireCompanyRole\(ctx, args\.companyId, "admin"\)/,
  );
  assert.match(semanticSource, /numItems, MAX_BACKFILL_PAGE/);
  assert.match(semanticSource, /backfillStatus = query/);
  assert.doesNotMatch(
    semanticSource.slice(semanticSource.indexOf("requestBackfill")),
    /\.collect\(\)/,
  );
});
