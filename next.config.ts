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
          // Stop Vercel's edge CDN from caching the worker script too (browser
          // Cache-Control alone left it x-vercel-cache: HIT with a stale age),
          // so update checks always see the freshest /sw.js.
          { key: "CDN-Cache-Control", value: "no-store" },
          { key: "Vercel-CDN-Cache-Control", value: "no-store" },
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
