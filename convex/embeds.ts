import { internalAction, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { assertPublicHttpUrl } from "./lib/ssrfGuard";

/**
 * Link previews. After a message with a URL is posted, rooms.send schedules
 * fetchLinkPreview, which SSRF-guards the URL, fetches the HTML (redirect:error,
 * size-capped, html-only), parses Open Graph / <title> tags, and attaches the
 * result to the message's `meta.embeds`. No third-party service.
 */

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
};

function decode(s: string | null): string | null {
  if (!s) return s;
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&[a-z#0-9]+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? m)
    .trim()
    .slice(0, 300);
}

function metaContent(html: string, key: string): string | null {
  const a = html.match(
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']*)["']`,
      "i",
    ),
  );
  if (a?.[1]) return a[1];
  const b = html.match(
    new RegExp(
      `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${key}["']`,
      "i",
    ),
  );
  return b?.[1] ?? null;
}

export const fetchLinkPreview = internalAction({
  args: { messageId: v.id("roomMessages"), url: v.string() },
  handler: async (ctx, args): Promise<void> => {
    let parsed: URL;
    try {
      parsed = assertPublicHttpUrl(args.url);
    } catch {
      return; // blocked / invalid — skip silently
    }

    let html = "";
    try {
      const res = await fetch(parsed.toString(), {
        redirect: "error",
        headers: { "user-agent": "SpaceCaseBot/1.0 (+link-preview)" },
      });
      const ct = res.headers.get("content-type") ?? "";
      if (!ct.includes("text/html")) return;
      html = (await res.text()).slice(0, 200_000);
    } catch {
      return;
    }

    const titleTag = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ?? null;
    let image = metaContent(html, "og:image") ?? metaContent(html, "twitter:image");
    // Resolve a relative og:image against the page URL.
    if (image && !/^https?:\/\//i.test(image)) {
      try {
        image = new URL(image, parsed).toString();
      } catch {
        image = null;
      }
    }
    const embed = {
      url: parsed.toString(),
      title: decode(metaContent(html, "og:title") ?? titleTag),
      description: decode(
        metaContent(html, "og:description") ?? metaContent(html, "description"),
      ),
      image,
      siteName: decode(metaContent(html, "og:site_name")) ?? parsed.hostname,
    };
    if (!embed.title && !embed.description && !embed.image) return;

    await ctx.runMutation(internal.embeds.attachEmbed, {
      messageId: args.messageId,
      embed,
    });
  },
});

export const attachEmbed = internalMutation({
  args: { messageId: v.id("roomMessages"), embed: v.any() },
  handler: async (ctx, args) => {
    const msg = await ctx.db.get(args.messageId);
    if (!msg || msg.deletedAt != null) return;
    const meta = (msg.meta as Record<string, unknown> | undefined) ?? {};
    const existing = Array.isArray(meta.embeds)
      ? (meta.embeds as { url: string }[])
      : [];
    if (existing.some((e) => e.url === args.embed.url)) return;
    await ctx.db.patch(args.messageId, {
      meta: { ...meta, embeds: [...existing, args.embed].slice(0, 3) },
    });
  },
});
