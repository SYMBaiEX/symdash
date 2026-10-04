import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const json = (path) => JSON.parse(read(path));

function assertOpenRanges(dependencies, label) {
  for (const [name, range] of Object.entries(dependencies ?? {})) {
    assert.match(
      range,
      /^(?:\^|workspace:\*|npm:(?:@[^/]+\/)?[^@]+@\^)/,
      `${label} ${name} must use an open semver or workspace range`,
    );
  }
}

test("direct JavaScript dependencies use open ranges in every workspace", () => {
  for (const [label, path] of [
    ["root", "package.json"],
    ["desktop", "desktop/package.json"],
    ["realtime", "packages/realtime/package.json"],
    ["speech worker", "realtime-voice-agent/package.json"],
  ]) {
    const pkg = json(path);
    assertOpenRanges(pkg.dependencies, label);
    assertOpenRanges(pkg.devDependencies, label);
  }
});

test("the TypeScript 7 and ESLint 10 toolchain matches the Node 24 runtime", () => {
  const [pkg, realtime, speechWorker, eslintConfig, realtimeBuildConfig] = [
    json("package.json"),
    json("packages/realtime/package.json"),
    json("realtime-voice-agent/package.json"),
    read("eslint.config.mjs"),
    read("packages/realtime/tsconfig.build.json"),
  ];

  assert.match(pkg.devDependencies["@typescript/native"], /^npm:typescript@\^7\./);
  assert.match(
    pkg.devDependencies.typescript,
    /^npm:@typescript\/typescript6@\^6\./,
  );
  assert.match(pkg.devDependencies.eslint, /^\^10\./);
  assert.match(pkg.engines.node, /^24\.x$/);
  assert.match(pkg.devDependencies["@types/node"], /^\^24\./);
  assert.match(realtime.devDependencies.typescript, /^\^7\./);
  assert.match(speechWorker.devDependencies.typescript, /^\^7\./);
  assert.match(eslintConfig, /fixupConfigRules\(nextVitals\)/);
  assert.match(eslintConfig, /fixupPluginRules\(react\)/);
  assert.match(realtimeBuildConfig, /"emitDeclarationOnly": true/);
});

test("security overrides are open, narrow floors for vulnerable transitives", () => {
  const rootWorkspace = read("pnpm-workspace.yaml");
  const desktopWorkspace = read("desktop/pnpm-workspace.yaml");

  for (const dependency of [
    "brace-expansion",
    "esbuild",
    "postcss",
    "sharp",
    "uuid",
  ]) {
    assert.match(
      rootWorkspace,
      new RegExp(`(?:^|\\n)\\s*"?${dependency}@[^:\\n"]+"?:\\s*"?\\^`),
    );
  }
  assert.match(
    desktopWorkspace,
    /(?:^|\n)\s*"?brace-expansion@<=5\.0\.7"?:\s*"?\^5\.0\.8"?/,
  );
  assert.match(rootWorkspace, /minimatch@3\.1\.5: patches\/minimatch@3\.1\.5\.patch/);
  for (const version of ["3.1.5", "5.1.9", "9.0.9"]) {
    assert.match(
      desktopWorkspace,
      new RegExp(
        `minimatch@${version.replaceAll(".", "\\.")}: patches/minimatch@${version.replaceAll(".", "\\.")}\\.patch`,
      ),
    );
  }
});

test("Convex components own rate limiting and durable workflows", () => {
  const [pkg, config, limiter, schema] = [
    json("package.json"),
    read("convex/convex.config.ts"),
    read("convex/lib/rateLimit.ts"),
    read("convex/schema.ts"),
  ];

  assert.match(pkg.dependencies["@convex-dev/rate-limiter"], /^\^/);
  assert.match(config, /app\.use\(rateLimiter\)/);
  assert.match(config, /app\.use\(workflow\)/);
  assert.match(limiter, /new RateLimiter\(components\.rateLimiter\)/);
  assert.match(limiter, /kind: "fixed window"/);
  assert.doesNotMatch(schema, /\brateLimits:\s*defineTable/);
});

test("AI SDK lifecycle budgets and private telemetry cover every operation", () => {
  const runtime = read("convex/lib/aiRuntime.ts");
  const semantic = read("convex/semantic.ts");

  for (const profile of [
    "connectivity",
    "embedding",
    "interactive",
    "voice",
    "workflow",
    "agent",
  ]) {
    assert.match(runtime, new RegExp(`${profile}: \\{`));
  }
  assert.match(runtime, /onToolExecutionEnd/);
  assert.match(runtime, /ai_tool_completed/);
  assert.match(runtime, /onAbort/);
  assert.match(runtime, /ai_run_aborted/);
  assert.match(runtime, /ai_embedding_completed/);
  assert.match(runtime, /timeout: AI_TIMEOUTS\[/);
  assert.match(semantic, /AbortSignal\.timeout\(AI_TIMEOUTS\.embedding\.totalMs\)/);
  assert.match(semantic, /telemetry: privateTelemetry/);
});

test("desktop and realtime SDK lifecycle features are wired to product UI", () => {
  const [desktopMain, preload, voiceProvider, kit, kitTypes, voiceStage] = [
    read("desktop/main.cjs"),
    read("desktop/preload.cjs"),
    read("components/voice/VoiceProvider.tsx"),
    read("packages/realtime/src/client.ts"),
    read("packages/realtime/src/types.ts"),
    read("components/voice/VoiceStage.tsx"),
  ];

  assert.match(desktopMain, /powerSaveBlocker\.start\("prevent-display-sleep"\)/);
  assert.match(preload, /setVoiceCallActive/);
  assert.match(voiceProvider, /desktop\.setVoiceCallActive\(connected\)/);
  assert.match(kit, /"socketConnectionUpdate"/);
  assert.match(kit, /"mediaConnectionUpdate"/);
  assert.match(kitTypes, /interface SymdashRealtimeConnection/);
  assert.match(voiceStage, /Reconnecting to the call/);
});
