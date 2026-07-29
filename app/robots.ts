import type { MetadataRoute } from "next";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://symdash.com";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: [
        "/",
        "/about",
        "/contact",
        "/privacy",
        "/signin",
        "/signup",
        "/terms",
      ],
      disallow: [
        "/admin/",
        "/agents/",
        "/analytics/",
        "/approvals/",
        "/calendar/",
        "/command-center/",
        "/company/",
        "/dms/",
        "/integrations/",
        "/notifications/",
        "/settings/",
        "/workflows/",
      ],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
