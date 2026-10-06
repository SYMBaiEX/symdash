import { MCP_APP_CLIENT_JS } from "@/lib/mcp/app-client.generated";
import { MCP_APP_ASSET_REVISION } from "@/lib/mcp/app-revision.generated";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ revision: string; asset: string }> };

function notFound() {
  return new Response("Unknown SYMDash MCP App asset.", {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(_request: Request, context: Context) {
  const { revision, asset } = await context.params;
  if (
    (revision !== "current" && revision !== MCP_APP_ASSET_REVISION) ||
    asset !== "app.js"
  ) {
    return notFound();
  }

  return new Response(MCP_APP_CLIENT_JS, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control":
        revision === "current"
          ? "no-store"
          : "public, max-age=31536000, immutable",
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
