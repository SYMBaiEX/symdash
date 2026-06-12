import type { MetadataRoute } from "next";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://spacecase.app";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/about", "/contact", "/signin", "/signup"],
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
