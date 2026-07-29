import type { MetadataRoute } from "next";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://symdash.com";

const publicRoutes = [
  { path: "/", priority: 1 },
  { path: "/about", priority: 0.7 },
  { path: "/contact", priority: 0.7 },
  { path: "/download", priority: 0.9 },
  { path: "/privacy", priority: 0.5 },
  { path: "/signin", priority: 0.4 },
  { path: "/signup", priority: 0.5 },
  { path: "/terms", priority: 0.5 },
] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();

  return publicRoutes.map(({ path, priority }) => ({
    url: new URL(path, siteUrl).toString(),
    lastModified: now,
    changeFrequency: "monthly",
    priority,
  }));
}
