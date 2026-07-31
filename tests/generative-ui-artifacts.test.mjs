import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  GENERATIVE_UI_VERSION,
  generativeUiDocumentSchema,
  generativeUiInputSchema,
  isSafeArtifactHref,
  parseGenerativeUiDocument,
} from "../lib/generative-ui.ts";
import { ROLE_TEMPLATES } from "../lib/catalog.ts";

const dashboard = {
  version: GENERATIVE_UI_VERSION,
  title: "Launch pulse",
  subtitle: "A compact operating view",
  layout: "dashboard",
  blocks: [
    {
      type: "hero",
      eyebrow: "Weekly brief",
      title: "The launch is on track",
      description: "Acquisition is ahead of plan and onboarding is the focus.",
      badge: "Healthy",
      tone: "success",
    },
    {
      type: "metrics",
      items: [
        {
          label: "Activation",
          value: "64%",
          change: "+8%",
          direction: "up",
          tone: "success",
        },
        {
          label: "Invites",
          value: "1,284",
          detail: "Last seven days",
        },
      ],
    },
    {
      type: "chart",
      title: "Weekly activation",
      chart: "area",
      xKey: "week",
      data: [
        { week: "W1", activation: 42 },
        { week: "W2", activation: 51 },
        { week: "W3", activation: 64 },
      ],
      series: [{ key: "activation", label: "Activation", tone: "accent" }],
    },
    {
      type: "actions",
      items: [
        {
          label: "Open dashboard",
          href: "/company/example",
          variant: "primary",
        },
        { label: "Read docs", href: "https://symdash.com/docs" },
      ],
    },
  ],
};

test("accepts and normalizes a complete declarative component artifact", () => {
  const parsed = generativeUiDocumentSchema.parse(dashboard);
  assert.equal(parsed.version, "symdash.ui.v1");
  assert.equal(parsed.blocks.length, 4);

  const roundTrip = parseGenerativeUiDocument(JSON.stringify(dashboard));
  assert.equal(roundTrip.success, true);
  if (roundTrip.success) {
    assert.equal(roundTrip.data.title, "Launch pulse");
    assert.equal(roundTrip.data.blocks[2]?.type, "chart");
  }
});

test("accepts a provider JSON-encoded component document at the tool boundary", () => {
  const providerValue = JSON.stringify(dashboard);
  assert.equal(generativeUiInputSchema.safeParse(providerValue).success, true);

  const normalized = parseGenerativeUiDocument(providerValue);
  assert.equal(normalized.success, true);
  if (normalized.success) {
    assert.equal(normalized.data.title, "Launch pulse");
    assert.equal(normalized.data.blocks.length, 4);
  }
});

test("rejects unknown executable component shapes and malformed JSON", () => {
  const executable = {
    ...dashboard,
    blocks: [
      ...dashboard.blocks,
      {
        type: "jsx",
        code: "<button onClick={() => fetch('/secrets')}>Run</button>",
      },
    ],
  };
  assert.equal(generativeUiDocumentSchema.safeParse(executable).success, false);
  assert.deepEqual(parseGenerativeUiDocument("{nope"), {
    success: false,
    error: "The component artifact is not valid JSON.",
  });
});

test("only allows safe navigation targets in generated action blocks", () => {
  assert.equal(isSafeArtifactHref("/company/acme?view=tasks"), true);
  assert.equal(isSafeArtifactHref("https://symdash.com"), true);
  assert.equal(isSafeArtifactHref("mailto:hello@symdash.com"), true);
  assert.equal(isSafeArtifactHref("#artifact-details"), true);
  assert.equal(isSafeArtifactHref("?view=artifacts"), true);
  assert.equal(isSafeArtifactHref("//evil.example"), false);
  assert.equal(isSafeArtifactHref("/\\evil.example"), false);
  assert.equal(isSafeArtifactHref("javascript:alert(1)"), false);
  assert.equal(isSafeArtifactHref("data:text/html,boom"), false);
});

test("wires component artifacts through agent defaults and resilient render surfaces", async () => {
  const [agentTools, aiRuntime, messageParts, panel, renderer] =
    await Promise.all([
      readFile(new URL("../convex/agentTools.ts", import.meta.url), "utf8"),
      readFile(new URL("../convex/ai.ts", import.meta.url), "utf8"),
      readFile(
        new URL("../components/chat/MessageParts.tsx", import.meta.url),
        "utf8",
      ),
      readFile(
        new URL("../components/artifacts/ArtifactsPanel.tsx", import.meta.url),
        "utf8",
      ),
      readFile(
        new URL(
          "../components/artifacts/GenerativeArtifact.tsx",
          import.meta.url,
        ),
        "utf8",
      ),
    ]);

  assert.match(agentTools, /kind === "component"/);
  assert.match(agentTools, /generativeUiInputSchema/);
  assert.match(agentTools, /parseGenerativeUiDocument/);
  assert.match(aiRuntime, /GENERATIVE_UI_AGENT_GUIDE/);
  assert.match(messageParts, /InlineGenerativeArtifact/);
  assert.match(panel, /GenerativeArtifact/);
  assert.match(renderer, /@container\/artifact/);
  assert.match(renderer, /@3xl\/artifact:grid-cols-4/);
  assert.match(renderer, /ArtifactBlockBoundary/);
  assert.match(renderer, /The rest of\s+the artifact is still available/);
  assert.match(
    renderer,
    /<Markdown className="mt-0\.5 text-xs leading-relaxed text-foreground\/75">/,
  );
  assert.equal(
    ROLE_TEMPLATES.every((template) =>
      template.defaultTools.includes("create_artifact"),
    ),
    true,
  );
});
