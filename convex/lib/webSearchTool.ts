import { tool } from "ai";
import { z } from "zod";

/**
 * Standalone live web search (TinyFish), keyed off TINYFISH_API_KEY. Mirrors the
 * `web_search` tool in agentTools, but with no company-integration lookup so it
 * works for system agents like Jenni (who have no company). Shared via the
 * `tool()` helper so voice replies can search the web aloud.
 */
export const webSearchTool = tool({
  description:
    "Search the LIVE web for fresh information — news, prices, competitors, docs, anything you don't already know. Returns the top results (title, source, snippet, url). Use it before answering factual questions instead of guessing.",
  inputSchema: z.object({
    query: z.string().describe("The search query"),
  }),
  execute: async ({ query }) => {
    const apiKey = process.env.TINYFISH_API_KEY;
    if (!apiKey) return { error: "Web search is not configured." };
    try {
      const u = new URL("https://api.search.tinyfish.ai");
      u.searchParams.set("query", query);
      const res = await fetch(u.toString(), {
        method: "GET",
        headers: { "X-API-Key": apiKey },
      });
      const data = (await res.json().catch(() => ({}))) as {
        results?: Array<Record<string, unknown>>;
        total_results?: number;
      };
      const results = (Array.isArray(data.results) ? data.results : [])
        .slice(0, 6)
        .map((r) => ({
          title: r.title,
          source: r.site_name,
          snippet: r.snippet,
          url: r.url,
        }));
      return { query, total_results: data.total_results ?? results.length, results };
    } catch {
      return { error: "Web search failed — try again." };
    }
  },
});
