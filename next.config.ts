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
          // Force HTTPS for 2y incl. subdomains (the app is HTTPS-only on Vercel).
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          // Lock down powerful features we don't use (defense-in-depth).
          {
            key: "Permissions-Policy",
            value: "geolocation=(), payment=(), usb=(), magnetometer=()",
          },
        ],
      },
      {
        // Only an app session created by the ChatGPT MCP handoff may frame the
        // first-party workspace. The partitioned marker cookie keeps the
        // exception scoped to the ChatGPT top-level site.
        source: "/(.*)",
        has: [{ type: "cookie", key: "symdash_mcp_embed", value: "1" }],
        headers: [
          { key: "X-Frame-Options", value: "" },
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com https://chat.openai.com https://*.openai.com https://*.oaiusercontent.com",
          },
        ],
      },
      {
        // The initial token is carried in the URL fragment, so this one route
        // can start before the partitioned cookie has been set.
        source: "/command-center",
        has: [{ type: "query", key: "mcp_embed", value: "1" }],
        headers: [
          { key: "X-Frame-Options", value: "" },
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com https://chat.openai.com https://*.openai.com https://*.oaiusercontent.com",
          },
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
