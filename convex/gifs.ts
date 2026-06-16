import { action } from "./_generated/server";
import { v } from "convex/values";

/**
 * GIF search via Tenor. Reads TENOR_API_KEY from the Convex env; if unset the
 * action returns { configured: false } and the UI hides the picker (same
 * graceful-degradation pattern as web push / VAPID). Authed users only.
 */

type Gif = { id: string; preview: string; url: string };

export const search = action({
  args: { query: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{ configured: boolean; gifs: Gif[] }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return { configured: false, gifs: [] };

    const key = process.env.TENOR_API_KEY;
    if (!key) return { configured: false, gifs: [] };

    const q = args.query.trim();
    const base = q
      ? `https://tenor.googleapis.com/v2/search?q=${encodeURIComponent(q)}&`
      : `https://tenor.googleapis.com/v2/featured?`;
    const url = `${base}key=${key}&limit=24&media_filter=gif,tinygif&contentfilter=medium`;

    try {
      const res = await fetch(url);
      if (!res.ok) return { configured: true, gifs: [] };
      const data = (await res.json()) as {
        results?: {
          id: string;
          media_formats?: Record<string, { url?: string }>;
        }[];
      };
      const gifs: Gif[] = (data.results ?? [])
        .map((r) => {
          const preview =
            r.media_formats?.tinygif?.url ?? r.media_formats?.gif?.url ?? "";
          const full =
            r.media_formats?.gif?.url ?? r.media_formats?.tinygif?.url ?? "";
          return { id: r.id, preview, url: full };
        })
        .filter((g) => g.url && g.preview);
      return { configured: true, gifs };
    } catch {
      return { configured: true, gifs: [] };
    }
  },
});
