import { routes, type VercelConfig } from "@vercel/config/v1";

export const config: VercelConfig = {
  framework: "nextjs",
  buildCommand:
    "node scripts/stamp-sw.mjs && if [ -n \"$CONVEX_DEPLOY_KEY\" ]; then pnpm exec convex deploy --cmd 'next build'; else pnpm exec next build; fi",
  installCommand: "pnpm install --no-frozen-lockfile",
  headers: [
    routes.header("/.well-known/apple-app-site-association", [
      { key: "Content-Type", value: "application/json" },
      {
        key: "Cache-Control",
        value: "public, max-age=3600, s-maxage=3600",
      },
    ]),
  ],
};
