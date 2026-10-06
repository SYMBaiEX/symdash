import { fixupConfigRules, fixupPluginRules } from "@eslint/compat";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";

const eslintConfig = defineConfig([
  ...fixupConfigRules(nextVitals),
  ...fixupConfigRules(nextTs),
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "convex/_generated/**",
    "lib/mcp/app-client.generated.ts",
    "lib/mcp/app-revision.generated.ts",
    // Node tooling scripts (CommonJS, run directly outside the app build).
    "scripts/**",
    // Separate Cloudflare Worker package (own deploy, own toolchain/types).
    "realtime-voice-agent/**",
  ]),
  {
    // App code is built fast and pragmatic; keep these informative, not blocking.
    // react / react-hooks are registered here explicitly: unlike @typescript-eslint
    // and @next/next, their registration from eslint-config-next doesn't reliably
    // reach this override object on a fresh (canonical) pnpm install.
    plugins: {
      react: fixupPluginRules(react),
      "react-hooks": fixupPluginRules(reactHooks),
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      // Allow intentionally-unused `_`-prefixed args/vars/catch bindings (convention).
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
        },
      ],
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/exhaustive-deps": "warn",
      "@next/next/no-img-element": "warn",
      "react/no-unescaped-entities": "warn",
    },
  },
  {
    files: ["desktop/**/*.cjs"],
    rules: {
      // Electron's main/preload entrypoints intentionally ship as CommonJS so
      // the packaged runtime can start without a transpilation step.
      "@typescript-eslint/no-require-imports": "off",
    },
  },
]);

export default eslintConfig;
