import type { VercelConfig } from "@vercel/config/v1";

export const config: VercelConfig = {
  framework: "nextjs",
  buildCommand:
    "node scripts/stamp-sw.mjs && if [ -n \"$CONVEX_DEPLOY_KEY\" ]; then pnpm exec convex deploy --cmd 'next build'; else pnpm exec next build; fi",
  installCommand: "pnpm install --no-frozen-lockfile",
};
