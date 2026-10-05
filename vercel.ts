import { routes, type VercelConfig } from "@vercel/config/v1";

export const config: VercelConfig = {
  framework: "nextjs",
  buildCommand: "pnpm run build:vercel",
  installCommand: "pnpm install --frozen-lockfile",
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
