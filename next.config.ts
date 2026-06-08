import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.convex.cloud" },
      { protocol: "https", hostname: "**.convex.site" },
    ],
  },
  async headers() {
    return [
      {
        // Baseline hardening on every route. Kept intentionally light so it
        // doesn't break Convex realtime, the AI gateway, or RealtimeKit media.
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // SAMEORIGIN (not DENY): the app embeds RealtimeKit media surfaces.
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
      {
        // The service worker must always be fetched fresh so clients pick up
        // new versions immediately, and must scope to the whole origin.
        source: "/sw.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [
          {
            key: "Content-Type",
            value: "application/manifest+json; charset=utf-8",
          },
        ],
      },
    ];
  },
};

export default nextConfig;

// OpenNext Cloudflare dev shim — makes CF bindings available under `next dev`.
// MUST only run in local dev: during `next build` (Vercel / CF build, where
// NODE_ENV==="production") it spawns workerd and crashes the build with
// `unhandledRejection Error: write EPIPE`. Guard it to development only.
if (process.env.NODE_ENV === "development") {
  void import("@opennextjs/cloudflare").then((m) => m.initOpenNextCloudflareForDev());
}
